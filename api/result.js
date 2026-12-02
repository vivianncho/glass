// Vercel serverless function: POST /api/result  { day: "YYYY-MM-DD", secs: 42.3, score?: 87, metric?: "acc" | "pts" }
// Stores the finish time (and, for games that have one, the score: paint accuracy % or rush points) for that
// day's game and replies with how it compares to everyone else:
//   { total, slower, percentile, avg, hist: [20 bucket counts], you: bucket index, lo, hi,
//     score?: { metric, total, percentile, avg, hist, you, lo, hi } }
// For time, lower is better and `percentile` = % of other players you were faster than.
// For score, higher is better and `percentile` = % of other players you beat.
//
// Storage is Upstash Redis (free tier is plenty). Set these env vars in Vercel:
//   UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN (or KV_REST_API_URL, KV_REST_API_TOKEN from Vercel's Upstash integration)
// Note: anyone can post a result, so treat rankings as for-fun until there are accounts.

const BUCKETS = 20;
const TTL = String(60 * 60 * 24 * 400);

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

// add one value to a day's sorted set and summarise where it sits
async function rank(key, val, higherBetter) {
  const member = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const [, , , , total, beaten, sum] = await redis([
    ['ZADD', key, String(val), member],
    ['EXPIRE', key, TTL],
    ['INCRBYFLOAT', `${key}:sum`, String(val)],
    ['EXPIRE', `${key}:sum`, TTL],
    ['ZCARD', key],
    higherBetter ? ['ZCOUNT', key, '-inf', `(${val}`] : ['ZCOUNT', key, `(${val}`, '+inf'],
    ['GET', `${key}:sum`],
  ]);
  // chart range: trim the slow / low 5% tail so one outlier doesn't squash everyone else
  const iLo = higherBetter ? Math.floor((total - 1) * 0.05) : 0, iHi = higherBetter ? total - 1 : Math.floor((total - 1) * 0.95);
  const [a, b] = await redis([['ZRANGE', key, String(iLo), String(iLo), 'WITHSCORES'], ['ZRANGE', key, String(iHi), String(iHi), 'WITHSCORES']]);
  const lo = Number(a[1]), hi = Math.max(Number(b[1]), lo + 1), step = (hi - lo) / BUCKETS;
  const hist = await redis(Array.from({ length: BUCKETS }, (_, i) => {
    const x = lo + step * i;
    return ['ZCOUNT', key, i === 0 ? '-inf' : `(${x}`, i === BUCKETS - 1 ? '+inf' : String(lo + step * (i + 1))];
  }));
  return {
    total, percentile: total > 1 ? Math.round((beaten / (total - 1)) * 100) : 100,
    avg: Math.round((Number(sum) / total) * 10) / 10, hist,
    you: Math.min(BUCKETS - 1, Math.max(0, Math.floor((val - lo) / step))), lo, hi, beaten,
  };
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  if (!DB_URL() || !DB_TOKEN()) return res.status(501).json({ error: 'stats not configured' });

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const day = String(body.day || ''), secs = Number(body.secs);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !(secs > 0 && secs < 6 * 3600)) return res.status(400).json({ error: 'bad input' });
  const metric = body.metric === 'acc' || body.metric === 'pts' ? body.metric : null, score = Number(body.score);
  const scoreOk = metric && Number.isFinite(score) && score >= 0 && score <= (metric === 'acc' ? 100 : 100000);

  try {
    const t = await rank(`glass:times:${day}`, secs, false);
    const out = { total: t.total, slower: t.beaten, percentile: t.percentile, avg: t.avg, hist: t.hist, you: t.you, lo: t.lo, hi: t.hi };
    if (scoreOk) { const s = await rank(`glass:scores:${metric}:${day}`, score, true); delete s.beaten; out.score = { metric, ...s }; }
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(out);
  } catch (e) {
    return res.status(502).json({ error: 'stats unavailable' });
  }
};
