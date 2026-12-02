/* Spoken World VR · Ultra-Low-Latency 3D Spatial Realistic English NPC Voice Engine
   Every townsperson speaks in a persistent, character-matched realistic neural English voice
   played through Web Audio HRTF 3D spatialization pinned to their live 3D head position.

   Engine cascade (lowest latency + highest realism automatically selected):
   1. Local Kokoro-82M Neural Server (POST /__tts on localhost:8099, pre-warmed + LRU cache, ~150-300ms on Apple Silicon)
   2. Cloud Neural TTS (if configured in Settings or active provider is OpenAI / Gemini):
      - ElevenLabs Flash v2.5 (eleven_flash_v2_5, ~100-250ms TTFB)
      - OpenAI gpt-4o-mini-tts (with per-character personality instructions) / tts-1
      - Google Gemini 2.5 Flash TTS (gemini-2.5-flash-preview-tts, 24kHz PCM)
      - Custom OpenAI-compatible /audio/speech endpoint
   3. Zero-key In-Browser Kokoro-82M Neural Web Worker (WebGPU / WASM via esm.sh/kokoro-js,
      cached in browser storage for standalone GitHub Pages HTTPS & Meta Quest)
   4. Curated natural English browser voice fallback (never robotic novelty voices) while
      neural worker warms up or when offline.

   Supports sentence-by-sentence pipelined streaming: starts synthesizing Sentence 1 the
   instant the LLM finishes the first sentence (while Sentence 2 + JSON action are still streaming!),
   then plays clips gaplessly in 3D space. */
