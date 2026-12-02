// Local ultra-low-latency 44.1 kHz realistic neural English TTS backend for Spoken World VR.
// Uses Supertonic-TTS-ONNX (@huggingface/transformers) running on local Apple Silicon / CPU
// with pre-warmed ONNX sessions, local voice embeddings (F1-F5, M1-M5), and an in-memory LRU WAV cache.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = path.join(here, '.tts-cache');
const VOICES_DIR = path.join(CACHE_DIR, 'voices');
const MODEL_ID = 'onnx-community/Supertonic-TTS-ONNX';
const VALID_VOICES = ['F1', 'F2', 'F3', 'F4', 'F5', 'M1', 'M2', 'M3', 'M4', 'M5'];
const WAV_CACHE_MAX = 240;

let ttsPipeline = null;
let loadPromise = null;
let ready = false;
let available = false;
let activeDevice = '';
let lastError = '';
const voiceVecs = new Map();
const wavCache = new Map();
let queue = Promise.resolve();

function normalizeVoice(v) {
  const s = String(v || 'F1').trim().toUpperCase();
  if (VALID_VOICES.includes(s)) return s;
  // Map Kokoro-style voice names (af_* / bf_* -> F1-F5, am_* / bm_* -> M1-M5)
  const isMale = /^(AM|BM|M)/i.test(s);
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return (isMale ? 'M' : 'F') + ((h % 5) + 1);
}

function float32ToWavBuffer(samples, sampleRate) {
  const sr = sampleRate || 44100;
  const n = samples.length;
  const dataLen = n * 2;
  const buf = Buffer.allocUnsafe(44 + dataLen);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataLen, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataLen, 40);
  for (let i = 0; i < n; i++) {
    let x = samples[i];
    if (x > 1) x = 1;
    else if (x < -1) x = -1;
    buf.writeInt16LE(x < 0 ? Math.round(x * 32768) : Math.round(x * 32767), 44 + i * 2);
  }
  return buf;
}

function cacheGet(k) {
  if (!wavCache.has(k)) return null;
  const v = wavCache.get(k);
  wavCache.delete(k);
  wavCache.set(k, v);
  return v;
}

function cacheSet(k, v) {
  if (wavCache.has(k)) wavCache.delete(k);
  wavCache.set(k, v);
  while (wavCache.size > WAV_CACHE_MAX) {
    wavCache.delete(wavCache.keys().next().value);
  }
}

async function ensureVoices() {
  fs.mkdirSync(VOICES_DIR, { recursive: true });
  await Promise.all(VALID_VOICES.map(async (v) => {
    if (voiceVecs.has(v)) return;
    const fp = path.join(VOICES_DIR, v + '.bin');
    if (!fs.existsSync(fp)) {
      const r = await fetch(`https://huggingface.co/${MODEL_ID}/resolve/main/voices/${v}.bin`);
      if (!r.ok) throw new Error('voice ' + v + ' HTTP ' + r.status);
      fs.writeFileSync(fp, Buffer.from(await r.arrayBuffer()));
    }
    const raw = fs.readFileSync(fp);
    voiceVecs.set(v, new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4));
  }));
}

export async function initLocalTts() {
  if (ttsPipeline) return ttsPipeline;
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      const tf = await import('@huggingface/transformers');
      available = true;
      tf.env.cacheDir = CACHE_DIR;
      await ensureVoices();
      const t0 = Date.now();
      // Prefer Apple Silicon / Metal WebGPU (~630ms for 44.1kHz studio audio, 9x faster than CPU), with clean CPU fallback
      try {
        ttsPipeline = await tf.pipeline('text-to-speech', MODEL_ID, { dtype: 'fp32', device: 'webgpu' });
        await ttsPipeline('Hello.', {
          speaker_embeddings: voiceVecs.get('F1'),
          num_inference_steps: 5,
          speed: 1.05,
        });
        activeDevice = 'webgpu';
      } catch (gpuErr) {
        ttsPipeline = await tf.pipeline('text-to-speech', MODEL_ID, { dtype: 'fp32', device: 'cpu' });
        await ttsPipeline('Hello.', {
          speaker_embeddings: voiceVecs.get('F1'),
          num_inference_steps: 5,
          speed: 1.05,
        });
        activeDevice = 'cpu';
      }
      ready = true;
      lastError = '';
      console.log(`NPC TTS (Supertonic 44.1kHz · ${activeDevice}): ready in ${Date.now() - t0}ms (10 realistic English voices: F1-F5, M1-M5)`);
      return ttsPipeline;
    } catch (e) {
      lastError = String((e && e.message) || e);
      available = false;
      ready = false;
      loadPromise = null;
      console.log('NPC TTS: local Supertonic-TTS not active (' + lastError + '); page will use browser/cloud voices.');
      return null;
    }
  })();
  return loadPromise;
}

export function getTtsStatus() {
  return {
    available,
    ready,
    engine: 'supertonic-44k',
    device: activeDevice || 'loading',
    voices: VALID_VOICES,
    cached: wavCache.size,
    error: lastError || undefined,
  };
}

export async function synthesizeWav({ text, voice, speed, steps }) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 420);
  if (!clean) throw new Error('empty text');
  const v = normalizeVoice(voice);
  const spd = Math.max(0.85, Math.min(1.25, Number(speed) || 1.05));
  const st = Math.max(3, Math.min(12, Math.round(Number(steps) || 5)));
  const key = `${v}|${spd.toFixed(2)}|${st}|${clean}`;
  const hit = cacheGet(key);
  if (hit) return { wav: hit, cached: true, ms: 0, voice: v };

  const eng = await initLocalTts();
  if (!eng) throw new Error(lastError || 'local TTS unavailable');

  const run = async () => {
    const again = cacheGet(key);
    if (again) return { wav: again, cached: true, ms: 0, voice: v };
    const t0 = Date.now();
    const out = await eng(clean, {
      speaker_embeddings: voiceVecs.get(v),
      num_inference_steps: st,
      speed: spd,
    });
    const wav = float32ToWavBuffer(out.audio, out.sampling_rate);
    cacheSet(key, wav);
    return { wav, cached: false, ms: Date.now() - t0, voice: v };
  };

  // Serialize ONNX sessions cleanly so concurrent NPC sentences never contend on threads
  const p = queue.then(run, run);
  queue = p.then(() => {}, () => {});
  return p;
}
