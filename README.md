# SoundBrush

**Draw and paint with sound, vibration and speech.** SoundBrush is a drawing app for blind and low-vision artists. It works on any phone, tablet or laptop and runs entirely on your own device, AI included.

> Entry for the Hack4Service AccessHack hackathon.

**Try it (with AI):** [soundbrush-teal.vercel.app](https://soundbrush-teal.vercel.app), with headphones on. The AI features (describe, guess, art style, lessons for any subject) run through a hosted vision model; the voice is your browser's own. · **Offline-style mirror:** [sumit884-byte.github.io/SoundBrush](https://sumit884-byte.github.io/SoundBrush/) uses only the built-in describer, guesser and lessons, with no AI calls at all. Run it locally (below) for the fully private version with Ollama and the Kokoro voice. · **Demo video:** [youtu.be/-IhX7EhYxRM](https://youtu.be/-IhX7EhYxRM)

| Drawing | Explore + local AI | Tactile export | Phone |
|---|---|---|---|
| ![Drawing with sound](docs/screenshots/1-drawing.png) | ![Explore mode with an AI answer](docs/screenshots/2-explore-ai.png) | ![Tactile SVG with braille](docs/screenshots/3-tactile.png) | ![Phone layout](docs/screenshots/4-phone.png) |

| Learn to draw anything | Make it look cool (storybook style) | Everyday tools |
|---|---|---|
| ![A guided lesson with the next step's guide shape](docs/screenshots/6-lesson.png) | ![A cleaned-up drawing in the storybook art style](docs/screenshots/5-storybook.png) | ![Tool and brush-size pickers above a drawing with filled shapes](docs/screenshots/7-tools.png) |

## The problem

At least **2.2 billion** people live with a vision impairment ([WHO, *World report on vision*, 2019](https://www.who.int/publications/i/item/9789241516570)), and **43.3 million** are blind ([GBD 2019 Blindness and Vision Impairment Collaborators, *Lancet Global Health*, 2021](https://pubmed.ncbi.nlm.nih.gov/33275950/)). Yet blind artists have almost no digital drawing tools:

- Existing tactile options need **expensive pin-matrix displays** (the Monarch tactile graphics display lists at [$15,500](https://aph.org/product/monarch)) or swell-paper printers for every iteration.
- Mainstream design apps are **not screen-reader accessible**. The canvas is a silent, unlabeled rectangle.
- AI image tools **assume the user can see** the result they are asked to judge.

SoundBrush turns the canvas into something you can hear and feel. It gives honest, specific feedback about what you drew, and it can export your work as a tactile graphic you can hold.

## How it works

| You do | You get |
|---|---|
| Move a finger, mouse or pen | A continuous tone. **Pitch = height** (C3 at the bottom to C6 at the top, on a pentatonic scale so it never sounds harsh). **Stereo = left/right.** |
| Pick a colour | Each colour plays as its own **instrument**: black cello, red trumpet, blue flute, green clarinet, yellow vibraphone, purple organ. |
| Touch down / lift up | A soft pluck (lift-off has a second, lower note). |
| Reach an edge | A quiet tick, plus a short vibration on Android. |
| Keep drawing | Every few seconds it says the area you're in ("top left"), using a 3×3 grid. |
| Switch to **Explore** | Slide over the canvas. Each shape plays its own tone, vibrates when you cross it, and speaks: *"red circle, sun, large, top right"*. |
| Turn on **Snap** | Rough circles, rectangles and lines become clean shapes (a [$1 Unistroke Recognizer](https://depts.washington.edu/acelab/proj/dollar/index.html), implemented from the paper), announced as "snapped to circle". |
| Name a shape | Your names are used everywhere: speech, the shape list, AI answers and the braille export. |
| Ask **"What does this look like?"** | A **local** vision model describes the drawing in 2–4 plain sentences, using your names and the 3×3 grid ("gap between ear and head, top right"). Focus on Shape, Colour, Mood, or ask your own question. |
| Export | A PNG with editable alt text for sighted friends, and a **tactile SVG** for swell paper or embossers: thick lines, colours as textures, Grade 1 braille labels and a legend. |

### Learn, guess, make it cool

| You do | You get |
|---|---|
| **Learn to draw** a subject ("cat", "rocket", "guitar"…) | A step-by-step lesson. Each step says what to draw and where, then **plays the guide shape as sound** so you can hear its path. While you draw, the tone gets clearer and the phone pulses as you get closer to the guide. You can draw each step in **as many strokes as you like**: each piece that lands on the guide is kept, and the step finishes once the pieces cover it, or when you press *Done with this step*. When you drift off the guide, a kalimba **beacon** rings from the nearest point of the guide (its pitch and stereo position show where it is), and a one- or two-word direction (*"up"*, *"down and left"*) is spoken as soon as it changes. These words are generated in advance, so there's no voice delay. After each stroke you get a score and specific feedback: *"a bit too far down and left"*, *"the bottom part is still missing"*. After two misses you can **use the guide shape** instead. 12 lessons are built in (sun, house, tree, cat, face, flower, fish, star, heart, boat, car, snowman). For any other subject, the local model writes a new lesson in about 15 seconds. |
| **Guess what I drew** | The local model guesses the subject with a reason: *"A house with a tree and the sun, because…"*. Without a model, a built-in guesser compares your strokes with the lesson shapes. |
| **Clean up** | Wobbly strokes are snapped, nearly closed outlines are closed, lines are smoothed (corners stay sharp), and loose ends within reach of another shape are joined to it. SoundBrush tells you what it changed. One undo puts it all back. |
| **Art style** | Watercolour, neon, crayon or storybook. The picture is restyled, and the PNG export uses the same style. Storybook adds a sky, ground or water based on your shape names. |
| **Make it magic** | Cleans up, lets the AI pick a style and a title, and says what it did. Without a model, a built-in rule picks the style. |

Note: "make it cool" restyles your own lines. It does not generate a new image, because no image generator runs locally here.

### Everyday drawing tools

| Tool (key) | How it works |
|---|---|
| Pen (P) | Draw freehand. |
| Line (L), Rectangle (R), Circle (O) | Drag from one end or corner to the other. For a circle, start at the centre and drag out to the edge. |
| Fill (F) | Tap inside a closed shape to fill it with the current colour. Tap again with the same colour to remove the fill. If the shape isn't closed, SoundBrush says so and suggests Clean up. |
| Eraser (X) | Rub over shapes. Each one fades and is named as you touch it, and all of them are removed together on lift, so one undo brings them all back. |
| Select (V) | Tap a shape to select it, or drag it to move it. |
| Brush size (`[` and `]`) | Thin, medium or thick. |
| Copy, cut, paste, duplicate | Ctrl/Cmd + C, X, V, D on the selected shape. Each paste lands a little lower and to the right. |
| Bring to front, send to back | Buttons under the shape list, or F and B in the list. |

Space works with every tool on the keyboard: it lowers and lifts the brush for the pen, shapes, eraser and select, and acts at once for fill. Fills, brush sizes and art styles are kept in saved drawings, in PNG export and in the tactile export, where a fill becomes that colour's texture.

### Button sounds

Every button confirms with a short sound played on a real instrument, synthesized in the browser. The sounds follow a grammar: **the instrument tells you the kind of button, and the melody tells you what happened.**

| Instrument | Buttons |
|---|---|
| Marimba | Drawing tools (explore, snap, name, new). Each of the seven tools is a single note, climbing the scale from pen to select, and brush sizes are a repeated note: high for thin, low for thick. |
| Woodblock | Undo, redo |
| Harp | Files (save, open, gallery, export) |
| Glockenspiel | AI and magic (ask, guess, make it cool) |
| Kalimba | Shape actions (play, rename, recolour, move, delete) and lesson steps |
| Steel drum | Help, settings, opening and closing dialogs |
| Low tom | Blocked: nothing to undo, nothing selected |

| Melody | Meaning |
|---|---|
| Rising two notes | On or open |
| Falling two notes | Off or close |
| One note | Play or do |
| The same note twice | Edit |
| Rising four-note arpeggio | Done or success |

All the notes come from the same pentatonic scale as the drawing tones, so the sounds never clash. Help → *Hear all button sounds* plays the whole set. Calm mode softens them, and you can turn them off in Settings.

Everything reads from one **scene graph** (`shapes = [{id, type, points, color, label, bbox, createdAt}]`): rendering, sound, explore mode, the screen-reader list, export and AI. Undo and redo work on snapshots of it. Strokes are simplified with Ramer–Douglas–Peucker.

## Run it locally

Requirements: Node 20 or newer.

```bash
npm install
npm run dev          # http://localhost:5180 (with hot reload)
# or a production build that also works offline:
npm start            # builds, then serves on http://localhost:5180
npm run build:pages  # static build for GitHub Pages (deployed by .github/workflows/pages.yml)
```

The server listens on localhost only. To try SoundBrush on a phone on the same Wi-Fi, run `npm run dev -- --host` and open the printed network address.

### Local AI (optional)

"What does this look like?" uses [Ollama](https://ollama.com) running on your machine. **Your drawing never leaves your computer.**

```bash
ollama pull qwen3-vl:8b-instruct   # or any vision model: llava, gemma3, llama3.2-vision …
ollama serve                       # if it isn't already running
```

To use another model or host, copy `.env.example` to `.env` and set `OLLAMA_MODEL`, `OLLAMA_HOST` or `OLLAMA_TIMEOUT`.

### Hosted AI (the Vercel version)

The Vercel deployment adds serverless functions in `api/` that reuse the same handlers as the local server. When `FIREWORKS_API_KEY` is set (in Vercel's environment only, never in the page), they call [Fireworks AI](https://fireworks.ai) instead of Ollama; `FIREWORKS_MODEL` picks the model (default `auto`, Fireworks' router). On the hosted version your drawing's PNG and shape list are sent to Fireworks to answer. The Kokoro voice is too heavy for a serverless function, so the hosted page uses the browser's voice. Deploy your own with `vercel` and `vercel env add FIREWORKS_API_KEY production`.

**No model? It still works.** SoundBrush falls back to a built-in describer that reasons over the scene graph. It reports what's where, the largest shape, near-miss gaps between shapes, empty areas, palette and mood. It can also answer "is X attached to Y?" for named shapes. The app always says which source answered.

### Natural voice (Kokoro, optional)

SoundBrush speaks with [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), a small neural text-to-speech model, running on your own machine through `kokoro-js`. Download the model once, about 90 MB:

```bash
npm run setup:voice
```

Speech then starts in about 0.6–1.2 seconds. Common phrases and the current drawing's descriptions are generated in advance, so most speech starts instantly. In Settings you can choose between six voices (American and British, female and male) or switch back to the system voice. If Kokoro isn't installed or is slow to answer, SoundBrush uses the system voice automatically. Set `KOKORO=off` to disable it, `KOKORO_VOICE` to change the default voice, and `KOKORO_DTYPE` to change the model precision.

### Local API

The dev and preview servers add these localhost-only endpoints: `/api/health`, `/api/describe`, `/api/guess`, `/api/stylize`, `/api/lesson` (Ollama), and `/api/tts`, `/api/tts/status` (Kokoro). Every feature has a built-in fallback when they aren't available.

## Keyboard and gesture reference

**Touch**
- Drag one finger to draw. **Tap with two fingers** to switch between draw and explore.
- With **VoiceOver or TalkBack** on: double-tap and hold on the canvas, then drag. That passes the gesture through to the canvas, which is a `role="application"` area with instructions.

**Keyboard.** Letter shortcuts work only while the canvas, shape list, toolbar or palette has focus, so they never interfere with screen-reader navigation (WCAG 2.1.4).

| Key | Action |
|---|---|
| Arrow keys (Shift = big steps) | Move the brush. With the pen up, each move plays a preview note. |
| Space | Lower or lift the brush (draws while lowered) |
| Enter | Say where the brush is and what is under it |
| Escape | Cancel the current keyboard stroke, or clear the selection |
| E / S / N | Explore mode, Snap, Name last shape |
| P / L / R / O / F / X / V | Pen, line, rectangle, circle, fill, eraser, select |
| `[` / `]` | Thinner / thicker brush |
| Delete | Delete the selected shape |
| Ctrl/Cmd+C, X, V, D | Copy, cut, paste, duplicate the selected shape |
| 1–6 | Black, red, blue, green, yellow, purple |
| Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z | Undo, redo (work anywhere) |
| **Shape list:** ↑ ↓ Home End | Move between shapes (each plays its tone) |
| Enter / L / C / M / Delete | Play and describe / rename / recolour / move to a grid cell / delete |
| D / F / B | Duplicate / bring to front / send to back |

## Accessibility and inclusive design

- **First screen**: one primary action ("Start drawing"), first in the tab order, plus an "I use a screen reader" option that sends speech through the screen reader (aria-live) instead of the app voice, so nothing is spoken twice.
- **Every action gives audio + text feedback.** A visible status line mirrors all speech. Nothing depends on colour or sight alone: colours have names, sounds and tactile textures.
- **Screen-reader layer**: a semantic listbox of all shapes (*"1. red circle "sun", top right, large"*), with the same actions available as buttons for touch users.
- **Visual design** for sighted helpers and low-vision users: Atkinson Hyperlegible (bundled, works offline), AAA (≥ 7:1) contrast, a two-tone focus ring visible on any background, 48 px+ targets, an optional large-UI mode, `prefers-reduced-motion` and forced-colours support.
- **Calm mode** for sensory-sensitive and neurodivergent users: soft sine tones only, lower volume, no continuous tone (just start and end plucks), only essential speech, and vibration off unless switched back on. Volume and speech rate are adjustable.
- **Onboarding**: a ~30-second spoken tutorial on first launch (skip with the button or Escape), with sound demonstrations and an explorable demo drawing (sun, house, tree).

### Testing done

- **Automated**: Playwright + axe-core on the welcome screen, the main screen and every dialog, on desktop and phone viewports, with **zero violations** (WCAG 2.0/2.1/2.2 A and AA rules plus best practices). End-to-end tests cover keyboard-only drawing, naming, undo/redo, pointer drawing with snapping, explore mode, shape-list commands, the AI fallback and local-model paths, tactile export, save/load, the two-finger tap, guided lessons (scoring, retry, using the guide shape), lessons drawn in several strokes, the built-in guesser, clean up and art styles with undo, every drawing tool (line, rectangle, circle, fill, eraser, select and drag, copy, paste, duplicate, reorder, delete, and Space for each tool on the keyboard), the button sound for every action, the voice fallback, phone layout overflow, and the absence of console errors.
- **Unit tests** (Vitest): scene graph and undo, the $1 recognizer, pitch/pan mapping, Grade 1 braille, hit-testing, RDP, descriptions, validation of the AI endpoint, instrument synthesis, lesson scoring and AI-lesson sanitising, clean up, point-in-shape fill, erase and reorder, brush sizes and fills through save, describe and export, multi-stroke lesson scoring, and the voice server (WAV encoding, cache, sentence splitting).

```bash
npm test             # unit tests
npm run test:e2e     # Playwright + axe (uses your installed Google Chrome)
```

- **Manual testing still to do**: VoiceOver on iOS and macOS, TalkBack on Android, and a Lighthouse run in Chrome DevTools. These have not been done yet.

## Tech stack

- Vite + TypeScript, no UI framework, so it's fast on cheap phones.
- Pointer Events (with coalesced events) for input, SVG for rendering, the Web Audio API for sound, the Vibration API (feature-detected), SpeechSynthesis (prefers on-device voices) plus an aria-live region for speech.
- A PWA with a hand-written service worker: works offline after the first visit.
- Instruments: the colour voices use Web Audio PeriodicWaves with vibrato or tremolo. The button sounds are struck instruments rendered in JavaScript (Karplus–Strong harp, modal marimba, glockenspiel, kalimba and steel drum) and cached.
- Local AI: a small middleware (`server/`) mounted on Vite's dev and preview servers. It calls Ollama's `/api/chat` with the PNG, the scene-graph summary and a JSON schema for structured answers, and runs Kokoro on onnxruntime-node with a priority queue and a cache. Locally: no cloud, no API key. The hosted version wraps the same handlers in Vercel functions (`api/`) that call Fireworks AI.

```
src/core/      scene graph, geometry & hit-testing, $1 recognizer, braille, descriptions, rendering,
               clean up, art styles
src/audio/     pitch/pan mapping, instruments, button-sound grammar, Web Audio engine
src/lessons/   lesson format, built-in lessons, guide scoring
src/feedback/  speech (Kokoro, system voice, aria-live), haptics
src/ui/        canvas view, shape list, dialogs, panels, onboarding
src/export/    colour SVG/PNG, tactile SVG
src/ai/        client with built-in fallback
server/        AI (Ollama locally, Fireworks when hosted) and voice (Kokoro) endpoints
api/           Vercel serverless functions wrapping server/
scripts/       one-time voice model download
tests/         unit (Vitest) and e2e (Playwright + axe)
```

## Privacy

No accounts, no analytics, no tracking. Run locally, there are no network calls except to the local server on your own machine. On the hosted Vercel version, the AI buttons send that drawing (a PNG and the shape list) to Fireworks AI to get an answer; nothing else is sent, and the GitHub Pages mirror makes no AI calls at all. The only download is the Kokoro voice model, fetched once from Hugging Face by `npm run setup:voice` and stored in `./models`. Drawings and settings live only in this browser's `localStorage`. Name input uses your keyboard's own dictation key, if you want to dictate. The browser speech-recognition API is deliberately not used, because some browsers send the audio to a cloud service.

## Demo

- **Narrated video:** [youtu.be/-IhX7EhYxRM](https://youtu.be/-IhX7EhYxRM) (2 min 49 s, with captions; narrated by Kokoro's US male voice at 1.5× speed).
- **Live demo:** see [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) for a 2-minute blindfolded demo script.

## License

[MIT](LICENSE)
