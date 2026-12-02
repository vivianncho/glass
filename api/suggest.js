// Vercel serverless function for the Idea Box.
//
//   GET  /api/suggest?today=YYYY-MM-DD
//        → { picks, pending, ideas: [public ideas, most liked first], etToday }
//   POST /api/suggest { action: 'mine', mine: [{ id, token }] }  → { mine: { id: idea } }   (your own ideas, checked by token)
//   POST /api/suggest { action: 'create', title, pitch, hue, desc, diff, by, public, today, voter, plus } → { ok, id, token, etDay, pending }
//   POST /api/suggest { action: 'edit', id, token, ...same fields }   → { ok }   (until midnight US Eastern on the day it was made)
//   POST /api/suggest { action: 'delete', id, token }                 → { ok }   (any time before it's drawn)
//   POST /api/suggest { action: 'like', id, voter, on }                → { ok, likes }
//   POST /api/suggest { action: 'remove' | 'approve' | 'admin-list' | 'admin-check', admin, id? }  → owner only (ADMIN_KEY)
// Every new or edited idea waits for the owner's approval before anyone else can see it or it can be drawn.
//
// An idea is a description of a brand-new game. When it's drawn, api/build.js has Claude write that game.
// Every day the first visitor's GET (or the daily cron in api/build.js) draws one idea from the box; see
// drawFor() in api/_box.js. Text is length-limited, stripped of markup and checked for bad language
// (api/_words.js); the page always renders it as plain text. There is still no human review: see README.

const { isBad } = require('./_words.js');
const { hasDb, IDEAS, LIKES, PICKS, redis, isAdmin, etToday, nearToday, parse, hgetall, pub, drawFor } = require('./_box.js');

const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

// validate the editable fields; returns [fields, error]
function fields(b) {
  const f = {
    title: clean(b.title, 32), pitch: clean(b.pitch, 1000), hue: Math.round(Number(b.hue)) % 360,
    desc: clean(b.desc, 120), diff: clamp(Math.round(Number(b.diff) || 1), 0, 2), by: clean(b.by, 20), public: b.public !== false, // a name or nickname for the credits: shown only if the idea is chosen
  };
  if (f.title.length < 2 || f.pitch.length < 10 || !(f.hue >= 0)) return [null, 'bad input'];
  if ([f.title, f.pitch, f.desc, f.by].some(isBad)) return [null, 'language'];
  return [f, null];
}

