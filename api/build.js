// Vercel serverless function: turns the Idea Box idea drawn for a day into a real, brand-new game.
//
//   GET  /api/build?day=YYYY-MM-DD   → { status: 'ready', game } | { status: 'building' } | { status: 'failed' } | { status: 'none' }
//   POST /api/build { day }          → builds that day's drawn idea if nobody has yet (first caller wins), returns as GET
//   POST /api/build { test: true, idea, admin }    → builds an idea without storing it (owner only: ADMIN_KEY, or ALLOW_TEST_BUILDS=1 locally)
//   POST /api/build { test: true, invent: true, admin } → Claude invents an idea and builds it (owner only)
//   GET  /api/build?cron=1           → the daily Vercel cron (vercel.json): draws today's idea (US Eastern), or invents one if the box is empty, and builds it
//
// Claude Opus 5.5 writes the game as plain JavaScript against a small, fixed contract (setup/update/draw with
// hands, sound and progress). The page runs it inside a sandboxed iframe with a Content-Security-Policy that
// blocks all network access, so generated code can't reach anything outside its own canvas.
//
// Cost: the daily game is built with the Message Batches API (half price); owner test draws and rebuilds are capped
// at EXTRA_BUILDS_PER_DAY (default 2) per US-Eastern day.
// Env: ANTHROPIC_API_KEY, UPSTASH_REDIS_REST_URL + _TOKEN (or KV_REST_API_URL + _TOKEN), ADMIN_KEY, CRON_SECRET.
// ALLOW_TEST_BUILDS=1 only has an effect on the local dev server; on Vercel test builds always need ADMIN_KEY.

const AnthropicSDK = require('@anthropic-ai/sdk');
const Anthropic = AnthropicSDK.default || AnthropicSDK;
const { isBad } = require('./_words.js');
const { hasDb, testBuildsOpen, redis, etToday, nearToday, parse, drawFor, isAdmin, hgetall, PICKS, DAY } = require('./_box.js');


