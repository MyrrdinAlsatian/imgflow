# Hyperframes Composition Brief: PixelFlow (version 2)

## Objective
Create a short launch-style brag video for PixelFlow that follows one dropped photo through the real `web` recipe to four published WebP files.

## Output
- Composition directory: `brag-output-2026-12-01-005813/composition/`
- Rendered video: `brag-output-2026-12-01-005813/brag.mp4`
- Format: landscape — 1920x1080, 30 fps
- Duration: 20.5 seconds

## Source Material
- Project root: `C:\Users\Jean-Ba\Desktop\Dev\ImagFlow-agentmd-only`
- Primary files read: `README.md`, `DESIGN.md`, `docker/pixelflow.yaml`, `src/ui/job-dashboard.ts`, `src/infrastructure/sharp-pipeline.ts`, `src/application/job-monitor.ts`, live dashboard at `/dashboard#overview`
- Product name: PixelFlow
- Strongest claims (README): one drop in `data/input/` publishes `image.webp`, `blurred-pixelated.webp`, `thumbnail-256.webp`, `thumbnail-512.webp`; BEN2 runs on CPU with the native ONNX Runtime backend and reads only local files; once the model is cached, the container runs without network.
- Key UI to recreate: the dark job monitor (topbar, “Image pipeline monitor”, status filter chips, job card, “Persisted execution history”, Attempts, Published outputs).
- Copy that must appear verbatim:
  - Drop one photo.
  - data/input/photo.jpg
  - remove-background · BEN2
  - One drop. Four WebPs.
  - image.webp / blurred-pixelated.webp / thumbnail-512.webp / thumbnail-256.webp
  - Image pipeline monitor
  - Follow persisted job states, attempts and pipeline node history.
  - Drop an image. Get web variants. All local.

## Creative Direction
- Tone preset: default
- Creative direction: the folder is the interface, a clean file-drop magic trick
- Interpretation: playful but exact. One idea per scene, fast entrances, held reads, and the motion carried by the file.
- Angle: one file dropped into a folder becomes four finished WebPs without leaving the machine, and the monitor keeps every step on record.
- Hook: `photo.jpg` falls into `data/input/` under a huge “Drop one photo.”
- Outro: PF mark, PixelFlow, “Drop an image. Get web variants. All local.”, `docker compose up -d`.
- Avoid:
  - Generic SaaS language
  - Abstract filler visuals
  - Invented metrics or durations (the monitor shows one sample job, so counts are 0/1)
  - Real user images or data

## Visual Identity
- Background: #111414
- Text: #E1E3E2, muted #BECABC
- Accent: #79DB8D (on-primary #003916)
- Secondary: #93CCFF (running badge on #003351)
- Surfaces: #0B0F0F, #191C1C, #1D2020, #272B2A; outline #3F493F
- Display font: Outfit (bundled). Body: Geist, mono: Geist Mono (variable woff2 in `assets/fonts/`)
- Visual references: PF mark, status badges with a leading dot, mono job IDs, 10 px card radius, scaled about 1.7× for video legibility

## Sample assets
- `assets/images/photo.jpg`: illustrated sample photo (snake plant on a table), drawn for this video
- `assets/images/cutout.png`: drawn mask standing in for BEN2's cutout
- `assets/images/{image,blurred-pixelated,thumbnail-256,thumbnail-512}.webp`: produced by running `node dist/main.js watch` with the `docker/pixelflow.yaml` export variants on the cutout (1600×1200, 1600×1200, 256×192, 512×384)

## Storyboard
Use the storyboard in `brag-output-2026-12-01-005813/brag-plan.md` as the creative contract.

1. Drop — 3.0s — “Drop one photo.”, `data/input/photo.jpg`, file tile lands in the folder
2. The background goes — 4.5s — four recipe chips, BEN2 wipe to checkerboard, “BEN2 removes the background. On CPU. Offline.”
3. Four files — 5.0s — “One drop. Four WebPs.”, four output cards on the beat, then held
4. On the record — 4.5s — monitor job card flips running → published, filter counts tick, Published outputs fills with the four files (no node history: the linear engine does not record it)
5. Outro — 3.5s — PF mark, PixelFlow, tagline, `docker compose up -d`

## Audio
- Audio role: warm upbeat bed with motion-matched accents
- Audio arc: bed enters immediately, accents on drop / wipe / cards / flip, bell on the logo, fade under the last line
- Music: `assets/music/happy-beats-business-moves-vol-1-by-ende-dot-app.mp3`
- Music treatment: 0.34, fade in 0.3 s, fade out 1.4 s
- Music cue guidance: `assets/music/cues/happy-beats-business-moves-vol-1-by-ende-dot-app.music-cues.json` (120.19 BPM, beats on x.02 / x.52). Lock 17.02 s (PF mark) and 18.02 s (tagline). Beat grid: chips 3.52–5.02, cards 8.52–10.02, status flip 13.52, output links 14.02–15.52.
- Audio-reactive treatment: subtle; per-frame bass from `assets/audio-energy.json` (extracted with media-use `extract-audio-data.py`) modulates the green glow behind the photo and the PF mark
- Audio-coupled moments:
  - Scene 1 landing — file drop
  - Scene 2 wipe start — soft reveal
  - Scene 3 first and last card — card slide
  - Scene 4 status flip — click
  - Scene 5 PF mark — bell
- SFX selection guidance: low high-frequency-risk files from `C:\Users\Jean-Ba\.agents\skills\brag\assets\sfx\sfx-analysis.md`
- SFX chosen: `interface/drop_002`, `impact/impactSoft_medium_001`, `casino/card-slide-1`, `ui/click2`, `impact/impactBell_heavy_000`

## Hyperframes Instructions
- Use the current Hyperframes conventions: one scene per sub-composition, a root holding only scene hosts and audio.
- Show the recreated monitor faithfully; keep all text inside title-safe bounds.
- Keep scene durations exactly as planned.
- Run `hyperframes check`, fix every error, and snapshot settled frames.
- Keep creation and rendering local.
