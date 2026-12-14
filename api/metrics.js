// Vercel serverless function: GET /api/metrics?key=<ADMIN_KEY>&days=30
// Owner-only usage summary built from the anonymous counts api/ping.js stores. Replies with JSON:
//   { days: [{ day, visitors, players, new }], totals, retention: { d1, d7 } }
// visitors = browsers that opened glass that day, players = browsers that finished a game, new = first-ever visits.
// Retention d1 / d7 = of the browsers whose first day is old enough, the share that came back exactly 1 / 7 days later.
// A browser counts once per day, so one child on two devices counts twice and a cleared browser looks new.

const crypto = require('crypto');
const { daysBetween } = require('./ping.js');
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
function isAdmin(key) {
  const want = process.env.ADMIN_KEY || '', got = String(key || '');
  if (want.length < 16 || got.length !== want.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}
const hgetall = arr => { const m = {}; for (let i = 0; i + 1 < (arr || []).length; i += 2) m[arr[i]] = +arr[i + 1] || 0; return m; };
const etDay = (offset = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' })
  .format(new Date(Date.now() - offset * 86400000));

// pure summary so it can be tested without Redis
function summarize(dayList, dayCounts, cohorts, today) {
  const days = dayList.map((day, i) => ({ day, visitors: dayCounts[i].visit || 0, players: dayCounts[i].play || 0, new: dayCounts[i].new || 0 }));
  const totals = days.reduce((t, d) => ({ visits: t.visits + d.visitors, plays: t.plays + d.players, new: t.new + d.new }), { visits: 0, plays: 0, new: 0 });
  const ret = k => {
    let base = 0, back = 0;
    dayList.forEach((day, i) => {
      if (daysBetween(day, today) < k) return; // cohort too young to judge
      base += cohorts[i]['0'] || 0; back += cohorts[i][String(k)] || 0;
    });
    return { cohort: base, returned: back, pct: base ? Math.round((back / base) * 1000) / 10 : null };
  };
  const played = totals.visits ? Math.round((totals.plays / totals.visits) * 1000) / 10 : null;
  return { days, totals: { ...totals, playRatePct: played }, retention: { d1: ret(1), d7: ret(7) } };
}

module.exports = async (req, res) => {
  if (!isAdmin(req.query && req.query.key)) return res.status(403).json({ error: 'owner only' });
  if (!DB_URL() || !DB_TOKEN()) return res.status(501).json({ error: 'stats not configured' });
  const n = Math.min(120, Math.max(1, +(req.query.days || 30) || 30));
  const dayList = Array.from({ length: n }, (_, i) => etDay(n - 1 - i));
  try {
    const raw = await redis([...dayList.map(d => ['HGETALL', `glass:m:${d}`]), ...dayList.map(d => ['HGETALL', `glass:cohort:${d}`])]);
    const out = summarize(dayList, raw.slice(0, n).map(hgetall), raw.slice(n).map(hgetall), etDay(0));
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(out);
  } catch { return res.status(502).json({ error: 'stats unavailable' }); }
};
module.exports.summarize = summarize;
