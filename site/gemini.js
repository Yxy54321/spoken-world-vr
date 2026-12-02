/* Spoken World VR on the open web: Universal Multi-Provider AI Host.
   Supports:
   - DeepSeek (deepseek-chat / deepseek-reasoner) & any OpenAI-compatible API
     (OpenAI, OpenRouter, SiliconFlow, DashScope/Qwen, or custom Base URL + Model)
   - Google Gemini (Gemini 4 Hydrogen + Gemini 3.5 Transcribe Live voice + Gemini Omni video)
   - Free Preview Mode with browser Web Speech API fallback (no key required for local grammar spells)
   Keys stay strictly in this browser and go directly from the browser to your chosen API endpoint.
   Registers window.SW_HOST before app/js/host.js runs. */
(function () {
  'use strict';

  const GEMINI_API = 'https://generativelanguage.googleapis.com/v1beta';
  const GEMINI_WS = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
  const GEMINI_TEXT = { quick: ['gemini-4-hydrogen', 'low'], default: ['gemini-4-hydrogen', 'low'], complex: ['gemini-4-hydrogen', 'medium'] };
  const GEMINI_TASK = { shot: ['gemini-3.5-flash-lite', 'low'] };
  const GEMINI_LIVE = 'gemini-3.5-transcribe-live';
  const GEMINI_OMNI = ['gemini-omni-1.2-flash', 'gemini-omni-1.1-flash'];

  const PROVIDERS = {
    deepseek: {
      id: 'deepseek', label: 'DeepSeek (V4.1 Flash)', short: 'DeepSeek V4.1', kind: 'openai',
      baseUrl: 'https://api.deepseek.com',
      model: 'deepseek-flash',
      modelHint: 'deepseek-flash (V4.1 Flash) / deepseek-v4-pro',
      keyUrl: 'https://platform.deepseek.com/api_keys',
      keyPlaceholder: 'sk-...',
    },
    gemini: {
      id: 'gemini', label: 'Google Gemini', short: 'Gemini', kind: 'gemini',
      baseUrl: GEMINI_API,
      model: 'gemini-4-hydrogen',
      modelHint: 'gemini-4-hydrogen',
      keyUrl: 'https://aistudio.google.com/apikey',
      keyPlaceholder: 'AIza...',
    },
    openai: {
      id: 'openai', label: 'OpenAI', short: 'OpenAI', kind: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      modelHint: 'gpt-4o-mini / gpt-4o / gpt-4.1',
      keyUrl: 'https://platform.openai.com/api-keys',
      keyPlaceholder: 'sk-...',
    },
    openrouter: {
      id: 'openrouter', label: 'OpenRouter', short: 'OpenRouter', kind: 'openai',
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'deepseek/deepseek-chat-v3-0324',
      modelHint: 'deepseek/deepseek-chat-v3-0324 / anthropic/claude-sonnet-4',
      keyUrl: 'https://openrouter.ai/keys',
      keyPlaceholder: 'sk-or-...',
    },
    siliconflow: {
      id: 'siliconflow', label: '硅基流动 SiliconFlow', short: 'SiliconFlow', kind: 'openai',
      baseUrl: 'https://api.siliconflow.cn/v1',
      model: 'deepseek-ai/DeepSeek-V3',
      modelHint: 'deepseek-ai/DeepSeek-V3 / Qwen/Qwen2.5-Coder-32B-Instruct',
      keyUrl: 'https://cloud.siliconflow.cn/account/ak',
      keyPlaceholder: 'sk-...',
    },
    dashscope: {
      id: 'dashscope', label: '阿里云百炼 Qwen', short: 'Qwen', kind: 'openai',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      model: 'qwen-plus',
      modelHint: 'qwen-plus / qwen-max / qwen3-coder-plus',
      keyUrl: 'https://bailian.console.aliyun.com/',
      keyPlaceholder: 'sk-...',
    },
    custom: {
      id: 'custom', label: '自定义 OpenAI 兼容 / Custom', short: 'Custom', kind: 'openai',
      baseUrl: 'https://api.deepseek.com',
      model: 'deepseek-flash',
      modelHint: '任意模型名 / model id',
      keyUrl: 'https://platform.deepseek.com/api_keys',
      keyPlaceholder: 'sk-...',
    },
  };

  const CFG_KEY = 'sw.ai.cfg.v1';
  const MANUAL_KEY = 'sw.ai.manual.v1';
  const LEGACY_SK = 'sw.gemini.key';
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const zh = (() => {
    try {
      const p = JSON.parse(localStorage.getItem('yanchu.prefs.v2') || '{}');
      if (p.ui === 'zh' || p.ui === 'en') return p.ui === 'zh';
    } catch (e) {}
    return /^zh/i.test(navigator.language || '');
  })();
  const T = (a, b) => (zh ? a : b);
  const COUNTED = location.hostname === 'spoken-world.vercel.app';

  /* ---------- config state (provider + key + baseUrl + model) ---------- */
  let cfg = { provider: 'deepseek', key: '', baseUrl: PROVIDERS.deepseek.baseUrl, model: PROVIDERS.deepseek.model };

  function normBase(url) {
    return String(url || '').trim().replace(/\/+$/, '');
  }
  function chatUrl(base) {
    const b = normBase(base);
    if (/\/chat\/completions$/i.test(b)) return b;
    return b + '/chat/completions';
  }
  function modelsUrl(base) {
    const b = normBase(base).replace(/\/chat\/completions$/i, '');
    return b + '/models';
  }
  function providerMeta(id) {
    return PROVIDERS[id] || PROVIDERS.custom;
  }

  function applyCfg(next, remember) {
    const meta = providerMeta(next.provider || 'deepseek');
    cfg = {
      provider: meta.id,
      key: String(next.key || '').trim(),
      baseUrl: normBase(next.baseUrl || meta.baseUrl),
      model: String(next.model || meta.model).trim() || meta.model,
    };
    if (remember !== undefined) {
      try {
        const raw = JSON.stringify(cfg);
        sessionStorage.setItem(CFG_KEY, raw);
        if (remember) localStorage.setItem(CFG_KEY, raw);
        else localStorage.removeItem(CFG_KEY);
      } catch (e) {}
    }
  }

  function forget() {
    cfg.key = '';
    try {
      sessionStorage.removeItem(CFG_KEY);
      localStorage.removeItem(CFG_KEY);
      sessionStorage.removeItem(LEGACY_SK);
      localStorage.removeItem(LEGACY_SK);
    } catch (e) {}
  }

  // Load saved config (priority: URL hash -> local .env on localhost unless manually switched -> sessionStorage -> localStorage -> legacy Gemini key)
  let hasHashKey = false;
  let storedCfg = null;
  (function loadInitialCfg() {
    try {
      const h = (location.hash || '').replace(/^#/, '');
      if (h && /(?:^|&)key=/.test(h)) {
        const ps = new URLSearchParams(h);
        const hk = (ps.get('key') || '').trim();
        if (hk) {
          let hp = (ps.get('provider') || '').trim().toLowerCase();
          if (!hp || !PROVIDERS[hp]) hp = /^AIza/i.test(hk) ? 'gemini' : 'deepseek';
          const meta = providerMeta(hp);
          applyCfg({
            provider: hp,
            key: hk,
            baseUrl: (ps.get('base') || ps.get('baseUrl') || meta.baseUrl).trim(),
            model: (ps.get('model') || meta.model).trim(),
          }, true);
          hasHashKey = true;
          try { sessionStorage.setItem(MANUAL_KEY, '1'); } catch (e) {}
          try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
          return;
        }
      }
    } catch (e) {}

    try {
      const raw = sessionStorage.getItem(CFG_KEY) || localStorage.getItem(CFG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.key) storedCfg = parsed;
      }
    } catch (e) {}

    if (!storedCfg) {
      try {
        const oldKey = sessionStorage.getItem(LEGACY_SK) || localStorage.getItem(LEGACY_SK) || '';
        if (oldKey) storedCfg = { provider: 'gemini', key: oldKey, baseUrl: GEMINI_API, model: 'gemini-4-hydrogen' };
      } catch (e) {}
    }

    const preferEnv = local && !hasHashKey && !(() => { try { return !!sessionStorage.getItem(MANUAL_KEY); } catch (e) { return false; } })();
    if (storedCfg && !preferEnv) applyCfg(storedCfg);
  })();

  let keyOk = null;
  const keyReady = new Promise((r) => { keyOk = r; });
  if (cfg.key) keyOk(cfg);

  /* ---------- key validation ---------- */
  async function checkGemini(k) {
    const r = await fetch(GEMINI_API + '/models/' + GEMINI_TEXT.default[0], { headers: { 'x-goog-api-key': k } });
    if (r.ok) return '';
    let m = ''; try { const j = await r.json(); m = (j.error && j.error.message) || ''; } catch (e) {}
    if (r.status === 400 || r.status === 401 || r.status === 403) return T('这个 Gemini key 用不了：', 'This Gemini key does not work: ') + (m || r.status);
    if (r.status === 404) return T('这个 key 还用不了 Gemini 4 Hydrogen。', 'This key cannot use Gemini 4 Hydrogen yet.');
    return T('暂时连不上 Gemini：', 'Gemini cannot be reached right now: ') + (m || r.status);
  }

  async function checkOpenAI(c) {
    const headers = { Authorization: 'Bearer ' + c.key };
    if (c.provider === 'openrouter') { headers['HTTP-Referer'] = location.origin; headers['X-Title'] = 'Spoken World VR'; }
    // Step 1: Try free GET /models check first
    try {
      const r = await fetch(modelsUrl(c.baseUrl), { headers });
      if (r.ok) {
        if (c.provider === 'deepseek') {
          try {
            const j = await r.json();
            const ids = Array.isArray(j && j.data) ? j.data.map((x) => x.id).filter(Boolean) : [];
            if (ids.length && !ids.includes(c.model)) {
              return T('DeepSeek 没有这个模型名：', 'Model not found on DeepSeek: ') + c.model + T('（可用：', ' (available: ') + ids.join(', ') + T('）', ')');
            }
          } catch (e) {}
        }
        return '';
      }
      if (r.status === 401 || r.status === 403) {
        let m = ''; try { const j = await r.json(); m = (j.error && j.error.message) || ''; } catch (e) {}
        return T('API Key 无效或无权限：', 'Invalid or unauthorized API key: ') + (m || r.status);
      }
      if (r.status === 402) return T('账户余额不足（HTTP 402），请先充值。', 'Insufficient account balance (HTTP 402).');
    } catch (e) {
      // Fall through to POST /chat/completions probe in case /models is disabled or has different CORS
    }
    // Step 2: Tiny 4-token chat probe (validates both key, CORS, and model name!)
    const r2 = await fetch(chatUrl(c.baseUrl), {
      method: 'POST',
      headers: Object.assign({ 'content-type': 'application/json' }, headers),
      body: JSON.stringify({ model: c.model, messages: [{ role: 'user', content: 'ok' }], max_tokens: 4 }),
    });
    if (r2.ok) return '';
    let m = ''; try { const j = await r2.json(); m = (j.error && j.error.message) || ''; } catch (e) {}
    if (r2.status === 401 || r2.status === 403) return T('API Key 无效或无权限：', 'Invalid API key: ') + (m || r2.status);
    if (r2.status === 402) return T('账户余额不足（HTTP 402），请先充值。', 'Insufficient balance (HTTP 402).');
    if (r2.status === 404) return T('接口地址或模型名不对：', 'Endpoint or model not found: ') + (m || c.model);
    return T('连接接口失败：', 'Could not reach API: ') + (m || ('HTTP ' + r2.status));
  }

  async function checkConfig(c) {
    const meta = providerMeta(c.provider);
    if (meta.kind === 'gemini') return checkGemini(c.key);
    return checkOpenAI(c);
  }

  /* ---------- errors, in the shape the page expects ---------- */
  async function apiErr(r) {
    let j = null; try { j = await r.json(); } catch (e) {}
    const m = (j && j.error && j.error.message) || ('HTTP ' + r.status), st = (j && j.error && j.error.status) || '';
    const bad = r.status === 401 || r.status === 403 || (r.status === 400 && /api key|API_KEY|invalid_api_key/i.test(m + st));
    if (r.status === 402) {
      const msg = T('当前 API 账户余额不足（HTTP 402），请充值或切换其他模型。', 'Insufficient API balance (HTTP 402). Top up or switch provider.');
      try { if (window.YX && YX.ui && YX.ui.toast) YX.ui.toast(msg, 6000); } catch (e) {}
      return { code: 'rate_limited', status: 402, message: msg };
    }
    if (bad) {
      forget();
      setTimeout(() => {
        if (window.YX && YX.vr && YX.vr.isPresenting && YX.vr.isPresenting()) {
          if (YX.ui && YX.ui.toast) YX.ui.toast(T('API key 失效，请退出 VR 更换。', 'API key stopped working; exit VR to update.'), 5500);
        } else askKey(T('这个 key 不能用了，请换一个。', 'This key stopped working. Please enter another.'));
      }, 0);
    }
    return { code: r.status === 429 ? 'rate_limited' : bad ? 'not_granted' : r.status === 404 ? 'model_unavailable' : 'model_error', status: r.status, message: m };
  }

  /* ---------- the AI: unified streaming sample(input, opts) for Gemini + DeepSeek/OpenAI-compatible ---------- */
  const usage = [];
  async function sample(input, opts) {
    const t0 = performance.now();
    try {
      await keyReady;
      if (!cfg.key) {
        needKey({ what: 'say', text: '' });
        throw { code: 'not_granted', message: T('请先配置 API Key', 'Please add an API key first') };
      }
      const meta = providerMeta(cfg.provider);
      if (meta.kind === 'gemini') return await sampleGemini(input, opts, t0);
      return await sampleOpenAI(input, opts, t0);
    } catch (e) {
      usage.push({
        provider: cfg.provider,
        tier: (opts && opts.modelTier) || 'default',
        error: (e && (e.name === 'AbortError' ? 'aborted' : e.code || e.message)) || String(e),
        ms: Math.round(performance.now() - t0),
      });
      throw e;
    }
  }

  async function sampleGemini(input, opts, t0) {
    opts = opts || {};
    const [model, level] = GEMINI_TASK[opts.task] || GEMINI_TEXT[opts.modelTier] || GEMINI_TEXT.default;
    const contents = typeof input === 'string'
      ? [{ role: 'user', parts: [{ text: input }] }]
      : (input || []).map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(m.content) }] }));
    const body = { contents, generationConfig: { thinkingConfig: { thinkingLevel: level }, maxOutputTokens: 32768 } };
    const r = await fetch(GEMINI_API + '/models/' + model + ':streamGenerateContent?alt=sse', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.key },
      body: JSON.stringify(body),
      signal: opts.signal,
    });
    if (!r.ok) throw await apiErr(r);
    const rd = r.body.getReader(), dec = new TextDecoder();
    let buf = '', text = '', fin = '', blocked = '', um = null, ttft = 0;
    const take = (ev) => {
      for (const line of ev.split('\n')) {
        if (!line.startsWith('data:')) continue;
        let j; try { j = JSON.parse(line.slice(5).trim()); } catch (e) { continue; }
        if (j.promptFeedback && j.promptFeedback.blockReason) blocked = j.promptFeedback.blockReason;
        if (j.usageMetadata) um = j.usageMetadata;
        const c = j.candidates && j.candidates[0]; if (!c) continue;
        if (c.finishReason) fin = c.finishReason;
        let delta = '';
        for (const p of (c.content && c.content.parts) || []) if (p.text && !p.thought) delta += p.text;
        if (delta) {
          if (!ttft) ttft = performance.now() - t0;
          text += delta;
          if (opts.onText) try { opts.onText({ text, delta }); } catch (e) { console.warn(e); }
        }
      }
    };
    for (;;) {
      const { value, done } = await rd.read(); if (done) break;
      buf += dec.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let i; while ((i = buf.indexOf('\n\n')) >= 0) { take(buf.slice(0, i)); buf = buf.slice(i + 2); }
    }
    if (buf.trim()) take(buf);
    usage.push({
      provider: 'gemini', tier: opts.modelTier || 'default', model, level,
      in: (um && um.promptTokenCount) || 0, cached: (um && um.cachedContentTokenCount) || 0,
      out: (um && um.candidatesTokenCount) || 0, thoughts: (um && um.thoughtsTokenCount) || 0,
      ttft: Math.round(ttft), ms: Math.round(performance.now() - t0),
    });
    if (blocked && !text) throw { code: 'refused', message: blocked };
    return { text, truncated: fin === 'MAX_TOKENS', modelTierApplied: model + ' · ' + level };
  }

  async function sampleOpenAI(input, opts, t0) {
    opts = opts || {};
    const model = cfg.model || providerMeta(cfg.provider).model;
    const messages = typeof input === 'string'
      ? [{ role: 'user', content: input }]
      : (input || []).map((m) => ({
          role: m.role === 'assistant' || m.role === 'system' ? m.role : 'user',
          content: String(m.content),
        }));

    const headers = { 'content-type': 'application/json', Authorization: 'Bearer ' + cfg.key };
    if (cfg.provider === 'openrouter') { headers['HTTP-Referer'] = location.origin; headers['X-Title'] = 'Spoken World VR'; }

    const doFetch = (withMax) => {
      const body = { model, messages, stream: true };
      if (withMax) body.max_tokens = /^deepseek-(flash|v4)/i.test(model) ? 32768 : 8192;
      return fetch(chatUrl(cfg.baseUrl), { method: 'POST', headers, body: JSON.stringify(body), signal: opts.signal });
    };

    let r = await doFetch(true);
    // If an older or reasoning-only endpoint rejects `max_tokens: 8192` with HTTP 400, retry cleanly without max_tokens
    if (r.status === 400) {
      let errTxt = ''; try { errTxt = await r.clone().text(); } catch (e) {}
      if (/max_tokens|max_completion_tokens/i.test(errTxt)) r = await doFetch(false);
    }
    if (!r.ok) throw await apiErr(r);

    const rd = r.body.getReader(), dec = new TextDecoder();
    let buf = '', text = '', fin = '', um = null, ttft = 0;

    const takeLine = (rawLine) => {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) return;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') return;
      let j; try { j = JSON.parse(payload); } catch (e) { return; }
      if (j.usage) um = j.usage;
      const ch = j.choices && j.choices[0];
      if (!ch) return;
      if (ch.finish_reason) fin = ch.finish_reason;
      // Only take visible assistant content (ignore reasoning_content from deepseek-reasoner / QwQ so JSONL ops stay clean!)
      const d = ch.delta || ch.message || {};
      const delta = typeof d.content === 'string' ? d.content : '';
      if (delta) {
        if (!ttft) ttft = performance.now() - t0;
        text += delta;
        if (opts.onText) try { opts.onText({ text, delta }); } catch (e) { console.warn(e); }
      }
    };

    for (;;) {
      const { value, done } = await rd.read(); if (done) break;
      buf += dec.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        takeLine(buf.slice(0, idx));
        buf = buf.slice(idx + 1);
      }
    }
    if (buf.trim()) takeLine(buf);

    usage.push({
      provider: cfg.provider, tier: opts.modelTier || 'default', model,
      in: (um && um.prompt_tokens) || 0, out: (um && um.completion_tokens) || 0,
      ttft: Math.round(ttft), ms: Math.round(performance.now() - t0),
    });
    return { text, truncated: fin === 'length', modelTierApplied: providerMeta(cfg.provider).label + ' · ' + model };
  }

  /* ---------- voice: Gemini 3.5 Transcribe Live (when using Gemini) + Web Speech API (for DeepSeek/OpenAI/Preview!) ---------- */
  function makeGeminiDict() {
    const L = { p: [], f: [], s: [] }, emit = (k, e) => { for (const fn of L[k]) try { fn(e); } catch (x) { console.warn(x); } };
    const PROC = 'class P extends AudioWorkletProcessor{process(i){const c=i[0]&&i[0][0];if(c)this.port.postMessage(c.slice(0));return true}}registerProcessor("sw-pcm",P);';
    let sess = null;
    const cjk = (s) => /^[⺀-鿿가-힯　-〿＀-￯]/.test(s);
    function b64(i16) { const u8 = new Uint8Array(i16.buffer); let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
    function send(s, m) { if (s.closed) return; if (s.ready && s.ws && s.ws.readyState === 1) { try { s.ws.send(JSON.stringify(m)); } catch (e) {} } else if (!s.ready) s.queue.push(m); }
    function mic(s) {
      const rate = s.ac.sampleRate, step = rate / 16000; let acc = [], pos = 0;
      s.push = (f) => {
        if (step === 1) { for (let i = 0; i < f.length; i++) acc.push(f[i]); }
        else { for (; pos < f.length - 1; pos += step) { const i = Math.floor(pos), t = pos - i; acc.push(f[i] * (1 - t) + f[i + 1] * t); } pos -= f.length; }
        while (acc.length >= 1600) { const part = acc.splice(0, 1600), o = new Int16Array(1600); for (let i = 0; i < 1600; i++) { const v = Math.max(-1, Math.min(1, part[i])); o[i] = v < 0 ? v * 0x8000 : v * 0x7fff; } send(s, { realtimeInput: { audio: { data: b64(o), mimeType: 'audio/pcm;rate=16000' } } }); }
      };
      s.flush = () => { if (!acc.length) return; const o = new Int16Array(acc.length); acc.forEach((v, i) => { v = Math.max(-1, Math.min(1, v)); o[i] = v < 0 ? v * 0x8000 : v * 0x7fff; }); acc = []; send(s, { realtimeInput: { audio: { data: b64(o), mimeType: 'audio/pcm;rate=16000' } } }); };
    }
    function open(s, lang) {
      s.ws = new WebSocket(GEMINI_WS + '?key=' + encodeURIComponent(cfg.key));
      s.ws.onopen = () => s.ws.send(JSON.stringify({ setup: { model: 'models/' + GEMINI_LIVE, generationConfig: { responseModalities: ['TEXT'] }, inputAudioTranscription: { languageCodes: lang ? [lang] : [] } } }));
      s.ws.onmessage = async (ev) => {
        let m; try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : await ev.data.text()); } catch (e) { return; }
        s.lastMsg = performance.now();
        if (m.setupComplete) { s.ready = true; const q = s.queue; s.queue = []; for (const x of q) send(s, x); return; }
        const sc = m.serverContent; if (!sc || s !== sess) return;
        const it = sc.interimInputTranscription && sc.interimInputTranscription.text, ft = sc.inputTranscription && sc.inputTranscription.text;
        if (it != null && it !== '') { s.partial = it; emit('p', { text: (s.finals && !cjk(it) ? ' ' : '') + it }); }
        if (ft != null && ft.trim()) { s.partial = ''; emit('f', { text: (s.finals && !cjk(ft) ? ' ' : '') + ft.trim() }); s.finals++; }
      };
      s.ws.onclose = (ev) => { s.closed = true; if (s === sess && !s.stopping) { const long = performance.now() - s.t0 > 9.5 * 60e3; end(s); emit('s', { state: 'idle', reason: long ? 'time_limit' : 'error' }); if (ev.code !== 1000) console.warn('voice session closed', ev.code, ev.reason); } };
      s.ws.onerror = () => {};
    }
    function end(s) {
      try { if (s.flush) s.flush(); } catch (e) {}
      try { if (s.node) s.node.port.onmessage = null; } catch (e) {}
      try { if (s.stream) s.stream.getTracks().forEach((t) => t.stop()); } catch (e) {}
      try { if (s.ac) s.ac.close(); } catch (e) {}
      if (sess === s) sess = null;
    }
    async function start(opt) {
      if (sess) await stop();
      if (!cfg.key || cfg.provider !== 'gemini') throw { code: 'unavailable', message: 'no gemini key' };
      let ac; try { ac = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: 16000 }); } catch (e) { ac = new (window.AudioContext || window.webkitAudioContext)(); }
      const s = (sess = { ac, queue: [], ready: false, finals: 0, partial: '', closed: false, stopping: false, lastMsg: 0, t0: performance.now() });
      emit('s', { state: 'starting' });
      try {
        try { await ac.resume(); } catch (e) {}
        s.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      } catch (e) { end(s); emit('s', { state: 'idle', reason: 'error' }); throw { code: e && e.name === 'NotAllowedError' ? 'not_granted' : 'unavailable', message: String((e && e.message) || e) }; }
      if (s !== sess) { end(s); return; }
      open(s, opt && opt.language);
      mic(s);
      try { await ac.audioWorklet.addModule(URL.createObjectURL(new Blob([PROC], { type: 'application/javascript' }))); } catch (e) { end(s); emit('s', { state: 'idle', reason: 'error' }); throw { code: 'unavailable', message: 'audio' }; }
      const src = ac.createMediaStreamSource(s.stream), node = (s.node = new AudioWorkletNode(ac, 'sw-pcm')), mute = ac.createGain(); mute.gain.value = 0;
      node.port.onmessage = (e) => { if (s === sess && !s.stopping) s.push(e.data); };
      src.connect(node); node.connect(mute); mute.connect(ac.destination);
      emit('s', { state: 'listening' });
    }
    async function stop() {
      const s = sess; if (!s) return; s.stopping = true; emit('s', { state: 'finishing' });
      end(s); sess = s;
      send(s, { realtimeInput: { audioStreamEnd: true } });
      const n0 = s.finals, t0 = performance.now();
      await new Promise((res) => { const iv = setInterval(() => { const el = performance.now() - t0, quiet = performance.now() - s.lastMsg > 650; if (s.closed || el > 4000 || (quiet && (s.finals > n0 || (el > 1200 && !s.partial)))) { clearInterval(iv); res(); } }, 50); });
      if (s.partial && s.finals === n0) { emit('f', { text: (s.finals && !cjk(s.partial) ? ' ' : '') + s.partial }); s.partial = ''; }
      sess = null; try { s.ws.close(1000); } catch (e) {}
      emit('s', { state: 'idle', reason: 'stopped' });
    }
    return { start, stop, onPartial: (f) => L.p.push(f), onFinal: (f) => L.f.push(f), onState: (f) => L.s.push(f) };
  }

  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  function makeWebSpeechDict() {
    if (!SpeechRec) return null;
    const L = { p: [], f: [], s: [] }, emit = (k, e) => { for (const fn of L[k]) try { fn(e); } catch (x) { console.warn(x); } };
    let rec = null, stopping = false;
    async function start(opt) {
      if (rec) await stop();
      stopping = false;
      const r = (rec = new SpeechRec());
      r.continuous = true;
      r.interimResults = true;
      const lang = (opt && opt.language) || (window.YX && window.YX.lang) || (zh ? 'zh' : 'en');
      r.lang = /^zh/i.test(lang) ? 'zh-CN' : 'en-US';
      emit('s', { state: 'starting' });
      r.onstart = () => { if (rec === r) emit('s', { state: 'listening' }); };
      r.onresult = (ev) => {
        if (rec !== r) return;
        let interim = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const res = ev.results[i], txt = (res[0] && res[0].transcript) || '';
          if (res.isFinal) { if (txt.trim()) emit('f', { text: txt.trim() }); }
          else interim += txt;
        }
        if (interim) emit('p', { text: interim });
      };
      r.onerror = (ev) => {
        if (rec !== r) return;
        const err = ev && ev.error;
        if (err === 'no-speech' || err === 'aborted') return;
        rec = null;
        emit('s', { state: 'idle', reason: 'error' });
      };
      r.onend = () => {
        if (rec === r) { rec = null; emit('s', { state: 'idle', reason: stopping ? 'stopped' : 'ended' }); }
      };
      try { r.start(); } catch (e) { rec = null; emit('s', { state: 'idle', reason: 'error' }); throw { code: 'unavailable', message: String(e) }; }
    }
    async function stop() {
      const r = rec; if (!r) return;
      stopping = true;
      emit('s', { state: 'finishing' });
      try { r.stop(); } catch (e) {}
      await new Promise((res) => setTimeout(res, 260));
      if (rec === r) { rec = null; emit('s', { state: 'idle', reason: 'stopped' }); }
    }
    return { start, stop, onPartial: (f) => L.p.push(f), onFinal: (f) => L.f.push(f), onState: (f) => L.s.push(f), _fallback: true };
  }

  const canGeminiVoice = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.WebSocket && window.AudioWorkletNode);
  function makeHybridVoice() {
    const gem = canGeminiVoice ? makeGeminiDict() : null;
    const web = makeWebSpeechDict();
    if (!gem && !web) return null;
    const L = { p: [], f: [], s: [] };
    let active = null;
    const wire = (d) => {
      if (!d) return;
      d.onPartial((e) => { if (active === d) for (const fn of L.p) try { fn(e); } catch (x) {} });
      d.onFinal((e) => { if (active === d) for (const fn of L.f) try { fn(e); } catch (x) {} });
      d.onState((e) => { if (active === d) for (const fn of L.s) try { fn(e); } catch (x) {} });
    };
    wire(gem); wire(web);
    return {
      start: (opt) => {
        active = (cfg.key && cfg.provider === 'gemini' && gem) ? gem : web;
        if (!active) return Promise.reject({ code: 'unavailable', message: 'no voice' });
        return active.start(opt);
      },
      stop: () => (active ? active.stop() : Promise.resolve()),
      onPartial: (f) => L.p.push(f),
      onFinal: (f) => L.f.push(f),
      onState: (f) => L.s.push(f),
    };
  }

  /* ---------- saving files ---------- */
  const downloads = { save: ({ filename, data }) => { const b = data instanceof Blob ? data : new Blob([data == null ? '' : data], { type: 'text/plain;charset=utf-8' }); const u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = filename || 'download'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60e3); return Promise.resolve({ ok: true }); } };

  /* ---------- real footage: Gemini Omni (only when Gemini key is active) ---------- */
  const blobB64 = (b) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.onerror = () => rej(fr.error); fr.readAsDataURL(b); });
  const b64Blob = (s, type) => { const bin = atob(s), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return new Blob([u8], { type }); };
  function findVideo(o, depth) {
    if (!o || typeof o !== 'object' || depth > 8) return null;
    if (o.type === 'video' && typeof o.data === 'string' && o.data.length > 100) return o;
    for (const k of Object.keys(o)) { const r = findVideo(o[k], (depth || 0) + 1); if (r) return r; }
    return null;
  }
  const recMime = () => ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; } });
  async function cropTile(blob, k, n, signal) {
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.src = URL.createObjectURL(blob);
    await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = () => rej(new Error('the clip could not be read')); });
    const c = document.createElement('canvas'); c.width = 1280; c.height = 720; const g = c.getContext('2d'), w = v.videoWidth / n, h = v.videoHeight;
    const draw = () => { try { g.drawImage(v, k * w, 0, w, h, 0, 0, 1280, 720); } catch (e) {} };
    const mime = recMime(), mr = new MediaRecorder(c.captureStream(30), mime ? { mimeType: mime, videoBitsPerSecond: 16e6 } : undefined), chunks = [];
    mr.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    const done = new Promise((res) => { mr.onstop = res; });
    draw(); mr.start(250);
    let on = true; const pump = () => { if (!on) return; draw(); if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(pump); else requestAnimationFrame(pump); }; pump();
    if (signal) signal.addEventListener('abort', () => { try { v.pause(); } catch (e) {} on = false; try { mr.stop(); } catch (e) {} });
    await v.play(); await new Promise((res) => { v.onended = res; if (signal) signal.addEventListener('abort', res); });
    on = false; draw(); mr.stop(); await done; URL.revokeObjectURL(v.src);
    if (signal && signal.aborted) throw new DOMException('aborted', 'AbortError');
    return new Blob(chunks, { type: (mr.mimeType || mime || 'video/webm').split(';')[0] });
  }
  async function makeReal(job) {
    if (!cfg.key || cfg.provider !== 'gemini') {
      needKey({ what: 'real', text: '' });
      throw { code: 'not_granted', message: T('“转成实拍”需要切换为 Google Gemini API key（其他模型可导出录像自行转制）', 'Make it real requires a Google Gemini API key (other providers export 3D clips)') };
    }
    await keyReady; const say = job.onState || (() => {});
    let blob = job.blob, previz = null;
    if (job.tiles > 1 && job.tile >= 0) { say(T('正在剪出这个机位…', 'Cutting out this angle…')); previz = blob = await cropTile(blob, job.tile, job.tiles, job.signal); }
    say(T('Gemini Omni 生成中，通常一两分钟…', 'Gemini Omni is working, usually a minute or two…'));
    const data = await blobB64(blob), mime = (blob.type || job.type || 'video/mp4').split(';')[0];
    let last = null;
    for (const model of GEMINI_OMNI) {
      const body = { model, input: [{ type: 'user_input', content: [{ type: 'text', text: job.prompt }, { type: 'video', data, mime_type: mime }] }], generation_config: { video_config: { task: 'edit' } }, response_modalities: ['video'], response_format: { type: 'video' } };
      const r = await fetch(GEMINI_API + '/interactions', { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.key }, body: JSON.stringify(body), signal: job.signal });
      if (!r.ok) { last = await apiErr(r); if (last.code === 'model_unavailable' || (last.status === 400 && /model/i.test(last.message))) continue; throw new Error(last.message); }
      let j = await r.json();
      for (let i = 0; i < 120 && j && (j.status === 'in_progress' || j.status === 'queued') && j.id; i++) {
        await new Promise((res) => setTimeout(res, 3000)); if (job.signal && job.signal.aborted) throw new DOMException('aborted', 'AbortError');
        const g = await fetch(GEMINI_API + '/interactions/' + encodeURIComponent(j.id), { headers: { 'x-goog-api-key': cfg.key }, signal: job.signal }); if (!g.ok) throw new Error((await apiErr(g)).message); j = await g.json();
      }
      const vid = findVideo(j, 0); if (!vid) throw new Error(T('模型没有返回视频', 'The model returned no video') + (j && j.status ? ' (' + j.status + ')' : ''));
      return { real: b64Blob(vid.data, vid.mime_type || vid.mimeType || 'video/mp4'), previz, model };
    }
    throw new Error((last && last.message) || T('这个 key 用不了 Gemini Omni', 'This key cannot use Gemini Omni'));
  }

  /* ---------- register SW_HOST ---------- */
  const CLIPS = 'Recorded video. Click one to watch it, then press Make it real (Gemini) or export.';
  const DROP = 'Press Make it real (Gemini), or drop footage you made elsewhere.';
  const hybridVoice = SpeechRec ? makeHybridVoice() : null;
  window.SW_HOST = {
    name: 'multi-ai',
    ai: keyReady.then(() => sample),
    voice: hybridVoice ? Promise.resolve(hybridVoice) : (canGeminiVoice ? keyReady.then(() => (cfg.provider === 'gemini' ? makeGeminiDict() : null)) : null),
    save: downloads,
    video: { name: 'Gemini Omni', makeReal },
    gate: null,
    parallel: 6,
    access: { open: (q) => needKey(q) },
    getConfig: () => ({ provider: cfg.provider, label: providerMeta(cfg.provider).label, model: cfg.model, baseUrl: cfg.baseUrl, hasKey: !!cfg.key }),
    getTtsCreds: () => (cfg.key && (cfg.provider === 'openai' || cfg.provider === 'gemini')) ? { provider: cfg.provider, key: cfg.key, baseUrl: cfg.baseUrl } : null,
    openSettings: () => askKey(),
    strings: {
      aiReady: ['AI 可用（支持 DeepSeek / Gemini / OpenAI 等）', 'AI available (DeepSeek / Gemini / OpenAI...)'],
      aiLater: ['预览：还没有填 API key，只有当场生效的指令能用', 'Preview: no API key yet, so only instant commands work'],
      needTag: ['需要 key', 'needs key'],
      fClipsS: ['录好的视频。点开观看，用 Gemini Key 可一键转实拍，或导出交由其他视频模型。', CLIPS],
      cmpB2: ['用 Gemini Key 点“转成实拍”，或者把别处做好的实拍视频拖到这里。', DROP],
      cmpBT: ['Gemini Omni / 外部视频模型', 'Gemini Omni / external video model'],
    },
    usage,
    providers: PROVIDERS,
    secret: true, // AI-written object code runs strictly inside an isolated network-free Web Worker (app/js/ops.js)
  };

  /* ---------- multi-provider API key dialog & switchers ---------- */
  let demo = false, pending = '', lastNeed = 0;
  const NEED = {
    say: ['这句话需要 AI 模型来理解', 'That one needs an AI API key'],
    build: ['造没见过的东西需要 AI 模型', 'Building something new needs an AI API key'],
    scene: ['规划一整片场景需要 AI 模型', 'Building a whole scene needs an AI API key'],
    shot: ['设计这个运镜需要 AI 模型', 'Designing that shot needs an AI API key'],
    path: ['设计这条路线需要 AI 模型', 'Designing that path needs an AI API key'],
    talk: ['镇上的人要靠 AI 才会自由对话', 'People here answer through your AI model'],
    voice: ['开口说话需要语音权限或 Gemini key', 'Voice needs microphone permission or a Gemini key'],
    real: ['“转成实拍”仅支持 Google Gemini Omni', 'Make it real requires a Google Gemini key'],
  };

  function needKey(q) {
    if (cfg.key && !(q && q.what === 'real' && cfg.provider !== 'gemini')) return;
    q = q || {};
    const now = performance.now();
    if (now - lastNeed < 900 && document.getElementById('keyGate')) return;
    lastNeed = now;
    if (window.YX && YX.vr && YX.vr.isPresenting && YX.vr.isPresenting()) {
      const lbl = NEED[q.what] ? T(NEED[q.what][0], NEED[q.what][1]) : T('这个功能需要 AI API key', 'This needs an AI API key');
      if (YX.ui && YX.ui.toast) YX.ui.toast(lbl + T('（退出 VR 填入 DeepSeek / Gemini 等 key 即可）', ' (exit VR to add DeepSeek / Gemini / OpenAI key)'), 5500);
      return;
    }
    if (q.text && q.what !== 'talk' && q.what !== 'voice') pending = String(q.text).slice(0, 300);
    askKey('', { what: NEED[q.what] ? q.what : 'say', text: q.text || '' });
  }

  function demoBar(on) {
    let b = document.getElementById('demoBar');
    if (!on) { if (b) b.remove(); return; }
    if (b) return;
    if (!document.getElementById('demoBarStyle')) {
      const st = document.createElement('style');
      st.id = 'demoBarStyle';
      st.textContent = '#demoBar{position:fixed;left:50%;top:62px;transform:translateX(-50%);z-index:9;display:flex;align-items:center;gap:10px;max-width:min(760px,94vw);padding:7px 8px 7px 12px;border-radius:10px;border:1px solid rgba(255,216,74,.55);background:rgba(20,18,12,.9);color:#f4efe6;font:400 12.5px/1.35 var(--f-ui,system-ui);box-shadow:0 8px 28px rgba(0,0,0,.35)}#demoBar b{flex:none;padding:3px 7px;border-radius:5px;background:#ffd84a;color:#0a0d12;font:600 10.5px/1 var(--f-mono,monospace);letter-spacing:.08em}#demoBar span{min-width:0}#demoBar button{flex:none;padding:7px 12px;border:0;border-radius:7px;background:#ffd84a;color:#0a0d12;font:600 12px/1 var(--f-display,system-ui);letter-spacing:.06em;text-transform:uppercase;cursor:pointer}#intro:not(.off)~#demoBar{display:none}@media (max-width:640px){#demoBar{top:auto;bottom:calc(var(--bar-h,150px) + 12px);font-size:12px}}';
      document.head.appendChild(st);
    }
    b = document.createElement('div'); b.id = 'demoBar'; b.setAttribute('role', 'status');
    const tag = document.createElement('b'), tx = document.createElement('span'), bt = document.createElement('button');
    tag.textContent = T('预览', 'PREVIEW');
    tx.textContent = T('现在只有本地“当场”指令能用。接入 DeepSeek / Gemini / OpenAI 等任意 API Key 即可解锁自由创造一切物体、NPC 自由对话与场景生成。', 'Preview mode runs instant local commands. Add a DeepSeek, Gemini, OpenAI, or compatible API key to build anything and chat with townspeople.');
    bt.type = 'button'; bt.textContent = T('配置 API', 'Add API');
    bt.onclick = (e) => { e.stopPropagation(); askKey(); };
    b.append(tag, tx, bt);
    document.body.appendChild(b);
  }

  function enterDemo() {
    demo = true; demoBar(true); keyChip();
    try { if (window.YX && YX.hooks && YX.hooks.aiLater) YX.hooks.aiLater(); } catch (e) {}
  }

  function askKey(err, need) {
    let g = document.getElementById('keyGate');
    if (g) { if (!need) { const e = g.querySelector('.kerr'); if (e) e.textContent = err || ''; return; } g.remove(); }
    if (!document.getElementById('keyGateStyle')) {
      const st = document.createElement('style');
      st.id = 'keyGateStyle';
      st.textContent = '#keyGate{position:fixed;inset:0;z-index:70;display:grid;place-items:center;background:rgba(6,8,12,.58);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);overflow:auto;padding:20px 0}'
        + '#keyGate .kc{color-scheme:light;width:min(470px,92vw);padding:24px 26px 18px;border-radius:16px;background:#f6f7f9;color:#0a0d12;font:400 14px/1.5 var(--f-ui,system-ui);box-shadow:0 18px 60px rgba(0,0,0,.38)}'
        + '#keyGate h2{margin:0 0 4px;font:600 21px/1.25 var(--f-display,system-ui)}#keyGate .sub{margin:0 0 14px;color:#4a505a;font-size:13.5px}'
        + '#keyGate .field{margin:0 0 10px}#keyGate .field label{display:block;font-size:12px;font-weight:600;color:#4a505a;margin:0 0 4px}'
        + '#keyGate select,#keyGate input[type=text],#keyGate input[type=password]{width:100%;box-sizing:border-box;padding:10px 12px;border:1.5px solid #cfd3d9;border-radius:10px;background:#fff;color:#0a0d12;font:500 13.5px/1.2 var(--f-mono,monospace);outline:none}'
        + '#keyGate select{font-family:var(--f-ui,system-ui);cursor:pointer}'
        + '#keyGate select:focus,#keyGate input:focus{border-color:#0a0d12}'
        + '#keyGate .row{display:flex;gap:8px;margin:0 0 6px}#keyGate .row input{flex:1;min-width:0}'
        + '#keyGate .grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 0 10px}'
        + '#keyGate button{align-self:stretch;height:auto;min-height:42px;padding:0 20px;border:0;border-radius:10px;background:var(--voice,#ffd84a);color:#0a0d12;font:600 13px/1 var(--f-display,system-ui);letter-spacing:.08em;text-transform:uppercase;cursor:pointer}#keyGate button:disabled{opacity:.5;cursor:default}'
        + '#keyGate .meta{display:flex;justify-content:space-between;align-items:center;gap:12px;font-size:12.5px;color:#4a505a}#keyGate .meta label{display:flex;align-items:center;gap:6px;user-select:none;cursor:pointer}#keyGate .meta input{accent-color:#0a0d12;margin:0;width:auto}#keyGate a{color:#0b57d0;text-decoration:none;white-space:nowrap}#keyGate a:hover{text-decoration:underline}'
        + '#keyGate .try{margin:0 0 12px;padding:10px 12px;border-radius:10px;border:1.5px dashed #c9cdd4}#keyGate .try button{width:100%;min-height:38px;padding:0 14px;background:#fff;border:1.5px solid #0a0d12;letter-spacing:.05em}#keyGate .try p{margin:7px 0 0;font-size:12px;line-height:1.45;color:#4a505a}#keyGate .try p b{color:#0a0d12;font-weight:600}#keyGate .said{margin:-4px 0 12px;padding:9px 12px;border-radius:10px;background:#fff6cf;color:#0a0d12;font:500 13.5px/1.4 var(--f-ui,system-ui);overflow-wrap:anywhere}'
        + '#keyGate .kerr{min-height:1.1em;color:#b3261e;font-size:12.5px;margin:6px 0 8px}'
        + '#keyGate .uses{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:0 0 12px}#keyGate .use{padding:9px;border-radius:10px;background:#eceef1}#keyGate .use b{display:block;font:600 12px/1.2 var(--f-display,system-ui)}#keyGate .use span{display:block;margin-top:3px;font-size:11px;line-height:1.3;color:#5b6270}'
        + '#keyGate details{border-top:1px solid #e1e4e8;padding-top:9px;font-size:12px;line-height:1.5;color:#5b6270}#keyGate summary{cursor:pointer;color:#4a505a;font-weight:500;list-style:none}#keyGate summary::-webkit-details-marker{display:none}#keyGate summary:after{content:" ›"}#keyGate details[open] summary:after{content:" ⌄"}#keyGate details p{margin:6px 0 0}';
      document.head.appendChild(st);
    }

    g = document.createElement('div');
    g.id = 'keyGate';
    g.setAttribute('role', 'dialog');
    g.setAttribute('aria-modal', 'true');
    g.innerHTML =
      '<div class="kc">'
      + '<h2></h2><p class="sub"></p><p class="said" hidden></p>'
      + '<form>'
      + '<div class="field"><label class="lp"></label><select class="prov"></select></div>'
      + '<div class="grid2 oaiFields">'
      + '  <div class="field"><label class="lm"></label><input type="text" class="mdl" autocomplete="off" spellcheck="false"></div>'
      + '  <div class="field"><label class="lb"></label><input type="text" class="base" autocomplete="off" spellcheck="false"></div>'
      + '</div>'
      + '<div class="row"><input type="password" class="keyIn" autocomplete="off" spellcheck="false"><button type="submit" class="goBtn"></button></div>'
      + '<div class="meta"><label><input type="checkbox" class="rem" checked><span class="rl"></span></label><a class="keyLink" target="_blank" rel="noopener" href="#"></a></div>'
      + '</form>'
      + '<div class="kerr"></div>'
      + '<div class="uses"><div class="use"><b class="b1"></b><span class="m1"></span></div><div class="use"><b class="b2"></b><span class="m2"></span></div><div class="use"><b class="b3"></b><span class="m3"></span></div></div>'
      + '<div class="try"><button type="button" class="look"></button><p class="lk"></p></div>'
      + '<details><summary></summary><p class="d1"></p></details>'
      + '</div>';

    const $q = (s) => g.querySelector(s);
    const provSel = $q('.prov'), oaiBox = $q('.oaiFields'), mdlIn = $q('.mdl'), baseIn = $q('.base'), keyIn = $q('.keyIn'), btn = $q('.goBtn'), rem = $q('.rem'), keyLink = $q('.keyLink');

    for (const p of Object.values(PROVIDERS)) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.label;
      provSel.appendChild(opt);
    }

    const startProv = (need && need.what === 'real') ? 'gemini' : (cfg.provider || 'deepseek');
    provSel.value = PROVIDERS[startProv] ? startProv : 'deepseek';

    function syncProviderUI(resetDefaults) {
      const meta = providerMeta(provSel.value);
      const isGem = meta.kind === 'gemini';
      oaiBox.style.display = isGem ? 'none' : 'grid';
      if (resetDefaults) {
        mdlIn.value = meta.model;
        baseIn.value = meta.baseUrl;
      } else {
        mdlIn.value = (cfg.provider === meta.id && cfg.model) ? cfg.model : meta.model;
        baseIn.value = (cfg.provider === meta.id && cfg.baseUrl) ? cfg.baseUrl : meta.baseUrl;
      }
      mdlIn.placeholder = meta.modelHint;
      baseIn.placeholder = meta.baseUrl;
      keyIn.placeholder = T('粘贴 API Key (', 'Paste API key (') + meta.keyPlaceholder + ')';
      keyLink.href = meta.keyUrl;
      keyLink.textContent = T('获取 ' + meta.label + ' Key ↗', 'Get ' + meta.label + ' key ↗');
      $q('.m1').textContent = isGem ? 'Gemini 4 Hydrogen' : (mdlIn.value || meta.model);
      $q('.m2').textContent = isGem ? 'Gemini Transcribe Live' : (SpeechRec ? T('浏览器语音 (免费)', 'Web Speech API (free)') : T('打字 / 3D 菜单', 'Type / 3D Menu'));
      $q('.m3').textContent = isGem ? T('Gemini Omni · 点了才用', 'Gemini Omni · on request') : T('导出 3D 录像', 'Export 3D clip');
    }

    provSel.onchange = () => {
      syncProviderUI(true);
      keyIn.value = (cfg.key && provSel.value === cfg.provider) ? cfg.key : '';
      $q('.kerr').textContent = '';
    };
    mdlIn.oninput = () => { if (providerMeta(provSel.value).kind !== 'gemini') $q('.m1').textContent = mdlIn.value.trim() || providerMeta(provSel.value).model; };

    $q('h2').textContent = need ? T(NEED[need.what][0], NEED[need.what][1]) : T('接入你的 AI API Key', 'Connect your AI API key');
    $q('.sub').textContent = need
      ? (need.text && pending ? T('配置好 API Key，这句话马上就执行：', 'Add a key and this runs right away:') : T('支持 DeepSeek、Gemini、OpenAI、OpenRouter、硅基流动、阿里云百炼及任意 OpenAI 兼容接口。', 'Supports DeepSeek, Gemini, OpenAI, OpenRouter, SiliconFlow, Qwen, or any OpenAI-compatible API.'))
      : T('支持 DeepSeek / Gemini / OpenAI 等任意模型现场搭建 3D 世界，Key 仅保存在你的浏览器中。', 'Build anything with DeepSeek, Gemini, OpenAI, or any compatible model. Keys stay in your browser.');
    if (need && need.text && pending) { $q('.said').hidden = false; $q('.said').textContent = '“' + pending + '”'; }

    $q('.lp').textContent = T('模型服务商 / Provider', 'AI Provider');
    $q('.lm').textContent = T('模型名 / Model', 'Model');
    $q('.lb').textContent = T('接口地址 / Base URL', 'Base URL');
    btn.textContent = T('连接并开始', 'Connect');
    $q('.rl').textContent = T('在这台设备记住（Quest 推荐勾选）', 'Remember on this device (recommended for Quest)');
    $q('.b1').textContent = T('世界与居民', 'World & people');
    $q('.b2').textContent = T('语音输入', 'Voice');
    $q('.b3').textContent = T('转成实拍', 'Make it real');
    const hasExisting = !!cfg.key;
    $q('.look').textContent = hasExisting
      ? T('取消，保留当前配置', 'Cancel, keep current API')
      : (need || demo ? T('先不填，继续逛', 'Not now, keep looking around') : T('暂不填 key，先免费逛逛（支持本地指令与 VR）', 'No key yet? Look around first (local commands + VR)'));
    $q('.lk').innerHTML = hasExisting
      ? T('当前正在使用 <b>' + providerMeta(cfg.provider).label + '</b>（<code>' + cfg.model + '</code>）。可随时切换到 DeepSeek、Gemini、OpenAI 等任意模型。', 'Currently using <b>' + providerMeta(cfg.provider).label + '</b> (<code>' + cfg.model + '</code>). Switch anytime.')
      : T('不填 key 也能直接进小镇和 VR，使用本地“当场”指令（变高、变色、种树、下雨下雪、失重、抓取移动）。<b>填入 DeepSeek / Gemini 等 Key 后</b>可自由创造任何新物体、整片场景和 NPC 对话。', 'Walk the town & enter Meta Quest VR with instant local spells right away. <b>Add a DeepSeek, Gemini, or OpenAI key</b> to invent anything and chat with NPCs.');
    $q('.look').onclick = () => {
      g.remove(); pending = '';
      if (!cfg.key) enterDemo();
    };
    $q('summary').textContent = T('隐私与 Quest 快捷填入方式', 'Privacy & Meta Quest quick-key tip');
    $q('.d1').textContent = T('你的 API Key 只留在本机浏览器里，直接发往你选择的模型官网（如 api.deepseek.com / generativelanguage.googleapis.com），不经过任何中转服务器。在 Meta Quest 浏览器里如果不想手打长 Key，可以直接打开网址并在末尾加上 #provider=deepseek&key=你的KEY（打开后会自动保存并清空地址栏）。', 'Your API key stays strictly in your browser and goes directly to the provider endpoint you choose. On Meta Quest Browser, you can open this page once with #provider=deepseek&key=YOUR_KEY in the URL hash — it saves locally and clears the hash automatically.');
    $q('.kerr').textContent = err || '';
    if (cfg.key) keyIn.value = cfg.key;

    syncProviderUI(false);

    $q('form').onsubmit = async (e) => {
      e.preventDefault();
      const k = keyIn.value.trim();
      if (!k) return;
      const meta = providerMeta(provSel.value);
      const next = {
        provider: meta.id,
        key: k,
        baseUrl: meta.kind === 'gemini' ? GEMINI_API : (normBase(baseIn.value) || meta.baseUrl),
        model: meta.kind === 'gemini' ? 'gemini-4-hydrogen' : (mdlIn.value.trim() || meta.model),
      };
      btn.disabled = true;
      $q('.kerr').textContent = T('正在测试 ' + meta.label + ' 连接…', 'Testing ' + meta.label + ' connection…');
      let bad = '';
      try { bad = await checkConfig(next); }
      catch (x) { bad = T('连不上接口（检查网络或 Base URL）：', 'Could not reach API: ') + ((x && x.message) || x); }
      btn.disabled = false;
      if (bad) { $q('.kerr').textContent = bad; return; }

      applyCfg(next, rem.checked);
      try { sessionStorage.setItem(MANUAL_KEY, '1'); } catch (e) {}
      g.remove();
      keyOk(cfg);
      const run = pending, was = demo;
      pending = ''; demo = false; demoBar(false); keyChip();

      if (window.YX && YX.mind && !YX.mind.sample) YX.mind.setSample(sample);
      if (window.YX && YX.ui && YX.ui.setDict && !hybridVoice && canGeminiVoice && cfg.provider === 'gemini') {
        YX.ui.setDict(makeGeminiDict());
      }
      if (was || (window.YX && YX.ui && YX.ui.started && YX.ui.started())) {
        setTimeout(() => {
          try {
            if (YX.ui && YX.ui.toast) YX.ui.toast(T('已接入 ' + meta.label + '（' + cfg.model + '）：现在什么都可以说！', 'Connected to ' + meta.label + ' (' + cfg.model + '): now anything works!'), 4500);
            if (run && YX.mind) YX.mind.commit(run);
          } catch (x) {}
        }, 400);
      }
    };

    g.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape' && (cfg.key || demo)) { g.remove(); pending = ''; }
    });
    g.addEventListener('keyup', (e) => e.stopPropagation());
    g.addEventListener('click', (e) => {
      e.stopPropagation();
      if (e.target === g && (cfg.key || demo)) { g.remove(); pending = ''; }
    });
    document.body.appendChild(g);
    setTimeout(() => keyIn.focus(), 50);
  }

  window.addEventListener('keydown', (e) => {
    if (document.getElementById('keyGate') && !e.target.closest('#keyGate')) {
      e.stopImmediatePropagation(); e.preventDefault();
    }
  }, true);

  function keyChip() {
    const labelTxt = cfg.key
      ? (providerMeta(cfg.provider).label + ' · ' + cfg.model + T(' · 切换', ' · change'))
      : T('接入 AI API (DeepSeek / Gemini / OpenAI)', 'Add AI API (DeepSeek / Gemini / OpenAI)');

    // 1. Chip on title card (#intro)
    const intro = document.getElementById('intro');
    if (intro) {
      let b = document.getElementById('keyChip');
      if (!b) {
        b = document.createElement('button'); b.id = 'keyChip'; b.type = 'button';
        b.style.cssText = 'position:absolute;left:16px;bottom:12px;z-index:3;padding:7px 12px;border:1px solid rgba(255,255,255,.28);border-radius:8px;background:rgba(10,12,18,.52);color:#f4efe6;font:500 12px/1 var(--f-ui,system-ui);cursor:pointer';
        b.onclick = (e) => { e.stopPropagation(); askKey(); };
        intro.appendChild(b);
      }
      b.textContent = labelTxt;
    }

    // 2. Compact API switcher button in top tools bar so users can switch DeepSeek/Gemini/OpenAI anytime inside the world!
    const topTools = document.querySelector('#top .tools') || document.querySelector('#top');
    if (topTools) {
      let tb = document.getElementById('swApiBtn');
      if (!tb) {
        tb = document.createElement('button'); tb.id = 'swApiBtn'; tb.type = 'button';
        tb.className = 'tbtn';
        tb.style.cssText = 'background:rgba(255,216,77,.12);color:#ffd84d';
        tb.onclick = (e) => { e.stopPropagation(); askKey(); };
        topTools.appendChild(tb);
      }
      tb.textContent = cfg.key ? (providerMeta(cfg.provider).short || providerMeta(cfg.provider).label) : T('AI Key', 'AI Key');
      tb.title = labelTxt;
    }
  }

  // Local computer (.env via node site/serve.js): supports DEEPSEEK_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY, etc.
  async function localKey() {
    try {
      const r = await fetch('/__key', { cache: 'no-store' });
      if (!r.ok) return false;
      const j = await r.json();
      if (!j || !j.key) return false;
      const p = (j.provider && PROVIDERS[j.provider]) ? j.provider : (/^AIza/i.test(j.key) ? 'gemini' : 'deepseek');
      const meta = providerMeta(p);
      applyCfg({ provider: p, key: String(j.key), baseUrl: j.baseUrl || meta.baseUrl, model: j.model || meta.model });
      keyOk(cfg);
      return true;
    } catch (e) { return false; }
  }

  function countVisits() {
    if (!COUNTED) return;
    window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
    const s = document.createElement('script'); s.defer = true; s.src = '/_vercel/insights/script.js'; document.head.appendChild(s);
  }

  function buildWatch() {
    const mine = window.SW_BUILD; if (!mine) return;
    const tag = document.createElement('div'); tag.id = 'swBuild'; tag.textContent = 'build ' + mine;
    tag.style.cssText = 'position:fixed;right:8px;bottom:4px;z-index:3;font:500 9.5px/1 ui-monospace,Menlo,monospace;letter-spacing:.04em;color:#fff;opacity:.34;pointer-events:none;text-shadow:0 1px 2px rgba(0,0,0,.6)';
    document.body.appendChild(tag);
    let told = false;
    const ask = async () => {
      if (told || document.hidden) return;
      try {
        const r = await fetch('version.json?' + Date.now(), { cache: 'no-store' });
        if (!r.ok) return;
        const j = await r.json();
        if (!j || !j.build || j.build === mine) return;
        told = true;
        const b = document.createElement('button'); b.type = 'button'; b.id = 'swNew';
        b.textContent = T('有新版本了 · 点这里刷新（世界会保留）', 'A newer version is ready · click to reload (your world is kept)');
        b.style.cssText = 'position:fixed;left:50%;top:64px;transform:translateX(-50%);z-index:40;padding:9px 16px;border-radius:999px;border:1px solid rgba(255,211,77,.6);background:rgba(24,22,16,.92);color:#ffd34d;font:600 13px/1 system-ui,sans-serif;cursor:pointer;box-shadow:0 8px 28px rgba(0,0,0,.4)';
        b.onclick = () => { try { if (window.YX && YX.onChange) YX.onChange(); } catch (e) {} location.reload(); };
        document.body.appendChild(b);
      } catch (e) {}
    };
    setInterval(ask, 40000); document.addEventListener('visibilitychange', ask); setTimeout(ask, 8000);
  }

  const boot = () => {
    if (!cfg.key) {
      if (local) {
        localKey().then((ok) => {
          if (ok) { keyChip(); return; }
          if (storedCfg && storedCfg.key) { applyCfg(storedCfg); keyOk(cfg); keyChip(); return; }
          askKey();
        });
      } else {
        askKey();
      }
    }
    keyChip(); buildWatch(); countVisits();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