module.exports = async (req, res) => {
  if (!hasDb()) return res.status(501).json({ error: 'idea box not configured' });
  res.setHeader('Cache-Control', 'no-store');
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'anon';
  try {
    if (req.method === 'POST') {
      const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const action = b.action || 'create';

      if (action === 'like') {
        const id = String(b.id || ''), voter = String(b.voter || '').slice(0, 40);
        if (!id || voter.length < 8) return res.status(400).json({ error: 'bad input' });
        const [n] = await redis([['INCR', `glass:rlv:${ip}`], ['EXPIRE', `glass:rlv:${ip}`, '3600']]);
        if (n > 300) return res.status(429).json({ error: 'slow down' });
        const [raw] = await redis([['HGET', IDEAS, id]]);
        const idea = parse(raw);
        if (!idea || !idea.public) return res.status(404).json({ error: 'gone' });
        const [changed] = await redis([[b.on === false ? 'SREM' : 'SADD', `glass:liked:${id}`, voter]]);
        if (changed) await redis([['HINCRBY', LIKES, id, b.on === false ? '-1' : '1']]);
        const [likes] = await redis([['HGET', LIKES, id]]);
        return res.status(200).json({ ok: true, likes: Math.max(0, +likes || 0) });
      }

      if (action === 'mine') { // your own ideas (private ones too), proven with each idea's secret edit token
        const want = (Array.isArray(b.mine) ? b.mine : []).slice(0, 30).filter(m => m && typeof m.id === 'string' && typeof m.token === 'string');
        if (!want.length) return res.status(200).json({ mine: {} });
        const [raws, likeRaw] = await redis([['HMGET', IDEAS, ...want.map(m => m.id)], ['HGETALL', LIKES]]);
        const likes = hgetall(likeRaw), mine = {};
        (raws || []).forEach((raw, k) => { const i = parse(raw); if (i && i.token === want[k].token) mine[i.id] = pub(i, likes[i.id]); });
        return res.status(200).json({ mine });
      }

      if (action === 'admin-check' || action === 'admin-list' || action === 'remove' || action === 'admin-status' || action === 'approve') {
        // owner tools: a few wrong guesses an hour per address, then locked out
        if (!isAdmin(b.admin)) {
          const [n] = await redis([['INCR', `glass:rla:${ip}`], ['EXPIRE', `glass:rla:${ip}`, '3600']]);
          return res.status(n > 10 ? 429 : 403).json({ error: 'not owner' });
        }
        if (action === 'admin-check') return res.status(200).json({ ok: true });
        if (action === 'admin-status') { // the owner dashboard: settings, the last 7 days and the Idea Box
          const days = Array.from({ length: 7 }, (_, k) => { const d = new Date(Date.now() - k * 864e5); return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); });
          const [pickRaw, ideaRaw, ...rest] = await redis([['HGETALL', PICKS], ['HGETALL', IDEAS], ...days.flatMap(d => [['GET', `glass:game:${d}`], ['GET', `glass:building:${d}`], ['ZCARD', `glass:times:${d}`]])]);
          const picks = hgetall(pickRaw), ideas = Object.values(hgetall(ideaRaw)).map(parse).filter(Boolean);
          const out = days.map((d, k) => {
            const p = parse(picks[d]), g = parse(rest[k * 3]);
            const build = g ? (g.failed ? 'failed' : 'ready') : rest[k * 3 + 1] ? 'building' : p && !p.none ? 'waiting' : 'none';
            return { day: d, pick: p && !p.none ? { title: p.title || '', by: p.by || '', invent: !!p.invent } : null, build, title: g && !g.failed ? g.title : '', goal: g && g.goal ? g.goal.label : '', reason: g && g.failed ? g.reason : '', players: +rest[k * 3 + 2] || 0 };
          });
          return res.status(200).json({ db: true, claude: !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN), cron: !!process.env.CRON_SECRET,
            ideas: { total: ideas.length, public: ideas.filter(i => i.public).length, waiting: ideas.filter(i => !i.approved).length }, days: out, etToday: etToday() });
        }
        if (action === 'approve') { // the owner checked it: it can now be shown (if public) and drawn
          const id = String(b.id || ''), [raw] = await redis([['HGET', IDEAS, id]]), idea = parse(raw);
          if (!idea) return res.status(404).json({ error: 'gone' });
          await redis([['HSET', IDEAS, id, JSON.stringify({ ...idea, approved: true })]]);
          return res.status(200).json({ ok: true });
        }
        if (action === 'admin-list') { // every idea, private and waiting ones too
          const [ideaRaw, likeRaw] = await redis([['HGETALL', IDEAS], ['HGETALL', LIKES]]);
          const likes = hgetall(likeRaw);
          return res.status(200).json({ ideas: Object.values(hgetall(ideaRaw)).map(parse).filter(Boolean).map(i => pub(i, likes[i.id])) });
        }
        const id = String(b.id || '');
        await redis([['HDEL', IDEAS, id], ['HDEL', LIKES, id], ['DEL', `glass:liked:${id}`]]);
        return res.status(200).json({ ok: true });
      }

      if (action === 'edit' || action === 'delete') {
        const id = String(b.id || ''), [raw] = await redis([['HGET', IDEAS, id]]), idea = parse(raw);
        if (!idea) return res.status(404).json({ error: 'gone' });               // already drawn, or never existed
        if (!b.token || b.token !== idea.token) return res.status(403).json({ error: 'not yours' });
        if (action === 'delete') {
          await redis([['HDEL', IDEAS, id], ['HDEL', LIKES, id], ['DEL', `glass:liked:${id}`]]);
          return res.status(200).json({ ok: true });
        }
        if (idea.etDay !== etToday()) return res.status(409).json({ error: 'locked' }); // editing closes at midnight Eastern
        const [f, err] = fields(b);
        if (err) return res.status(400).json({ error: err });
        await redis([['HSET', IDEAS, id, JSON.stringify({ ...idea, ...f, approved: false })]]); // changed text is checked again
        return res.status(200).json({ ok: true });
      }

      // create: one new idea a day per player (five for glass.timul+ members), and at most 6 an hour per address.
      // NOTE: players are identified by a random id their browser keeps, and glass.timul+ is a client-side flag
      // until there are real accounts (see README), so this limit stops casual spam, not a determined person.
      const [f, err] = fields(b);
      if (err) return res.status(400).json({ error: err });
      const voter = String(b.voter || '').slice(0, 40);
      if (voter.length < 8) return res.status(400).json({ error: 'bad input' });
      const limit = b.plus ? 5 : 1, dayKey = `glass:ideasday:${etToday()}:${voter}`;
      const [n, , made] = await redis([['INCR', `glass:rl:${ip}`], ['EXPIRE', `glass:rl:${ip}`, '3600'], ['INCR', dayKey], ['EXPIRE', dayKey, '172800']]);
      if (made > limit) { await redis([['DECR', dayKey]]); return res.status(429).json({ error: 'daily-limit', limit }); }
      if (n > 6) { await redis([['DECR', dayKey]]); return res.status(429).json({ error: 'slow down' }); }
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      const token = Array.from({ length: 3 }, () => Math.random().toString(36).slice(2, 10)).join('');
      const idea = { id, token, ...f, approved: false, etDay: etToday(), at: Date.now() }; // hidden until the owner approves it
      const [, pending] = await redis([['HSET', IDEAS, id, JSON.stringify(idea)], ['HLEN', IDEAS]]);
      return res.status(200).json({ ok: true, id, token, etDay: idea.etDay, pending });
    }
    if (req.method !== 'GET') return res.status(405).json({ error: 'GET or POST' });

    const q = req.query || {}, today = String(q.today || '');
    if (nearToday(today)) await drawFor(today);
    const [pickRaw, ideaRaw, likeRaw] = await redis([['HGETALL', PICKS], ['HGETALL', IDEAS], ['HGETALL', LIKES]]);
    const picks = hgetall(pickRaw), ideas = Object.values(hgetall(ideaRaw)).map(parse).filter(Boolean), likes = hgetall(likeRaw);
    const out = {};
    for (const [d, raw] of Object.entries(picks)) { const i = parse(raw); if (i && !i.none) out[d] = i; }
    const list = ideas.filter(i => i.public && i.approved).map(i => ({ ...pub(i, likes[i.id]), by: '' })) // names only appear on a chosen game
      .sort((a, b) => b.likes - a.likes || (b.id > a.id ? 1 : -1)).slice(0, 40);
    return res.status(200).json({ picks: out, pending: ideas.length, ideas: list, etToday: etToday() });
  } catch (e) {
    return res.status(502).json({ error: 'idea box unavailable' });
  }
};
