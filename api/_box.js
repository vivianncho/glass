// Shared Idea Box helpers for api/suggest.js and api/build.js (files starting with "_" are not routes on Vercel).

const IDEAS = 'glass:ideas2', LIKES = 'glass:likes', PICKS = 'glass:picks';
const DAY = /^\d{4}-\d{2}-\d{2}$/;

// Database: Upstash Redis. Vercel's Upstash integration may name the settings KV_REST_API_* instead; both work.
const DB_URL = () => process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const DB_TOKEN = () => process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

async function redis(cmds) {
  const r = await fetch(`${DB_URL()}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${DB_TOKEN()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds),
  });
  if (!r.ok) throw new Error(`redis ${r.status}`);
  return (await r.json()).map(x => x.result);
}

// Every day gets a game: an idea drawn from the box, or one of glass.timul's own games when the box is empty.
const isDrawDay = () => true;
// the site owner's key (ADMIN_KEY env var), compared in constant time
const crypto = require('crypto');
function isAdmin(key) {
  const want = process.env.ADMIN_KEY || '', got = String(key || '');
  if (want.length < 16 || got.length !== want.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}
const etToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
// the page sends its local date; accept it only if it's within a day of the server's (time zones)
const nearToday = d => DAY.test(d) && Math.abs(Date.parse(d + 'T12:00:00Z') - Date.now()) < 36 * 3600 * 1000;
const parse = s => { try { return JSON.parse(s); } catch { return null; } };
const hgetall = arr => { const m = {}; for (let i = 0; i + 1 < (arr || []).length; i += 2) m[arr[i]] = arr[i + 1]; return m; };
// what other players may see of an idea (never the edit token)
const pub = (i, likes = 0) => ({ id: i.id, title: i.title, pitch: i.pitch, mode: i.mode, as: i.as, hue: i.hue, desc: i.desc, diff: i.diff, by: i.by,
  public: !!i.public, approved: !!i.approved, likes: +likes || 0, etDay: i.etDay });

// Draw `day`'s game from the box, once, for everyone. Every idea locked in before that day gets one ticket
// plus one per like. Returns the picked idea. When the box is empty the day is marked { invent: true } and Claude
// invents a brand-new game, so no two days are the same (INVENT_ON_EMPTY=0 shows a built-in game instead).
async function drawFor(day) {
  if (!isDrawDay(day)) return null;
  const [existing] = await redis([['HGET', PICKS, day]]);
  if (existing) { const p = parse(existing); return p && !p.none ? p : null; }
  const [ideaRaw, likeRaw] = await redis([['HGETALL', IDEAS], ['HGETALL', LIKES]]);
  const ideas = Object.values(hgetall(ideaRaw)).map(parse).filter(Boolean), likes = hgetall(likeRaw);
  const pool = ideas.filter(i => i.etDay < day && i.approved); // only ideas the owner has checked
  let choice = null;
  if (pool.length) {
    const w = pool.map(i => 1 + Math.max(0, +likes[i.id] || 0)), total = w.reduce((a, b) => a + b, 0);
    let r = Math.random() * total; choice = pool.find((_, k) => (r -= w[k]) < 0) || pool[pool.length - 1];
  }
  // empty box: Claude invents a brand-new game so no two days are the same (INVENT_ON_EMPTY=0 shows a built-in game instead)
  const val = choice ? JSON.stringify(pub(choice, likes[choice.id])) : process.env.INVENT_ON_EMPTY === '0' ? '{"none":true}' : '{"invent":true}';
  const [won] = await redis([['HSETNX', PICKS, day, val]]);
  if (won !== 1) { const [raw] = await redis([['HGET', PICKS, day]]); const p = parse(raw); return p && !p.none ? p : null; }
  if (choice) await redis([['HDEL', IDEAS, choice.id], ['HDEL', LIKES, choice.id], ['DEL', `glass:liked:${choice.id}`]]);
  const p = parse(val);
  return p && !p.none ? p : null;
}

const hasDb = () => !!(DB_URL() && DB_TOKEN());
// Test builds without the owner key are allowed only on a local dev server, never on Vercel (which sets VERCEL=1).
const testBuildsOpen = () => process.env.ALLOW_TEST_BUILDS === '1' && !process.env.VERCEL;

module.exports = { hasDb, testBuildsOpen, IDEAS, LIKES, PICKS, DAY, redis, isDrawDay, isAdmin, etToday, nearToday, parse, hgetall, pub, drawFor };
