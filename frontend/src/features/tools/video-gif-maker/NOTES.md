# F-011 — Video Editor, Trimmer & GIF Maker

Status: shipped (hybrid GPU-first WebCodecs + FFmpeg WASM fallback, client-side only).

## Architecture notes
- **Hardware-aware Performance Modes (`hardware.ts`):** Probes WebCodecs (`VideoEncoder.isConfigSupported` with `hardwareAcceleration: 'prefer-hardware'`), `WebGL2`, `WebGPU`, `navigator.hardwareConcurrency`, and `navigator.deviceMemory` (browsers cap `deviceMemory` at `8` GB and omit it on Firefox/Safari).
  - Mobile devices and `<=4 GB` RAM browsers lock **Balanced** and **Turbo** so only **Eco (Low RAM)** stays enabled.
  - High-spec desktops (`>=8 GB` RAM or unthrottled desktop + `>=8` threads + WebCodecs) unlock **Turbo (Super Power)** alongside **Eco** and **Balanced**.
- **Video Edit & Trim (`webcodecsEngine.ts` + `mediabunny`):** Single-range edits, freeform interactive edge/corner drag cropping & edge-strip trimming (`Cut bottom/top/left/right`) plus optional aspect presets (`16:9`, `9:16`, `1:1`, `4:5`), color themes/grades, meme/tutorial overlays, and stream-copy trims run hardware-first through WebCodecs with live rolling ETA (including GIF export cropping via `crop=w:h:x:y`).
- **FFmpeg WASM fallback (`ffmpegClient.ts` + `args.ts`):** Serves the unbundled worker from `/vendor/ffmpeg/worker/worker.js` and single-thread `/vendor/ffmpeg/ffmpeg-core.wasm` for GIF palette generation, audio extraction/loudness normalization, multi-segment timeline concat cuts, and browsers lacking WebCodecs codecs.

## Known gaps
- Discontinuous multi-segment cuts (`Split at Playhead` with removed middle sections) and burned-in meme overlays in that multi-cut FFmpeg fallback path fall back to FFmpeg CPU `eq` / `crop` / `concat` (text overlay burn-in runs on the WebCodecs single-range canvas pass).
- Browsers do not expose exact live free RAM; `deviceMemory` buckets are used safely as a guardrail.
