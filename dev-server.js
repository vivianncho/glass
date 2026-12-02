// Local development server: serves the page and runs the api/ functions the way Vercel does.
//   npm run dev                                  → http://localhost:8000
//   ANTHROPIC_API_KEY=sk-ant-... npm run dev     → "Test the draw" builds real games
// Reads .env.local if present. Test builds are on by default here (ALLOW_TEST_BUILDS=1); it only listens on
// this computer. Without Upstash settings the Idea Box keeps ideas in your browser, which is fine for testing.
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = __dirname, PORT = +process.env.PORT || 8000;

// .env.local is re-read on every API request, so saving a new key there works without restarting.
const fromFile = new Set();
function loadEnv() {
  const f = path.join(ROOT, '.env.local');
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    const v = m[2].replace(/^["']|["']$/g, '');
    if (!v) { if (fromFile.has(m[1])) delete process.env[m[1]]; continue; }      // empty = not set
    if (!(m[1] in process.env) || fromFile.has(m[1])) { process.env[m[1]] = v; fromFile.add(m[1]); }
  }
}
loadEnv();
process.env.ALLOW_TEST_BUILDS ??= '1';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const fn = url.pathname.match(/^\/api\/([a-z]+)$/);
  if (fn) {
    loadEnv();
    const file = path.join(ROOT, 'api', fn[1] + '.js');
    if (!fs.existsSync(file)) { res.writeHead(404).end(); return; }
    let raw = ''; for await (const chunk of req) raw += chunk;
    req.query = Object.fromEntries(url.searchParams);
    try { req.body = raw ? JSON.parse(raw) : {}; } catch { req.body = raw; }
    res.status = code => { res.statusCode = code; return res; };
    res.json = obj => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(obj)); return res; };
    const t0 = Date.now();
    res.on('finish', () => console.log(`${req.method} ${url.pathname} → ${res.statusCode} (${((Date.now() - t0) / 1000).toFixed(1)}s)`));
    try { await require(file)(req, res); }
    catch (e) { console.error(e); if (!res.headersSent) res.status(500).json({ error: 'server error' }); }
    return;
  }
  const rel = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT + path.sep) || rel.includes('/.') || rel.startsWith('/node_modules') || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end('Not found'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(PORT, '127.0.0.1', () => {
  console.log(`glass.timul running at http://localhost:${PORT}`);
  console.log(process.env.ANTHROPIC_API_KEY ? 'Anthropic API key found: "Test the draw" will build real games.' : 'No ANTHROPIC_API_KEY yet: paste it into .env.local and save (no restart needed).');
});
