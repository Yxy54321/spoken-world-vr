// Spoken World VR on your own computer.
//   node site/build.mjs && node site/serve.js      then open http://localhost:8080
// Supports any AI API key typed into the page OR auto-loaded from environment / .env:
//   DEEPSEEK_API_KEY=sk-...          (DeepSeek)
//   GEMINI_API_KEY=AIza...           (Google Gemini)
//   OPENAI_API_KEY=sk-...            (OpenAI)
//   OPENROUTER_API_KEY=sk-or-...     (OpenRouter)
//   SILICONFLOW_API_KEY=sk-...       (SiliconFlow 硅基流动)
//   DASHSCOPE_API_KEY=sk-...         (DashScope / Qwen 阿里云百炼)
//   Optional overrides: SW_PROVIDER, SW_BASE_URL, SW_MODEL, SW_API_KEY
// Also serves pre-warmed local 44.1 kHz neural English NPC TTS at POST /__tts when @huggingface/transformers is installed.
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const ROOT = fs.existsSync(path.join(__dirname, 'index.html')) ? __dirname : path.join(__dirname, 'dist'), PORT = +process.env.PORT || 8080;
const ENVS = [
  process.env.SW_ENV_FILE,
  path.join(__dirname, '.env'),
  path.join(__dirname, '..', '.env'),
  path.join(os.homedir(), '.env.gemini'),
  path.join(os.homedir(), 'Documents', '.env.gemini'),
].filter(Boolean);

const KEY_SPECS = [
  { env: 'DEEPSEEK_API_KEY', provider: 'deepseek' },
  { env: 'OPENAI_API_KEY', provider: 'openai' },
  { env: 'OPENROUTER_API_KEY', provider: 'openrouter' },
  { env: 'SILICONFLOW_API_KEY', provider: 'siliconflow' },
  { env: 'DASHSCOPE_API_KEY', provider: 'dashscope' },
  { env: 'GEMINI_API_KEY', provider: 'gemini' },
  { env: 'GOOGLE_API_KEY', provider: 'gemini' },
  { env: 'SW_API_KEY', provider: 'custom' },
];

function parseEnvFile(f) {
  let txt;
  try { txt = fs.readFileSync(f, 'utf8'); } catch (e) { return null; }
  const out = {};
  for (const line of txt.split('\n')) {
    const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (!m) continue;
    const v = m[2].trim().replace(/^['"]|['"]$/g, '');
    if (v) out[m[1]] = v;
  }
  return out;
}

function pickFrom(map, from) {
  const forcedProv = (map.SW_PROVIDER || '').trim().toLowerCase();
  const baseUrl = (map.SW_BASE_URL || '').trim();
  const model = (map.SW_MODEL || '').trim();
  if (forcedProv) {
    const pref = KEY_SPECS.find((s) => s.provider === forcedProv && map[s.env]);
    const anyKey = pref ? map[pref.env] : map.SW_API_KEY;
    if (anyKey) return { key: anyKey.trim(), provider: forcedProv, baseUrl, model, from };
  }
  for (const spec of KEY_SPECS) {
    if (map[spec.env]) {
      return { key: map[spec.env].trim(), provider: forcedProv || spec.provider, baseUrl, model, from };
    }
  }
  return null;
}

function findKey() { // -> { key, provider, baseUrl, model, from } or null
  const fromEnv = pickFrom(process.env, 'environment variables');
  if (fromEnv) return fromEnv;
  for (const f of ENVS) {
    const parsed = parseEnvFile(f);
    if (!parsed) continue;
    const hit = pickFrom(parsed, f);
    if (hit) return hit;
  }
  return null;
}

/* ---------- optional local neural TTS (site/tts.mjs) ---------- */
let ttsMod = null;
const ttsBoot = import('./tts.mjs')
  .then((m) => { ttsMod = m; m.initLocalTts().catch(() => {}); return m; })
  .catch(() => null);

function readJsonBody(req, limitBytes) {
  return new Promise((res, rej) => {
    let body = '', len = 0;
    req.on('data', (c) => {
      len += c.length;
      if (len > (limitBytes || 16384)) { rej(new Error('body too large')); req.destroy(); return; }
      body += c;
    });
    req.on('end', () => { try { res(JSON.parse(body || '{}')); } catch (e) { rej(e); } });
    req.on('error', rej);
  });
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mp4': 'video/mp4', '.webm': 'video/webm', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.wav': 'audio/wav' };
const HOSTS = new Set(['localhost:' + PORT, '127.0.0.1:' + PORT, '[::1]:' + PORT]);
function isLocalReq(q) {
  const site = q.headers['sec-fetch-site'];
  return HOSTS.has(String(q.headers.host || '').toLowerCase()) && (!site || site === 'same-origin');
}

http.createServer(async (q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]);
  if (p === '/__key') { // only for this server's own page: the right Host (no other name pointed at this machine), and not a request made by another site
    const ok = isLocalReq(q) && !q.headers.origin, k = ok ? findKey() : null;
    r.writeHead(ok ? 200 : 403, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    r.end(JSON.stringify(k ? { key: k.key, provider: k.provider, baseUrl: k.baseUrl || undefined, model: k.model || undefined } : {}));
    return;
  }
  if (p === '/__tts/status') {
    if (!isLocalReq(q)) { r.writeHead(403); r.end('forbidden'); return; }
    await ttsBoot;
    const st = ttsMod ? ttsMod.getTtsStatus() : { available: false, ready: false };
    r.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    r.end(JSON.stringify(st));
    return;
  }
  if (p === '/__tts' && q.method === 'POST') {
    if (!isLocalReq(q)) { r.writeHead(403); r.end('forbidden'); return; }
    await ttsBoot;
    if (!ttsMod) { r.writeHead(503); r.end('local TTS unavailable'); return; }
    try {
      const payload = await readJsonBody(q, 16384);
      const out = await ttsMod.synthesizeWav(payload || {});
      r.writeHead(200, {
        'content-type': 'audio/wav',
        'content-length': out.wav.length,
        'cache-control': 'no-store',
        'x-tts-ms': String(out.ms),
        'x-tts-cached': out.cached ? '1' : '0',
        'x-tts-voice': out.voice,
      });
      r.end(out.wav);
    } catch (e) {
      r.writeHead(500, { 'content-type': 'application/json' });
      r.end(JSON.stringify({ error: String((e && e.message) || e) }));
    }
    return;
  }
  if (p === '/') p = '/index.html';
  const f = path.join(ROOT, p); if (!f.startsWith(ROOT + path.sep) || path.basename(f).startsWith('.') || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end('not found'); return; }
  const size = fs.statSync(f).size, type = TYPES[path.extname(f)] || 'application/octet-stream', m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || '');
  if (m) { const a = +m[1], b = m[2] ? Math.min(+m[2], size - 1) : size - 1; r.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1, 'cache-control': 'no-store' }); fs.createReadStream(f, { start: a, end: b }).pipe(r); return; }
  r.writeHead(200, { 'content-type': type, 'content-length': size, 'accept-ranges': 'bytes', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(r);
}).listen(PORT, '127.0.0.1', () => {
  const k = findKey();
  console.log('Spoken World VR is at http://localhost:' + PORT + '  (Ctrl+C to stop)');
  console.log(k
    ? `AI key (${k.provider}${k.model ? ' / ' + k.model : ''}): found in ${k.from} (the page will auto-connect)`
    : 'AI key: none found, so the page will ask for one. To skip that, put DEEPSEEK_API_KEY=... (or GEMINI_API_KEY / OPENAI_API_KEY) in ' + path.join(__dirname, '.env'));
});