const MODEL = 'claude-opus-5-5';
// Games Claude invents itself (empty Idea Box) use a cheaper model and a smaller cap; players' ideas keep Opus.
// INVENT_MODEL can override it (e.g. claude-opus-5-5 for top quality, claude-haiku-5-5 for the lowest cost).
const INVENT_MODEL = process.env.INVENT_MODEL || 'claude-sonnet-5-5';
const modelFor = invent => invent ? INVENT_MODEL : MODEL;
const maxFor = invent => invent ? 16000 : 24000;
const BANNED = [/\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /\beval\s*\(/, /\bimport\s*\(/, /importScripts/, /new\s+Function\b/, /\bwindow\.(parent|top|opener)\b/, /\bdocument\.cookie\b/, /localStorage|sessionStorage|indexedDB/];

const SYSTEM = `You write small, polished browser games for "glass.timul", a calm, sensory toy that people play with their hands in front of a webcam (or with a mouse / touch screen). A player described a game idea in a few sentences at most; your job is to make THAT game, faithfully and with care, as a brand-new game. Do not turn it into a different, generic game.

## How your game runs
Your code is the body of a JavaScript function and must define three functions:

function setup(api) {}            // called once at the start, and again if the screen size changes (api.W/api.H change)
function update(dt, input, api) {} // called every frame; dt = seconds since the last frame (≤ 0.05)
function draw(ctx, api) {}         // draw the frame on ctx, a CanvasRenderingContext2D of size api.W × api.H (CSS pixels)

The player's live camera image is drawn UNDERNEATH your canvas by the host. The canvas keeps what you drew last frame, so call ctx.clearRect(0, 0, api.W, api.H) at the start of draw() unless you deliberately want trails. Leave areas transparent or semi-transparent so players can see themselves; a soft tinted wash (e.g. rgba(..., 0.3-0.6)) is fine.

### api
- api.W, api.H: canvas size in pixels. Always lay things out relative to these (and Math.min(api.W, api.H)), never fixed pixel positions.
- api.time: seconds since the game started.
- api.hue: the player's chosen colour hue (0-360). Build the palette around it.
- api.difficulty: 0 = chill, 1 = normal, 2 = tough. Tune speed, counts, tolerance and the goal with it.
- api.sound(name, { x, note }): play a synthesized sound. name is one of: "tap", "pop", "chime", "pluck", "bubble", "crunch", "splash", "whoosh", "shatter", "squish", "tick", "success", "fail". x is the screen x in pixels (pans the sound left/right). note is an integer 0-20 picking a step on a calm musical scale (for "chime" and "pluck"). Play a sound for every meaningful interaction, but not dozens per frame.
- api.progress(n): report the player's progress toward the goal as an absolute count (e.g. 12 snowflakes caught so far). Call it whenever the count changes. The game is won when n reaches goalN.
- api.say(text): show one short instruction or encouragement line to the player (call it rarely, e.g. at the start and at milestones).

### input
input.hands is an array of 0-3 pointers. Each has:
- x, y: the index fingertip (or mouse / touch point), in canvas pixels
- tips: [thumb, index, middle, ring, pinky] fingertip points {x, y} (for mouse/touch all five equal x, y)
- palm: {x, y}
- pinch: true while thumb and index are pinched together (or the mouse button / finger is down)
- pinchStart, pinchEnd: true on the frame a pinch begins / ends
- px, py: the pinch point (between thumb and index), use it for grabbing
- vx, vy: fingertip velocity in pixels per second; speed: fingertip speed in screen-heights per second (> 1.5 is a fast swipe)
- mouse: true for mouse / touch pointers
Every interaction must work both with hands and with a mouse: hover / move = fingertip, pinch = click / hold. A hand is always "present" over the canvas, so do not treat mere touching as an action unless the idea calls for it (prefer pinch, swipes, or holding still).

## Rules
- Plain modern JavaScript only, inside the three functions plus any helper functions / variables you declare at the top level of your code. No imports, no network, no eval, no DOM, no timers (use dt and api.time), no external images, fonts or files. Draw everything with canvas 2D: shapes, gradients, paths, text.
- Make it beautiful and tactile: soft gradients, glow, easing, particles, squash and stretch, satisfying feedback on every interaction. Calm and sensory, not stressful. Draw a clear visual hint of what to do in the first seconds (and call api.say once with a short instruction).
- Keep it fast: at most a few thousand simple draw calls per frame; no per-pixel loops over the whole screen every frame.
- Keep the code compact: about 120-250 lines. One clear core mechanic done well beats many features.
- Choose a goal that fits the idea and takes about 1-4 minutes to reach at normal difficulty, and report progress with api.progress. After the goal is reached the game should keep playing.
- Robust: never throw; guard against empty input.hands; handle resizes in setup.
- Family friendly content only.

## Output format
Reply with exactly two parts and nothing else:
<meta>{"goalLabel": "short goal shown to the player, e.g. Catch 30 snowflakes", "goalN": 30, "howTo": "one short line telling the player what to do with their hands"}</meta>
<code>
...your JavaScript...
</code>`;

function ideaPrompt(i) {
  const diff = ['chill', 'normal', 'tough'][i.diff ?? 1] || 'normal';
  return [
    `Game name: ${i.title}`,
    `The idea, in the player's words: ${i.pitch || i.desc || i.title}`,
    i.desc && i.pitch ? `The vibe they want: ${i.desc}` : '',
    i.mode && i.mode !== 'custom' ? `(They mentioned it's a bit like a "${i.mode}" game, but make their idea, not that game.)` : '',
    `Colour hue: ${Math.round(+i.hue || 0)} · Challenge: ${diff}`,
    '',
    'Make this game. Be faithful to the idea: its main action, objects and mood should be what the player described. Fill in the details yourself.',
  ].filter(Boolean).join('\n');
}

// when the Idea Box is empty, Claude invents the idea too
// glass.timul's built-in game types: an invented game must not be another one of these
const BUILT_IN = ['smashing fogged glass', 'popping bubble wrap', 'drawing in a zen sand garden', 'lasering through falling sand for gems',
  'blowing and popping soap bubbles', 'swiping flying glass in a timed rush', 'plucking harp strings of light', 'feeding koi in a rippling pond',
  'squishing and stretching slime', 'catching fireflies in a jar', 'marbling ink on water', 'finger painting shapes from prompts',
  'growing trees with tools', 'carving and slicing soap', 'joining stars into constellations'];
function inventPrompt(avoid) {
  return [
    'Nobody put an idea in the Idea Box today, so invent one yourself: a brand-new, calm, deeply satisfying sensory game for the hands.',
    'Think of a tactile, ASMR-like pleasure (something you touch, catch, pinch, sweep, pour, stack, tune, tidy, peel, roll, knead, weave, sort or sculpt) and build the whole game around one clear core action with rich feedback: juicy motion, particles and a sound on every touch.',
    `It must be a genuinely different kind of game from every one of these, not a reskin, recolour or variation of them: ${[...BUILT_IN, ...avoid].join('; ')}.`,
    `Colour hue: ${Math.floor(Math.random() * 360)}, challenge: normal`,
    '',
    'Then build it, small and tight: about 120-200 lines, one core action done really well.',
    'Before you reply, play it once in your head: it starts at once, every touch (hand or mouse) gets a sound and a visible reaction, the goal is reachable in 1-3 minutes, and nothing can get stuck. Fix anything that fails.',
    'In the <meta> JSON also include "title" (2-4 words, a warm evocative name) and "pitch" (one sentence describing the game to players).',
  ].filter(Boolean).join('\n');
}

function check(text, invent) {
  const meta = parse((text.match(/<meta>([\s\S]*?)<\/meta>/) || [])[1] || '');
  const code = ((text.match(/<code>([\s\S]*?)<\/code>/) || [])[1] || '').replace(/^\s*```(?:js|javascript)?\s*|\s*```\s*$/g, '').trim();
  const problems = [];
  if (!meta || typeof meta.goalLabel !== 'string' || !(meta.goalN >= 1 && meta.goalN <= 100000)) problems.push('The <meta> JSON is missing or invalid (needs goalLabel string and goalN number 1-100000).');
  if (!code) problems.push('The <code> block is missing.');
  if (code.length > 90000) problems.push('The code is too long; keep it under 90,000 characters.');
  for (const fn of ['setup', 'update', 'draw']) if (!new RegExp(`function\\s+${fn}\\s*\\(`).test(code)) problems.push(`The code must declare function ${fn}(...).`);
  for (const re of BANNED) if (re.test(code)) problems.push(`The code uses something that isn't allowed: ${re}.`);
  try { new Function('api', code); } catch (e) { problems.push(`The code has a syntax error: ${e.message}`); } // compiles only, never runs it
  if (invent && meta && (typeof meta.title !== 'string' || meta.title.length < 2 || typeof meta.pitch !== 'string')) problems.push('In invent mode the <meta> JSON must also include "title" and "pitch".');
  if (meta && [meta.goalLabel, meta.howTo, meta.title, meta.pitch].some(isBad)) problems.push('Keep the title, goal and instructions family friendly.');
  return { meta, code, problems };
}

// ── cost controls ──
// The daily game is built through the Message Batches API (50% cheaper; it isn't needed instantly). Owner-triggered
// extra builds (test draws and rebuilds) are capped per US-Eastern day; the daily game itself is always allowed.
const BATCH_MAX_WAIT = 2 * 3600 * 1000;   // a batch still running after 2 hours is cancelled and built normally
const extraLimit = () => Math.max(0, Math.floor(+(process.env.EXTRA_BUILDS_PER_DAY ?? 2)));
async function takeExtraBuild() {
  if (!hasDb()) return true;               // local dev server: no database, no cap
  const key = `glass:extrabuilds:${etToday()}`;
  const [n] = await redis([['INCR', key], ['EXPIRE', key, '172800']]);
  if (n > extraLimit()) { await redis([['DECR', key]]); return false; }
  return true;
}
const buildParams = idea => ({ model: MODEL, max_tokens: 24000, output_config: { effort: 'medium' }, system: SYSTEM, messages: [{ role: 'user', content: ideaPrompt(idea) }] });
const textOf = msg => msg.content.filter(b => b.type === 'text').map(b => b.text).join('');

// A live (full-price) build. `prior` continues from an earlier answer that needs fixing, e.g. a batch result.
async function generate(idea, { invent = false, avoid = [], prior = null } = {}) {
  const client = new Anthropic();
  const messages = [{ role: 'user', content: invent ? inventPrompt(avoid) : ideaPrompt(idea) }];
  if (prior) messages.push({ role: 'assistant', content: prior.content }, { role: 'user', content: prior.fix });
  const t0 = Date.now();
  for (let attempt = prior ? 1 : 0; attempt < 2; attempt++) {
    const msg = await client.beta.messages.stream({
      model: modelFor(invent),
      max_tokens: maxFor(invent), // games are kept compact; this caps the cost of one build
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default', // if a safety classifier declines, retry on Anthropic's recommended fallback model
      output_config: { effort: attempt ? 'low' : 'medium' }, // medium is plenty for a small game and much cheaper than high
      system: SYSTEM,
      messages,
    }).finalMessage();
    if (msg.stop_reason === 'refusal') throw new Error('refused');
    const out = check(textOf(msg), invent);
    if (!out.problems.length && msg.stop_reason !== 'max_tokens') return { ...out, model: msg.model };
    // one repair pass if there's time left in the function's budget
    if (Date.now() - t0 > 150000) break;
    messages.push({ role: 'assistant', content: msg.content }, { role: 'user', content: `Please fix these problems and reply again in the same format, with the complete code:\n- ${(msg.stop_reason === 'max_tokens' ? ['The reply was cut off; make the code shorter.'] : out.problems).join('\n- ')}` });
  }
  throw new Error('could not build');
}

const pack = (idea, out) => ({
  title: idea.title, by: idea.by || '', invent: !!idea.invent, pitch: idea.pitch || '', desc: idea.desc || '', hue: Math.round(+idea.hue || 0), diff: idea.diff ?? 1,
  goal: { label: String(out.meta.goalLabel).slice(0, 60), n: Math.round(out.meta.goalN) }, howTo: String(out.meta.howTo || '').slice(0, 160),
  code: out.code, model: out.model || MODEL, at: Date.now(),
});

async function storeGame(day, game) { await redis([['SET', `glass:game:${day}`, JSON.stringify(game)], ['DEL', `glass:building:${day}`]]); return { status: 'ready', game }; }
async function storeFail(day, e) {
  console.error('build failed', day, e && e.message);
  await redis([['SET', `glass:game:${day}`, JSON.stringify({ failed: true, reason: String(e && e.message).slice(0, 200) })], ['DEL', `glass:building:${day}`]]);
  return { status: 'failed' };
}
const fixNote = problems => `Please fix these problems and reply again in the same format, with the complete code:\n- ${problems.join('\n- ')}`;

// ── the half-price nightly build ──
async function submitBatch(day, idea) {
  const client = new Anthropic();
  let params = buildParams(idea);
  if (idea.invent) { const [pickRaw] = await redis([['HGETALL', PICKS]]); params = { ...params, model: modelFor(true), max_tokens: maxFor(true), messages: [{ role: 'user', content: inventPrompt(recentGames(pickRaw)) }] }; }
  const batch = await client.messages.batches.create({ requests: [{ custom_id: `day-${day}`, params }] });
  await redis([['SET', `glass:batch:${day}`, JSON.stringify({ id: batch.id, at: Date.now() }), 'EX', '172800']]);
}
// finish a day live (full price): only when its batch failed, was refused, needs a fix, or took too long
async function finishLive(day, prior) {
  const [raw] = await redis([['HGET', PICKS, day]]);
  const idea = parse(raw);
  if (!idea || idea.none) { await redis([['DEL', `glass:building:${day}`]]); return { status: 'none' }; }
  try {
    if (idea.invent && !idea.title) { // still to be invented: invent and build together
      const [pickRaw] = await redis([['HGETALL', PICKS]]);
      const out = await generate(null, { invent: true, avoid: recentGames(pickRaw), prior }), made = inventedIdea(out);
      await redis([['HSET', PICKS, day, JSON.stringify(made)]]);
      return await storeGame(day, pack(made, out));
    }
    return await storeGame(day, pack(idea, await generate(idea, { prior })));
  } catch (e) { return storeFail(day, e); }
}
// Players waiting on the game poll GET /api/build; at most one of those polls every 15 seconds checks the batch.
async function collectBatch(day, info) {
  const [go] = await redis([['SET', `glass:batchcheck:${day}`, '1', 'NX', 'EX', '15']]);
  if (go !== 'OK' || !info) return { status: 'building' };
  const client = new Anthropic();
  const batch = await client.messages.batches.retrieve(info.id);
  if (batch.processing_status !== 'ended') {
    if (Date.now() - info.at < BATCH_MAX_WAIT) return { status: 'building' };
    try { await client.messages.batches.cancel(info.id); } catch {}
  }
  // take the build over: mark it as building before removing the batch record, so nobody starts a second one
  await redis([['SET', `glass:building:${day}`, '1', 'EX', '330'], ['DEL', `glass:batch:${day}`]]);
  let msg = null;
  if (batch.processing_status === 'ended') for await (const r of await client.messages.batches.results(info.id)) if (r.result.type === 'succeeded') msg = r.result.message;
  if (!msg || msg.stop_reason === 'refusal') return finishLive(day, null);       // errored, expired or refused: build live (with fallbacks)
  const [rawPick] = await redis([['HGET', PICKS, day]]);
  const pick = parse(rawPick) || {}, inventing = !!(pick.invent && !pick.title);
  const out = { ...check(textOf(msg), inventing), model: msg.model };
  if (!out.problems.length && msg.stop_reason !== 'max_tokens') {
    if (inventing) { const made = inventedIdea(out); await redis([['HSET', PICKS, day, JSON.stringify(made)]]); return storeGame(day, pack(made, out)); }
    return storeGame(day, pack(pick, out));
  }
  return finishLive(day, { content: msg.content, fix: fixNote(msg.stop_reason === 'max_tokens' ? ['The reply was cut off; make the code shorter.'] : out.problems) });
}

async function status(day) {
  const [g, building, batchRaw] = await redis([['GET', `glass:game:${day}`], ['GET', `glass:building:${day}`], ['GET', `glass:batch:${day}`]]);
  const game = parse(g);
  if (game && game.failed) return { status: 'failed' };
  if (game) return { status: 'ready', game };
  if (batchRaw) return collectBatch(day, parse(batchRaw));
  if (building) return { status: 'building' };
  return null;
}

// what recent days were about (title and pitch), so a new invention doesn't repeat one
const recentGames = pickRaw => Object.entries(hgetall(pickRaw)).sort((a, b) => b[0].localeCompare(a[0])).map(([, v]) => parse(v))
  .filter(p => p && p.title).slice(0, 40).map(p => p.pitch ? `${p.title} (${p.pitch.slice(0, 120)})` : p.title);
const inventedIdea = out => ({ title: String(out.meta.title).slice(0, 32), pitch: String(out.meta.pitch).slice(0, 300), by: 'glass.timul', hue: Math.floor(Math.random() * 360), diff: 1, invent: true });
// a brand-new idea from Claude, different from the built-in games and recent days
async function invented() {
  const [pickRaw] = await redis([['HGETALL', PICKS]]);
  const out = await generate(null, { invent: true, avoid: recentGames(pickRaw) });
  return { idea: inventedIdea(out), out };
}

async function buildDay(day, { live = false } = {}) {
  const s = await status(day);
  if (s) return s;
  const [raw] = await redis([['HGET', PICKS, day]]);
  let idea = parse(raw);
  if (!idea || idea.none) return { status: 'none' };
  const [got] = await redis([['SET', `glass:building:${day}`, '1', 'NX', 'EX', '330']]);
  if (got !== 'OK') return { status: 'building' };
  if (!live) { // normal case (an idea, or an invention): send it as a half-price batch; players see "Building the game…" meanwhile
    try { await submitBatch(day, idea); await redis([['DEL', `glass:building:${day}`]]); return { status: 'building' }; }
    catch (e) { console.error('batch submit failed, building live instead', e && e.message); }
  }
  try {
    let out;
    if (idea.invent) { ({ idea, out } = await invented()); await redis([['HSET', PICKS, day, JSON.stringify(idea)]]); } // record what was invented
    else out = await generate(idea);
    return await storeGame(day, pack(idea, out));
  } catch (e) { return storeFail(day, e); }
}

module.exports = Object.assign(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const q = req.query || {};
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN && req.method === 'POST' && !(req.body && req.body.health)) return res.status(503).json({ error: 'no-key' });
  try {
    // test builds need only an API key; everything else also needs the database
    const body = req.method === 'POST' ? (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {})) : {};
    if (!body.test && !body.health && !hasDb()) return res.status(501).json({ error: 'not configured' });
    if (req.method === 'GET' && q.cron) {
      // on Vercel the cron must carry CRON_SECRET (and must be refused if the secret isn't set); locally it's open
      const secret = process.env.CRON_SECRET;
      if (secret ? req.headers.authorization !== `Bearer ${secret}` : !!process.env.VERCEL) return res.status(401).json({ error: 'nope' });
      const day = etToday(), idea = await drawFor(day);
      return res.status(200).json(idea ? await buildDay(day) : { status: 'none' }); // submits the half-price batch
    }
    if (req.method === 'GET') {
      const day = String(q.day || '');
      if (!DAY.test(day)) return res.status(400).json({ error: 'bad day' });
      return res.status(200).json((await status(day)) || { status: 'none' });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST' });
    const b = body;
    if (b.health) { // owner dashboard on a local server without the database
      if (!testBuildsOpen() && !isAdmin(b.admin)) return res.status(403).json({ error: 'owner only' });
      return res.status(200).json({ claude: !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN), db: hasDb(), cron: !!process.env.CRON_SECRET });
    }
    if (b.fill) { // owner: a day with no idea game gets a brand-new invented one (once per day, so no cap needed)
      if (!isAdmin(b.admin)) return res.status(403).json({ error: 'owner only' });
      const day = String(b.day || '');
      if (!DAY.test(day)) return res.status(400).json({ error: 'bad day' });
      const [pick, game] = await redis([['HGET', PICKS, day], ['GET', `glass:game:${day}`]]);
      const p = parse(pick);
      if ((p && !p.none) || game) return res.status(409).json({ error: 'already has a game' });
      await redis([['HSET', PICKS, day, '{"invent":true}'], ['DEL', `glass:building:${day}`], ['DEL', `glass:batch:${day}`]]);
      return res.status(200).json(await buildDay(day));
    }
    if (b.rebuild) { // owner: throw away a day's game and build it again (costs one more build)
      if (!isAdmin(b.admin)) return res.status(403).json({ error: 'owner only' });
      const day = String(b.day || '');
      if (!DAY.test(day)) return res.status(400).json({ error: 'bad day' });
      if (!(await takeExtraBuild())) return res.status(429).json({ error: 'build-limit', limit: extraLimit() });
      await redis([['DEL', `glass:game:${day}`], ['DEL', `glass:building:${day}`], ['DEL', `glass:batch:${day}`]]);
      return res.status(200).json(await buildDay(day, { live: true })); // the owner is waiting: build now, not as a batch
    }
    if (b.test) {
      // only the site owner can run test builds (or anyone, when ALLOW_TEST_BUILDS=1 on a local dev server)
      if (!testBuildsOpen() && !isAdmin(b.admin)) return res.status(403).json({ error: 'owner only' });
      if (!(await takeExtraBuild())) return res.status(429).json({ error: 'build-limit', limit: extraLimit() });
      if (b.invent) {
        if (!hasDb()) { // no database locally: invent without the recent-titles list
          const out = await generate(null, { invent: true });
          const idea = { title: String(out.meta.title).slice(0, 32), pitch: String(out.meta.pitch).slice(0, 300), by: 'glass.timul', hue: Math.floor(Math.random() * 360), diff: 1, invent: true };
          return res.status(200).json({ status: 'ready', idea, game: pack(idea, out) });
        }
        const { idea, out } = await invented();
        return res.status(200).json({ status: 'ready', idea, game: pack(idea, out) });
      }
      const idea = b.idea || {};
      if (!idea.title || !(idea.pitch || idea.desc)) return res.status(400).json({ error: 'bad idea' });
      return res.status(200).json({ status: 'ready', game: pack(idea, await generate(idea)) });
    }
    const day = String(b.day || '');
    if (!nearToday(day)) return res.status(400).json({ error: 'bad day' }); // only today's (or yesterday's / tomorrow's) drawn idea can be built
    return res.status(200).json(await buildDay(day));
  } catch (e) {
    console.error(e);
    return res.status(502).json({ error: 'build unavailable' });
  }
}, { config: { maxDuration: 300 } });
