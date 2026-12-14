// Vercel serverless function: POST /api/ping  { day: "YYYY-MM-DD", first: "YYYY-MM-DD", event: "visit" | "play" }
// Anonymous usage counts for the owner's metrics page (api/metrics.js). No ids, names or cookies are sent:
// the page only says which day it is, which day this browser first opened glass, and whether a game was finished.
// The page sends each event at most once per browser per day (it remembers that in localStorage).
//
// Stored in Upstash Redis:
//   glass:m:<day>        hash  visit, play, new          (counts for that day)
//   glass:cohort:<first> hash  <days since first> -> n   (how many first-day players came back k days later)

const TTL = String(60 * 60 * 24 * 400);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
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

const daysBetween = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);
// the page sends its local date; accept it only if it's within a day and a half of the server's (time zones)
const nearToday = d => DAY.test(d) && Math.abs(Date.parse(d + 'T12:00:00Z') - Date.now()) < 36 * 3600 * 1000;

// turn a request body into the Redis commands to run, or null if it isn't valid (exported for tests)
function commandsFor(body, now = nearToday) {
  const day = String(body.day || ''), first = String(body.first || ''), event = body.event;
  if (!now(day) || !DAY.test(first) || (event !== 'visit' && event !== 'play')) return null;
  const k = daysBetween(first, day);
  if (!(k >= 0 && k <= 120)) return null;
  const cmds = [['HINCRBY', `glass:m:${day}`, event, '1'], ['EXPIRE', `glass:m:${day}`, TTL]];
  if (event === 'visit') {
    if (k === 0) cmds.push(['HINCRBY', `glass:m:${day}`, 'new', '1']);
    cmds.push(['HINCRBY', `glass:cohort:${first}`, String(k), '1'], ['EXPIRE', `glass:cohort:${first}`, TTL]);
  }
  return cmds;
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!DB_URL() || !DB_TOKEN()) return res.status(204).end();
  let body = req.body || {};
  if (typeof body === 'string') { try { body = JSON.parse(body || '{}'); } catch { body = {}; } }
  const cmds = commandsFor(body);
  if (!cmds) return res.status(400).json({ error: 'bad input' });
  try { await redis(cmds); return res.status(204).end(); } catch { return res.status(502).json({ error: 'unavailable' }); }
};
module.exports.commandsFor = commandsFor;
module.exports.daysBetween = daysBetween;
