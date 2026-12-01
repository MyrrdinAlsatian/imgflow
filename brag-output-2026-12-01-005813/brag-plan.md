# Brag Plan: PixelFlow (version 2)

## What is this app?
PixelFlow is a self-hosted image engine: drop a photo into `data/input/` and a YAML pipeline normalizes it, removes the background with BEN2 on CPU, and publishes web-ready WebP variants, while the monitor keeps every job state and node on record.

## The angle
The folder is the interface. One file dropped into a folder turns into four finished WebP files, and nothing leaves the machine. Unlike version 1 (the control room), this version follows the actual file through the actual recipe in `docker/pixelflow.yaml`: normalize → resize → remove-background (BEN2) → export.

## Hook (first 2-3 seconds)
A `photo.jpg` tile falls into a folder labelled `data/input/` while “Drop one photo.” lands in huge type. The file drop is the whole user action, and the hook shows it.

## Key moments (the middle)
- The background disappears: a green scan line wipes across the photo and leaves the plant on a transparency checkerboard while the step chip `remove-background · BEN2` lights up.
- Four real output files appear one by one: `image.webp`, `blurred-pixelated.webp`, `thumbnail-512.webp`, `thumbnail-256.webp`, each with its real pixel size.
- The dark job monitor: the job card for `photo.jpg` flips from `running` to `published`, the status filter counts tick, and Published outputs fills with the four files.

## Outro / punchline
The PF mark lands on the strong cue, then “PixelFlow” and the line “Drop an image. Get web variants. All local.” with `docker compose up -d` beneath.

## User flow worth showing
1. Drop `photo.jpg` into `data/input/`.
2. The `web` pipeline runs: normalize, resize, BEN2 background removal, export.
3. `data/output/<id>/` holds four WebP files, and the job reads `published` in the monitor.

## Tone
- Preset: default
- Creative direction: the folder is the interface, a clean file-drop magic trick
- Interpretation: playful but precise; one idea per scene, fast entrances with honest holds, motion carried by the file itself.

## Format: landscape — 1920x1080
## Duration: 20.5 seconds

## Visual identity (from the project)
- Background: #111414 (DESIGN.md dark background)
- Accent: #79DB8D (dark primary)
- Secondary: #93CCFF (dark secondary, active steps)
- Text: #E1E3E2 (on-surface), muted #BECABC
- Surfaces: #0B0F0F / #191C1C / #1D2020, outline #3F493F
- Display font: Outfit; body font: Geist; data and paths: Geist Mono
- Strongest visual element: the dark monitor with the PF mark, status badges and pipeline node history

## Sample material (privacy)
The photo is an illustrated sample (a snake plant in a terracotta pot) drawn for this video. No real user images. The cutout is a drawn mask standing in for BEN2 (the model is not cached on this machine). The four output files are produced by the project's own export settings (blurSigma 40, pixelBlockSize 2, 256/512 thumbnails). The job ID and timestamp shown in the monitor are fictional.

## Share copy (draft)
Drop one photo into a folder. PixelFlow cuts out the background with BEN2 on your CPU and hands back four web-ready WebPs, with no network needed.

## Audio direction
- Role: warm upbeat bed with motion-matched accents
- Music: happy-beats-business-moves-vol-1 (120.19 BPM, bundled preset)
- Music treatment: 0.34 bed, fade in 0.3 s, fade out 1.4 s under the final line
- Music cue guidance: preset `assets/music/cues/happy-beats-business-moves-vol-1-by-ende-dot-app.music-cues.json`. Beats fall on x.02 / x.52. Strong cues to lock: 17.02 s (PF mark), 18.02 s (tagline). Beat grid for sequences: recipe chips 3.52 → 5.02, output cards 8.52 → 10.02, status flip 13.52 then output links 14.02 → 15.52, then each set holds.
- Audio-reactive treatment: subtle; bass/RMS breathes the green glow behind the hero photo and the PF mark. No waveform or equalizer visuals.
- SFX posture: moderate, low high-frequency risk
- Audio-coupled moments: file drop, BEN2 wipe, four output cards, job turning published, logo
- Restraint rule: no sound on every output link; no bright ticks stacked over the card sequence.

## Storyboard

### Scene 1 — Drop — 3.0s
Huge “Drop one photo.” A file tile showing the sample photo, labelled `photo.jpg`, falls into a folder tab reading `data/input/`. The headline holds still once landed.
Sequential/interaction: yes — the file falls and lands in the folder
Audio intent: music starts warm; a soft landing sound as the file lands
Audio-coupled idea: drop sound on landing
Transition mood: the photo grows out of the folder into Scene 2 (object becomes the world)

### Scene 2 — The background goes — 4.5s
The photo in a large frame. Four step chips from the real recipe sit above it: `normalize`, `resize 1600`, `remove-background · BEN2`, `export`. The chips light in order; when BEN2 lights, a green scan line wipes the background away to a checkerboard. Caption: “BEN2 removes the background. On CPU. Offline.” (held about 2.8 s).
Sequential/interaction: yes — chips light one after another, then the wipe
Audio intent: soft accent on the wipe
Audio-coupled idea: reveal hit when the scan line starts
Transition mood: blur swap → Scene 3

### Scene 3 — Four files — 5.0s
Headline “One drop. Four WebPs.” and the path `data/output/<id>/`. Four file cards arrive one per beat at their relative sizes, each with filename and real dimensions. The full set then holds.
Sequential/interaction: yes — four cards, about 0.5 s apart, then held together for about 2.3 s
Audio intent: light card sounds on the first and last cards
Audio-coupled idea: card sequence on the beat grid
Transition mood: whip → Scene 4

### Scene 4 — On the record — 4.5s
Recreated dark monitor: topbar (PF · PixelFlow · Overview / Jobs / Service / Storage · Auto-refresh every 5 s · Refresh), “Image pipeline monitor” and its subtitle, the status filter chips with counts, and one expanded job card for `photo.jpg` in pipeline `web` with “Persisted execution history”. The job badge and Attempt 1 flip `running` → `published` while the chip counts tick (Running 1 → 0, Published 0 → 1); then Published outputs fills from “No published outputs.” with the four files, one per beat. (Pipeline node history is only recorded by the graph engine, and the `web` recipe uses the default linear engine, so it is not shown.)
Sequential/interaction: yes — status flip, then four output links one by one, then held
Audio intent: one clean click on the flip to published
Audio-coupled idea: status flip
Transition mood: blur swap → Scene 5

### Scene 5 — Outro — 3.5s
PF mark (beat-locked 17.02 s), “PixelFlow”, then “Drop an image. Get web variants. All local.” (beat-locked 18.02 s) and `docker compose up -d`. Final line holds at least 2 s.
Sequential/interaction: none
Audio intent: warm logo payoff; music fades under the final line
Audio-coupled idea: logo hit + audio-reactive glow
Transition mood: hold on final frame

**Music mood for this video:** upbeat
**Audio summary:** A bright 120 BPM bed carries a file drop, a soft reveal hit, light card sounds, one UI click and a warm logo bell before fading out.
