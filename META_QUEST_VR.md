# Spoken World VR — Meta Quest WebXR Edition

Forked & adapted from [ryannli/spoken-world](https://github.com/ryannli/spoken-world) (Apache-2.0) to run natively inside **Meta Quest Browser (WebXR `immersive-vr`)** with 6-DoF laser aiming, voice-to-world spells, 6-DoF object grabbing, 3D spatial UI, and real-time procedural 3D HRTF spatial audio.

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

## Voice & Gemini API Key in Quest

- **Free Preview Mode (No API key needed):** Includes a Web Speech API voice fallback + 8 one-click instant spells on the 3D VR Menu (`Make Taller`, `Add Café`, `Cherry Trees`, `Add Pond`, `Sunset`, `Rainy Night`, `Snow`, `Zero Gravity`).
- **Full AI Mode (Gemini API Key):** Paste your Gemini API key in the dialog before tapping **ENTER VR** (check *Remember on this device*), or open once with `#key=YOUR_GEMINI_KEY` in the URL hash (it is saved locally and stripped from the address bar immediately). Unlocks Gemini 4 Hydrogen (invent any 3D object, plan whole scenes, chat with NPCs) + Gemini 3.5 Transcribe Live voice.

## Local Build & Run

```sh
node site/build.mjs
node site/serve.js
```

Static output is written to `site/dist/` (zero external CDN dependencies; bundles Three.js r128 locally).