'use strict';
(function () {
  const YX = window.YX;
  if (!YX) return;

  const CFG_KEY = 'sw.npcvoice.cfg.v1';
  const AUDIO_CACHE_MAX = 64;
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

  /* ---------- Per-NPC realistic voice rosters (US & British accents, gender + age matched) ---------- */
  const FEMALE_NAMES = new Set(['maya', 'rosa', 'nora', 'ivy', 'lena', 'mina', 'ada', 'greta', 'clara', 'june', 'lulu', 'zoe', 'nell', 'bea', '小满', '春燕', '晓雯', '一诺', '美玲', '思雨', '秀兰', '婉清', '晴晴', '念念', '乐乐', '朵朵', '糖糖', '果果', '笑笑']);
  const MALE_NAMES = new Set(['tom', 'eli', 'sam', 'hugo', 'otis', 'jack', 'leo', 'ben', 'finn', 'walt', 'pip', 'milo', 'teddy', 'max', '阿杰', '大刘', '老周', '建国', '阿福', '志强', '小北', '阿明', '国栋', '老陈', '豆豆', '小宝', '阳阳']);

  const SUPERTONIC_VOICES = {
    f: ['F1', 'F2', 'F3', 'F4', 'F5'],
    m: ['M1', 'M2', 'M3', 'M4', 'M5'],
    child_f: ['F2', 'F4', 'F5'],
    child_m: ['M4', 'M2', 'F2'],
  };

  const KOKORO_VOICES = {
    f: ['af_heart', 'af_bella', 'af_sarah', 'af_nova', 'af_nicole', 'af_aoede', 'bf_emma', 'bf_isabella', 'bf_alice', 'af_jessica'],
    m: ['am_michael', 'am_adam', 'am_fenrir', 'am_liam', 'am_eric', 'am_echo', 'bm_george', 'bm_lewis', 'bm_daniel', 'bm_fable'],
    child_f: ['af_sky', 'af_bella', 'bf_lily', 'af_heart'],
    child_m: ['am_puck', 'af_sky', 'am_liam', 'bm_fable'],
  };

  const OPENAI_VOICES = {
    f: ['coral', 'nova', 'shimmer', 'sage', 'alloy'],
    m: ['ash', 'echo', 'onyx', 'verse', 'fable', 'ballad'],
    child_f: ['nova', 'coral', 'shimmer'],
    child_m: ['alloy', 'fable', 'verse'],
  };

  const GEMINI_VOICES = {
    f: ['Aoede', 'Kore', 'Leda', 'Zephyr', 'Callirrhoe', 'Autonoe'],
    m: ['Puck', 'Fenrir', 'Charon', 'Orus', 'Enceladus', 'Iapetus'],
    child_f: ['Zephyr', 'Leda', 'Aoede'],
    child_m: ['Puck', 'Zephyr', 'Orus'],
  };

  const ELEVEN_VOICES = {
    f: ['21m00Tcm4TlvDq8ikWAM', 'EXAVITQu4vr4xnSDxMaL', 'AZnzlk1XvdvUeBnXmlld', 'MF3mGyEYCl7XYWbV9V6O', 'XB0fDUnXU5powFXDhCwa'],
    m: ['ErXwobaYiN019PkySvjV', 'TxGEqnHWrfWFTfGW9XjX', 'VR6AewLTigWG4xSOukaG', 'pNInz6obpgDQGcFmaJgB', 'yoZ06aMxZJJ28mfd3POQ'],
    child_f: ['MF3mGyEYCl7XYWbV9V6O', 'EXAVITQu4vr4xnSDxMaL'],
    child_m: ['TxGEqnHWrfWFTfGW9XjX', 'yoZ06aMxZJJ28mfd3POQ'],
  };

  // Curated natural system voices (excludes cheesy macOS novelty voices like Boing/Bells/Organ/Wobble/Albert)
  const GOOD_SYS_RE = /natural|neural|online|google\s+(us|uk)|samantha|daniel|karen|moira|tessa|ava|allison|susan|serena|oliver|aaron|nicky|zoe|alex|aria|guy|jenny|ryan|sonia|libby|natasha|michelle/i;
  const BAD_SYS_RE = /albert|bad news|bahh|bells|boing|bubbles|cellos|wobble|good news|jester|organ|superstar|trinoids|whisper|zarvox|ralph|fred|junior|kathy|grandma|grandpa|eddy|flo|reed|rocko|sandy|shelley/i;

  /* ---------- Config (supports URL hash #tts=elevenlabs&ttsKey=... and localStorage) ---------- */
  const cfg = {
    engine: 'auto', // 'auto' | 'local' | 'browser-kokoro' | 'elevenlabs' | 'openai' | 'gemini' | 'custom' | 'browser'
    key: '',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini-tts',
    englishNpc: true, // Always have NPCs speak natural conversational English
  };

  (function loadCfg() {
    try {
      const saved = JSON.parse(localStorage.getItem(CFG_KEY) || '{}');
      if (saved && typeof saved === 'object') Object.assign(cfg, saved);
    } catch (e) {}
    try {
      const h = (location.hash || '').replace(/^#/, '');
      if (h && /(?:^|&)tts(?:Key)?=/.test(h)) {
        const ps = new URLSearchParams(h);
        const eng = (ps.get('tts') || '').trim().toLowerCase();
        const k = (ps.get('ttsKey') || '').trim();
        const base = (ps.get('ttsBase') || '').trim();
        const mdl = (ps.get('ttsModel') || '').trim();
        if (eng) cfg.engine = eng;
        if (k) cfg.key = k;
        if (base) cfg.baseUrl = base;
        if (mdl) cfg.model = mdl;
        localStorage.setItem(CFG_KEY, JSON.stringify(cfg));
      }
    } catch (e) {}
  })();

  function saveCfg() {
    try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch (e) {}
  }

  /* ---------- Character voice profiler ---------- */
  function genderOf(o, who) {
    const nm = String((who && (who.en || who.n)) || (o && o.name) || '').trim().toLowerCase();
    const kid = !!(o && o.params && o.params.age === 'child');
    let g = (who && who.g) || (FEMALE_NAMES.has(nm) ? 'f' : MALE_NAMES.has(nm) ? 'm' : ((((o && (o.seed || o.id)) || 0) & 1) ? 'm' : 'f'));
    return kid ? ('child_' + g) : g;
  }

  function voiceProfile(o) {
    const who = (o && o.params && o.params._who) || (YX.whoIs && o ? YX.whoIs(o) : null) || {};
    const slot = genderOf(o, who);
    const seed = (((o && (o.seed || o.id)) || 1) ^ 0x4f3d) >>> 0;
    const pick = (arr) => arr[seed % arr.length];
    const isKid = slot.startsWith('child_');
    return {
      slot,
      isKid,
      supertonic: pick(SUPERTONIC_VOICES[slot]),
      kokoro: pick(KOKORO_VOICES[slot]),
      openai: pick(OPENAI_VOICES[slot]),
      gemini: pick(GEMINI_VOICES[slot]),
      eleven: pick(ELEVEN_VOICES[slot]),
      speed: isKid ? 1.09 : (0.98 + ((seed % 7) * 0.02)), // subtle natural per-character cadence variation
      rate: isKid ? 1.08 : 1.0,
      who,
    };
  }

  /* ---------- Clean spoken text & build WAV helper ---------- */
  function cleanSpeech(text) {
    return String(text || '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
      .replace(/[*_`~#<>]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function pcm16ToWav(pcmBytes, sampleRate) {
    const sr = sampleRate || 24000;
    const len = pcmBytes.byteLength;
    const buf = new ArrayBuffer(44 + len);
    const v = new DataView(buf);
    const str = (off, s) => { for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); };
    str(0, 'RIFF');
    v.setUint32(4, 36 + len, true);
    str(8, 'WAVE');
    str(12, 'fmt ');
    v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); // PCM
    v.setUint16(22, 1, true); // mono
    v.setUint32(24, sr, true);
    v.setUint32(28, sr * 2, true);
    v.setUint16(32, 2, true);
    v.setUint16(34, 16, true);
    str(36, 'data');
    v.setUint32(40, len, true);
    new Uint8Array(buf, 44).set(new Uint8Array(pcmBytes.buffer || pcmBytes, pcmBytes.byteOffset || 0, len));
    return buf;
  }

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /* ---------- LRU AudioBuffer cache (0ms repeat playback!) ---------- */
  const clipCache = new Map();
  function cacheGet(k) {
    if (!clipCache.has(k)) return null;
    const v = clipCache.get(k);
    clipCache.delete(k);
    clipCache.set(k, v);
    return v;
  }
  function cacheSet(k, v) {
    if (clipCache.has(k)) clipCache.delete(k);
    clipCache.set(k, v);
    while (clipCache.size > AUDIO_CACHE_MAX) {
      clipCache.delete(clipCache.keys().next().value);
    }
  }

  /* ---------- Backend 1: Local M4 Kokoro-82M server (POST /__tts) ---------- */
  const localTts = { checked: false, available: false, ready: false, engine: '' };
  async function probeLocalTts() {
    if (!local) { localTts.checked = true; return false; }
    try {
      const r = await fetch('/__tts/status', { cache: 'no-store' });
      if (!r.ok) { localTts.checked = true; localTts.available = false; return false; }
      const j = await r.json();
      localTts.checked = true;
      localTts.available = !!(j && j.available);
      localTts.ready = !!(j && j.ready);
      localTts.engine = (j && j.engine) || 'kokoro-local';
      return localTts.available;
    } catch (e) {
      localTts.checked = true;
      localTts.available = false;
      return false;
    }
  }
  if (local) probeLocalTts();

  async function synthLocalKokoro(text, prof, signal) {
    const r = await fetch('/__tts', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, voice: prof.supertonic, kokoroVoice: prof.kokoro, speed: +prof.speed.toFixed(2) }),
      signal,
    });
    if (!r.ok) throw new Error('local tts HTTP ' + r.status);
    localTts.ready = true;
    return await r.arrayBuffer();
  }

  /* ---------- Backend 2: Cloud Ultra-Realistic Low-Latency TTS ---------- */
  function hostCfg() {
    return (window.SW_HOST && SW_HOST.getConfig && SW_HOST.getConfig()) || {};
  }

  async function synthOpenAI(text, prof, key, baseUrl, model, signal) {
    const base = String(baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
    const url = /\/audio\/speech$/i.test(base) ? base : base + '/audio/speech';
    const who = prof.who || {};
    const body = {
      model: model || 'gpt-4o-mini-tts',
      input: text,
      voice: prof.openai,
      response_format: 'mp3',
      speed: Math.max(0.8, Math.min(1.25, prof.speed)),
    };
    if (/gpt-4o-mini-tts/i.test(body.model)) {
      body.instructions = 'Speak in natural, vivid, conversational English as ' + (who.n || 'a townsperson')
        + (who.r ? (', ' + who.r) : '')
        + (who.q ? (', who ' + who.q) : '')
        + '. Sound warm, authentic, and spontaneous, never robotic.';
    }
    let r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify(body),
      signal,
    });
    if (r.status === 400 && body.instructions) {
      delete body.instructions;
      body.model = 'tts-1';
      r = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + key },
        body: JSON.stringify(body),
        signal,
      });
    }
    if (!r.ok) throw new Error('OpenAI TTS HTTP ' + r.status);
    return await r.arrayBuffer();
  }

  async function synthElevenLabs(text, prof, key, signal) {
    const url = 'https://api.elevenlabs.io/v1/text-to-speech/' + encodeURIComponent(prof.eleven)
      + '/stream?output_format=mp3_44100_128&optimize_streaming_latency=3';
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'xi-api-key': key },
      body: JSON.stringify({
        text,
        model_id: cfg.model && /eleven/i.test(cfg.model) ? cfg.model : 'eleven_flash_v2_5',
        voice_settings: { stability: 0.48, similarity_boost: 0.78, style: 0.25, use_speaker_boost: true },
      }),
      signal,
    });
    if (!r.ok) throw new Error('ElevenLabs TTS HTTP ' + r.status);
    return await r.arrayBuffer();
  }

  async function synthGeminiTTS(text, prof, key, signal) {
    const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent';
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ parts: [{ text: 'Say naturally in conversational English: ' + text }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: prof.gemini } } },
        },
      }),
      signal,
    });
    if (!r.ok) throw new Error('Gemini TTS HTTP ' + r.status);
    const j = await r.json();
    const parts = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
    const inline = parts.find((p) => p.inlineData && p.inlineData.data);
    if (!inline) throw new Error('Gemini TTS returned no audio');
    const mime = String(inline.inlineData.mimeType || '');
    const bytes = b64ToBytes(inline.inlineData.data);
    if (/wav|mp3|ogg|mpeg/i.test(mime)) return bytes.buffer;
    const rateM = /rate=(\d+)/i.exec(mime);
    return pcm16ToWav(bytes, rateM ? +rateM[1] : 24000);
  }

  /* ---------- Backend 3: Zero-key In-Browser Kokoro-82M Web Worker (HTTPS / Quest fallback) ---------- */
  const bw = { worker: null, state: 'idle', pending: new Map(), seq: 0, progress: 0 };
  const WORKER_SRC = `
    let tts = null, loading = null;
    async function ensure() {
      if (tts) return tts;
      if (!loading) {
        loading = (async () => {
          self.postMessage({ type: 'status', state: 'loading' });
          const mod = await import('https://esm.sh/kokoro-js@1.2.1');
          const hasGpu = typeof navigator !== 'undefined' && !!navigator.gpu;
          const dev = hasGpu ? 'webgpu' : 'wasm';
          try {
            tts = await mod.KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
              dtype: 'q8',
              device: dev,
              progress_callback: (p) => {
                if (p && typeof p.progress === 'number') self.postMessage({ type: 'progress', progress: Math.round(p.progress) });
              },
            });
          } catch (e) {
            if (dev !== 'wasm') {
              tts = await mod.KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'wasm' });
            } else throw e;
          }
          self.postMessage({ type: 'status', state: 'ready', device: dev });
          return tts;
        })();
      }
      return loading;
    }
    self.onmessage = async (ev) => {
      const m = ev.data || {};
      if (m.type === 'warmup') {
        try { await ensure(); } catch (e) { self.postMessage({ type: 'status', state: 'error', error: String(e) }); }
        return;
      }
      if (m.type === 'synth') {
        try {
          const eng = await ensure();
          const out = await eng.generate(m.text, { voice: m.voice || 'af_heart', speed: m.speed || 1.0 });
          const wav = out.toWav();
          self.postMessage({ type: 'audio', id: m.id, wav }, [wav]);
        } catch (e) {
          self.postMessage({ type: 'err', id: m.id, error: String(e) });
        }
      }
    };
  `;

  function ensureBrowserKokoro(startLoad) {
    if (bw.state === 'error') return false;
    if (!bw.worker && startLoad) {
      try {
        const blob = new Blob([WORKER_SRC], { type: 'application/javascript' });
        const w = new Worker(URL.createObjectURL(blob), { type: 'module' });
        bw.worker = w;
        bw.state = 'loading';
        w.onmessage = (ev) => {
          const m = ev.data || {};
          if (m.type === 'status') {
            bw.state = m.state;
            if (m.state === 'ready' && YX.ui && YX.ui.toast) {
              YX.ui.toast(YX.T('Kokoro-82M 神经英语人声已就绪！', 'Kokoro-82M realistic English voices ready!'), 3200);
            }
          } else if (m.type === 'progress') {
            bw.progress = m.progress || 0;
          } else if (m.type === 'audio' || m.type === 'err') {
            const p = bw.pending.get(m.id);
            if (!p) return;
            bw.pending.delete(m.id);
            if (m.type === 'audio') p.res(m.wav);
            else p.rej(new Error(m.error || 'kokoro worker error'));
          }
        };
        w.onerror = () => { bw.state = 'error'; };
        w.postMessage({ type: 'warmup' });
      } catch (e) {
        bw.state = 'error';
        return false;
      }
    }
    return bw.state === 'ready';
  }

  function synthBrowserKokoro(text, prof, signal) {
    return new Promise((res, rej) => {
      if (!bw.worker || bw.state !== 'ready') return rej(new Error('browser kokoro not ready'));
      const id = ++bw.seq;
      const onAbort = () => { bw.pending.delete(id); rej(new DOMException('aborted', 'AbortError')); };
      if (signal) {
        if (signal.aborted) return onAbort();
        signal.addEventListener('abort', onAbort, { once: true });
      }
      bw.pending.set(id, {
        res: (wav) => { if (signal) signal.removeEventListener('abort', onAbort); res(wav); },
        rej: (err) => { if (signal) signal.removeEventListener('abort', onAbort); rej(err); },
      });
      bw.worker.postMessage({ type: 'synth', id, text, voice: prof.kokoro, speed: prof.speed });
    });
  }

  /* ---------- Backend 4: Curated natural English browser voice fallback ---------- */
  function speakBrowserFallback(text, prof) {
    return new Promise((res) => {
      if (!window.speechSynthesis || !text) return res();
      try {
        const all = speechSynthesis.getVoices().filter((v) => v.lang && /^en[-_]/i.test(v.lang));
        const good = all.filter((v) => GOOD_SYS_RE.test(v.name) && !BAD_SYS_RE.test(v.name));
        const clean = good.length ? good : all.filter((v) => !BAD_SYS_RE.test(v.name));
        const pool = clean.length ? clean : all;
        const u = new SpeechSynthesisUtterance(text);
        if (pool.length) {
          const seed = (((prof.who && prof.who.n ? prof.who.n.charCodeAt(0) : 0) + (prof.slot === 'm' ? 3 : 0))) >>> 0;
          u.voice = pool[seed % pool.length];
        }
        u.lang = 'en-US';
        u.rate = prof.isKid ? 1.08 : 1.01;
        u.pitch = prof.isKid ? 1.32 : (prof.slot === 'm' ? 0.92 : 1.05);
        u.onend = () => res();
        u.onerror = () => res();
        speechSynthesis.cancel();
        speechSynthesis.speak(u);
      } catch (e) { res(); }
    });
  }

  /* ---------- Decide active neural backend & synthesize single clip ---------- */
  function hostTtsCreds() {
    return (window.SW_HOST && SW_HOST.getTtsCreds && SW_HOST.getTtsCreds()) || null;
  }

  function activeBackend() {
    const hc = hostTtsCreds();
    const eng = cfg.engine || 'auto';
    if (eng === 'local' && localTts.available) return { kind: 'local' };
    if (eng === 'elevenlabs' && cfg.key) return { kind: 'elevenlabs', key: cfg.key };
    if (eng === 'openai' && (cfg.key || (hc && hc.provider === 'openai'))) return { kind: 'openai', key: cfg.key || hc.key };
    if (eng === 'gemini' && (cfg.key || (hc && hc.provider === 'gemini'))) return { kind: 'gemini', key: cfg.key || hc.key };
    if (eng === 'custom' && cfg.key) return { kind: 'custom', key: cfg.key };
    if (eng === 'browser-kokoro') return { kind: 'browser-kokoro' };
    if (eng === 'browser') return { kind: 'browser' };

    // Auto priority:
    // 1. Pre-warmed local M4 Supertonic 44.1kHz WebGPU server (fastest & $0!)
    if (localTts.available) return { kind: 'local' };
    // 2. Explicit dedicated cloud TTS key
    if (cfg.key) {
      if (/^sk_/i.test(cfg.key)) return { kind: 'elevenlabs', key: cfg.key };
      if (/^AIza/i.test(cfg.key)) return { kind: 'gemini', key: cfg.key };
      return { kind: 'openai', key: cfg.key };
    }
    // 3. Reuse active OpenAI / Gemini main key seamlessly on HTTPS / Meta Quest
    if (hc && hc.provider === 'openai') return { kind: 'openai', key: hc.key };
    if (hc && hc.provider === 'gemini') return { kind: 'gemini', key: hc.key };
    // 4. Zero-key in-browser Kokoro-82M worker (warm it up automatically on first speech on HTTPS!)
    if (bw.state === 'ready') return { kind: 'browser-kokoro' };
    if (!local && bw.state === 'idle') ensureBrowserKokoro(true);
    return { kind: 'browser' };
  }

  async function fetchClipBuffer(text, prof, signal) {
    const cleaned = cleanSpeech(text);
    if (!cleaned) return null;
    if (!localTts.checked && local) await probeLocalTts();
    const be = activeBackend();
    if (be.kind === 'browser') return null;

    const cKey = be.kind + '|' + prof.kokoro + '|' + prof.openai + '|' + cleaned;
    const hit = cacheGet(cKey);
    if (hit) return hit;

    let raw = null;
    if (be.kind === 'local') raw = await synthLocalKokoro(cleaned, prof, signal);
    else if (be.kind === 'elevenlabs') raw = await synthElevenLabs(cleaned, prof, be.key, signal);
    else if (be.kind === 'openai' || be.kind === 'custom') raw = await synthOpenAI(cleaned, prof, be.key, cfg.baseUrl, cfg.model, signal);
    else if (be.kind === 'gemini') raw = await synthGeminiTTS(cleaned, prof, be.key, signal);
    else if (be.kind === 'browser-kokoro') raw = await synthBrowserKokoro(cleaned, prof, signal);

    if (!raw || (signal && signal.aborted)) return null;
    if (YX.spatialAudio && YX.spatialAudio.decodeAudio) {
      const ab = await YX.spatialAudio.decodeAudio(raw);
      if (ab) { cacheSet(cKey, ab); return ab; }
    }
    return raw;
  }

  /* ---------- Sentence-by-sentence pipelined streaming speech queue ---------- */
  let activeStream = null;
  let speakingEnabledFn = () => true;

  function splitReadySentences(full, alreadySent) {
    const rest = full.slice(alreadySent);
    const ready = [];
    let consumed = 0;
    // Split on sentence boundaries (. ! ? …) followed by whitespace, avoiding tiny abbreviations like "Mr."
    const re = /[^.!?…]+[.!?…]+(?:\s+|$)/g;
    let m;
    while ((m = re.exec(rest)) !== null) {
      const seg = m[0];
      const endsWithSpace = /\s$/.test(seg);
      // Only emit mid-stream once the sentence boundary is confirmed by trailing space and >= 10 chars
      if (!endsWithSpace) break;
      const trimmed = seg.trim();
      if (trimmed.length < 10 || /\b(?:Mr|Mrs|Ms|Dr|St)\.$/.test(trimmed)) continue;
      ready.push(trimmed);
      consumed = m.index + seg.length;
    }
    return { ready, consumed };
  }

  function setNpcTalkingAnim(o, on) {
    if (!o || o.dead || !o.params) return;
    if (on) {
      if (o.params.gesture !== 'wave' && o.params.gesture !== 'cheer') {
        o._prevTalkGesture = o.params.gesture || 'none';
        o.params.gesture = 'talk';
        if (YX.rebuild) try { YX.rebuild(o); } catch (e) {}
      }
    } else if (o.params.gesture === 'talk') {
      o.params.gesture = o._prevTalkGesture || 'none';
      if (YX.rebuild) try { YX.rebuild(o); } catch (e) {}
    }
  }

  function isMicLive() {
    const el = document.getElementById('live');
    return !!(el && el.getAttribute('aria-pressed') === 'true');
  }

  function stopAll() {
    if (activeStream) {
      activeStream.cancelled = true;
      try { activeStream.ctl.abort(); } catch (e) {}
      setNpcTalkingAnim(activeStream.o, false);
      activeStream = null;
    }
    if (YX.spatialAudio && YX.spatialAudio.stopNpcAudio) YX.spatialAudio.stopNpcAudio();
    try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch (e) {}
  }

  function beginStream(o, opt) {
    opt = opt || {};
    stopAll();
    const prof = voiceProfile(o);
    const st = {
      o,
      prof,
      ctl: new AbortController(),
      cancelled: false,
      sentLen: 0,
      queue: [], // Array of { text, promise }
      pumping: false,
      finished: false,
      onDuration: opt.onDuration || null,
    };
    activeStream = st;

    const canSpeak = () => !st.cancelled && speakingEnabledFn() && !isMicLive() && !(YX.spatialAudio && YX.spatialAudio.isMuted && YX.spatialAudio.isMuted());

    const enqueue = (segText) => {
      const cleaned = cleanSpeech(segText);
      if (!cleaned || !canSpeak()) return;
      // Fire synthesis IMMEDIATELY in parallel while previous sentence is playing (or LLM is still streaming!)
      const p = fetchClipBuffer(cleaned, prof, st.ctl.signal).catch(() => null);
      st.queue.push({ text: cleaned, promise: p });
      pump();
    };

    const pump = async () => {
      if (st.pumping) return;
      st.pumping = true;
      let animOn = false;
      try {
        while (st.queue.length && !st.cancelled && activeStream === st) {
          const item = st.queue.shift();
          const audioBuf = await item.promise;
          if (st.cancelled || activeStream !== st || !canSpeak()) break;
          if (!animOn) { animOn = true; setNpcTalkingAnim(o, true); }
          if (audioBuf && YX.spatialAudio && YX.spatialAudio.playNpcAudio) {
            const handle = await YX.spatialAudio.playNpcAudio(o, audioBuf, { rate: prof.rate, volume: 1.25 });
            if (st.onDuration && handle.duration > 0) try { st.onDuration(handle.duration * 1000); } catch (e) {}
            await handle.done;
          } else {
            await speakBrowserFallback(item.text, prof);
          }
        }
      } finally {
        st.pumping = false;
        if (animOn && (!st.queue.length || st.cancelled)) setNpcTalkingAnim(o, false);
        if (st.finished && !st.queue.length && activeStream === st) activeStream = null;
      }
    };

    return {
      update(partialLine) {
        if (st.cancelled || !canSpeak()) return;
        const full = String(partialLine || '');
        if (full.length <= st.sentLen) return;
        const { ready, consumed } = splitReadySentences(full, st.sentLen);
        if (consumed > 0) {
          st.sentLen += consumed;
          for (const seg of ready) enqueue(seg);
        }
      },
      finish(finalLine) {
        st.finished = true;
        if (st.cancelled || !canSpeak()) return;
        const full = String(finalLine || '');
        const tail = full.slice(st.sentLen).trim();
        st.sentLen = full.length;
        if (tail) enqueue(tail);
      },
      cancel() {
        if (activeStream === st) stopAll();
        else { st.cancelled = true; try { st.ctl.abort(); } catch (e) {} }
      },
    };
  }

  function speak(text, o, opt) {
    const st = beginStream(o, opt);
    st.finish(text);
    return st;
  }

  function statusLabel() {
    const be = activeBackend();
    if (be.kind === 'local') {
      const lbl = localTts.engine === 'supertonic-44k' ? 'Supertonic 44kHz (Local M4)' : 'Local Neural TTS (M4)';
      return localTts.ready ? lbl : lbl + ' · Warming up…';
    }
    if (be.kind === 'elevenlabs') return 'ElevenLabs Flash v2.5';
    if (be.kind === 'openai') return 'OpenAI ' + (cfg.model || 'gpt-4o-mini-tts');
    if (be.kind === 'gemini') return 'Gemini 2.5 Flash TTS';
    if (be.kind === 'custom') return 'Custom Neural TTS';
    if (be.kind === 'browser-kokoro') return 'Kokoro-82M (In-Browser)';
    if (bw.state === 'loading') return 'Kokoro-82M Loading (' + bw.progress + '%)';
    return 'Browser Natural English';
  }

  /* ---------- Settings UI extension inside #popSet ---------- */
  function mountSettingsUI() {
    const pop = document.getElementById('popSet');
    if (!pop || document.getElementById('npcVoiceBox')) return;
    const box = document.createElement('div');
    box.id = 'npcVoiceBox';
    box.style.cssText = 'border-top:1px solid var(--line);padding-top:10px;display:flex;flex-direction:column;gap:8px';
    box.innerHTML =
      '<div style="display:flex;justify-content:space-between;align-items:center">'
      + '<b style="font:600 12px/1 var(--f-display);letter-spacing:.08em;text-transform:uppercase" id="nvTitle"></b>'
      + '<span id="nvStat" class="mono" style="font-size:10.5px;color:var(--voice)"></span>'
      + '</div>'
      + '<div class="row">'
      + '<select id="nvEng" style="flex:1;padding:6px 8px;border-radius:7px;border:1px solid var(--line);background:rgba(0,0,0,.35);color:var(--paper);font-size:12px">'
      + '<option value="auto">Auto (Local Supertonic 44kHz / Cloud / WebGPU)</option>'
      + '<option value="local">Local Supertonic 44.1kHz (/__tts)</option>'
      + '<option value="elevenlabs">ElevenLabs Flash v2.5 (API Key)</option>'
      + '<option value="openai">OpenAI gpt-4o-mini-tts (API Key)</option>'
      + '<option value="gemini">Google Gemini 2.5 Flash TTS (API Key)</option>'
      + '<option value="browser-kokoro">In-Browser Kokoro-82M (WebGPU/WASM)</option>'
      + '<option value="browser">Browser System Voice</option>'
      + '</select>'
      + '<button type="button" id="nvTest" class="sbtn"></button>'
      + '</div>'
      + '<input type="password" id="nvKey" autocomplete="off" spellcheck="false" style="display:none;width:100%;padding:6px 8px;border-radius:7px;border:1px solid var(--line);background:rgba(0,0,0,.35);color:var(--paper);font:12px var(--f-mono)">';
    pop.appendChild(box);

    const engSel = box.querySelector('#nvEng');
    const keyIn = box.querySelector('#nvKey');
    const testBtn = box.querySelector('#nvTest');
    const statEl = box.querySelector('#nvStat');
    const titleEl = box.querySelector('#nvTitle');

    const refresh = () => {
      titleEl.textContent = YX.T('NPC 3D 真人英语语音', 'NPC 3D Realistic English Voice');
      testBtn.textContent = YX.T('试听', 'Test');
      engSel.value = cfg.engine || 'auto';
      const needsKey = ['elevenlabs', 'openai', 'gemini', 'custom'].includes(engSel.value);
      keyIn.style.display = needsKey ? 'block' : 'none';
      keyIn.value = cfg.key || '';
      keyIn.placeholder = engSel.value === 'elevenlabs'
        ? 'ElevenLabs xi-api-key (sk_...)'
        : engSel.value === 'gemini' ? 'Gemini API key (AIza...)' : 'OpenAI TTS API key (sk-...)';
      statEl.textContent = statusLabel();
    };

    engSel.onchange = () => {
      cfg.engine = engSel.value;
      if (cfg.engine === 'browser-kokoro') ensureBrowserKokoro(true);
      saveCfg();
      refresh();
    };
    keyIn.onchange = () => { cfg.key = keyIn.value.trim(); saveCfg(); refresh(); };
    testBtn.onclick = () => {
      if (YX.spatialAudio) YX.spatialAudio.unlock();
      speak('Hello there! Lovely morning in town — did you see that cloud drift past the clock tower?', null);
      refresh();
    };
    refresh();
    setInterval(() => { if (pop.classList.contains('on')) statEl.textContent = statusLabel(); }, 1200);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountSettingsUI);
  else mountSettingsUI();

  YX.npcVoice = {
    speak,
    beginStream,
    stop: stopAll,
    voiceProfile,
    probeLocalTts,
    statusLabel,
    getConfig: () => Object.assign({}, cfg),
    isEnglishNpc: () => !!cfg.englishNpc,
    setEnglishNpc: (v) => { cfg.englishNpc = !!v; saveCfg(); },
    setSpeakingEnabledFn: (fn) => { speakingEnabledFn = fn; },
    isSpeakingEnabled: () => speakingEnabledFn(),
    warmupBrowserKokoro: () => ensureBrowserKokoro(true),
  };
})();
