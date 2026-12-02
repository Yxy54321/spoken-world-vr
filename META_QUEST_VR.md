# Spoken World VR — Meta Quest WebXR Edition

Forked & adapted from [ryannli/spoken-world](https://github.com/ryannli/spoken-world) (Apache-2.0) to run natively inside **Meta Quest Browser (WebXR `immersive-vr`)** with 6-DoF laser aiming, voice-to-world spells, 6-DoF object grabbing, 3D spatial UI, real-time procedural 3D HRTF spatial audio, and **multi-provider AI API support (DeepSeek, Google Gemini, OpenAI, OpenRouter, SiliconFlow, Qwen / DashScope, or any OpenAI-compatible endpoint)**.

## Meta Quest Controls

| Control | Action |
|---|---|
| **Right `A` Button** *(or hold Right Trigger > 0.22s)* | **Push-to-Talk ("言出法随")** — hold, speak your wish in 中文 or English, release to modify what your laser points at |
| **Right `B` Button** | Toggle **Live Always-Listening** mode |
| **Right Trigger (Tap)** | Click buttons on the 3D Spatial VR Menu, OR point at a townsperson (NPC) to call them over and chat |
| **Right / Left Grip (Squeeze)** | **6-DoF Laser Grab & Move** any building, tree, car, or prop (use stick fwd/back to reel distance, left/right to rotate) |
| **Left Thumbstick** | Smooth walk / strafe along Quest head gaze (press stick or hold Left Trigger to sprint / fast fly) |
| **Right Thumbstick** | Left/Right = 30° comfort snap-turn · Up/Down = smoothly fly up over town or descend to ground |
| **Left `X` Button** | Undo last spoken command |
| **Left `Y` Button** | Toggle / re-summon the **3D Floating Spatial VR Menu** |

## Multi-Provider AI APIs (DeepSeek, Gemini, OpenAI, Custom...)

Your API key stays strictly inside your browser (`localStorage` / `sessionStorage`) and calls your chosen provider directly — no proxy server required.

| Provider | Default Model | Default Base URL | Voice Input |
|---|---|---|---|
| **DeepSeek (V4.1 Flash)** | `deepseek-flash` *(or `deepseek-v4-pro`)* | `https://api.deepseek.com` | Browser Web Speech API |
| **Google Gemini** | `gemini-4-hydrogen` | `generativelanguage.googleapis.com` | Gemini 3.5 Transcribe Live *(+ Gemini Omni video)* |
| **OpenAI** | `gpt-4o-mini` *(or `gpt-4o`, `gpt-4.1`)* | `https://api.openai.com/v1` | Browser Web Speech API |
| **OpenRouter** | `deepseek/deepseek-chat-v3-0324` | `https://openrouter.ai/api/v1` | Browser Web Speech API |
| **SiliconFlow (硅基流动)** | `deepseek-ai/DeepSeek-V3` | `https://api.siliconflow.cn/v1` | Browser Web Speech API |
| **DashScope / Qwen (阿里云百炼)** | `qwen-plus` | `https://dashscope.aliyuncs.com/compatible-mode/v1` | Browser Web Speech API |
| **Custom OpenAI-Compatible** | Any model ID | Any CORS-enabled `/v1` URL | Browser Web Speech API |

- **Free Preview Mode (No API key needed):** Includes browser Web Speech API fallback + 8 one-click instant spells on the 3D VR Menu (`Make Taller`, `Add Café`, `Cherry Trees`, `Add Pond`, `Sunset`, `Rainy Night`, `Snow`, `Zero Gravity`).
- **Meta Quest Quick-Key URL Hash:** Avoid typing long keys on the VR keyboard — open the page once with `#provider=deepseek&key=sk-YOUR_KEY` (or `#provider=openai&key=sk-...&model=gpt-4o`, `#key=AIza...` for Gemini). It saves locally and immediately strips the hash from the address bar.
- **In-World Switcher:** Click the top bar **`DeepSeek`** / **`AI Key`** button anytime to switch providers or models without losing your town.

## Realistic 3D Spatial English NPC Voices

Every townsperson has a persistent, gender- & age-matched realistic English voice played through **Web Audio HRTF 3D spatialization** pinned to their live 3D position (and streamed sentence-by-sentence while the LLM generates replies for ultra-low perceived latency):

1. **Localhost (`node site/serve.js`):** Runs **Supertonic-TTS-ONNX (44.1 kHz)** on Metal WebGPU / ONNX Runtime at `POST /__tts` (10 voices `F1`–`F5` / `M1`–`M5`, ~630 ms synthesis on Apple M4, 0 ms LRU cache hits, $0 cost).
2. **Cloud Low-Latency TTS (Meta Quest HTTPS):** Open **Settings → NPC 3D Realistic English Voice** (or pass `#tts=elevenlabs&ttsKey=...` / `#tts=openai&ttsKey=...`) to use **ElevenLabs Flash v2.5** (`eleven_flash_v2_5`), **OpenAI `gpt-4o-mini-tts`** (with per-character personality instructions), or **Google Gemini 2.5 Flash TTS**.
3. **Zero-Key In-Browser Neural TTS:** On standalone HTTPS with no TTS key, automatically loads **Kokoro-82M** in a background Web Worker (`WebGPU` / `WASM`), with curated natural English system voice fallback while warming up.

## Local Build & Run

Optionally create a `.env` file in `site/.env` or the repo root (git-ignored) with any of:

```env
DEEPSEEK_API_KEY=sk-...
# or GEMINI_API_KEY=AIza... / OPENAI_API_KEY=sk-... / OPENROUTER_API_KEY=...
# Optional overrides: SW_PROVIDER=deepseek  SW_MODEL=deepseek-flash  SW_BASE_URL=...
```

Then build & run locally:

```sh
node site/build.mjs
node site/serve.js
```

Static output is written to `site/dist/` (zero external CDN dependencies; bundles Three.js r128 locally).
