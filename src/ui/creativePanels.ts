import { chooseStyle, guessDrawing, guessSentence } from '../ai/client';
import type { App } from '../app';
import { EARCON_FAMILIES, type EarconId } from '../audio/earcons';
import { ART_STYLES, type ArtStyle } from '../core/artStyles';
import { cleanUp, describeCleanup } from '../core/beautify';
import { COLORS } from '../core/colors';
import { COLOR_IDS } from '../core/types';
import { byId, h } from './dom';

/** Guess: what does the AI think the sketch is? */
export function mountGuess(app: App): void {
  const btn = byId<HTMLButtonElement>('guess-btn');
  const answer = byId('answer');
  const answerText = byId('answer-text');
  const answerSource = byId('answer-source');
  let controller: AbortController | null = null;

  btn.addEventListener('click', async () => {
    if (controller) {
      controller.abort();
      return;
    }
    if (app.scene.size === 0) {
      app.earcon('blocked');
      void app.say('Draw something first, then I will guess what it is.', { importance: 'essential' });
      return;
    }
    controller = new AbortController();
    btn.textContent = 'Guessing… (press again to cancel)';
    void app.say('Hmm, let me guess…', { importance: 'essential' });
    try {
      const g = await guessDrawing(app.scene.all, controller.signal);
      if (!g) return;
      const text = guessSentence(g);
      answer.hidden = false;
      answerText.textContent = text;
      answerSource.textContent =
        g.source === 'cloud-gemini'
          ? 'Guess from Cloud Gemini (opt-in).'
          : g.source === 'local-model'
            ? 'Guess from the AI model running on this computer.'
            : "Guess from SoundBrush's built-in guesser, which compares your drawing with its lessons.";
      app.earcon('answer');
      void app.say(text, { importance: 'essential' });
    } catch {
      void app.say('Cancelled.', { importance: 'essential' });
    } finally {
      controller = null;
      btn.textContent = 'Guess what it is';
    }
  });
}

/** Make it look cool: clean up the sketch, then choose (or let the AI choose) an art style. */
export function mountMakeCool(app: App): void {
  const box = byId('style-choices');
  const desc = byId('style-desc');
  const radios = ART_STYLES.map((s) => {
    const input = h('input', { type: 'radio', name: 'art-style', value: s.id });
    input.addEventListener('change', () => setStyle(s.id, true));
    return h('label', { class: 'chip' }, input, h('span', {}, s.name));
  });
  box.append(...radios);

  const sync = () => {
    const current = app.artStyle;
    for (const r of box.querySelectorAll<HTMLInputElement>('input[name="art-style"]')) r.checked = r.value === current;
    desc.textContent = ART_STYLES.find((a) => a.id === current)?.description ?? '';
  };

  function setStyle(id: ArtStyle, announce: boolean): void {
    app.settings.set({ artStyle: id });
    sync();
    if (announce) {
      app.earcon('beautify');
      const s = ART_STYLES.find((a) => a.id === id)!;
      void app.say(`${s.name} style. ${s.description}`, { importance: 'essential' });
    }
  }
  app.settings.subscribe(sync);
  sync();

  byId('btn-cleanup').addEventListener('click', () => {
    if (app.scene.size === 0) {
      app.earcon('blocked');
      void app.say('Nothing to clean up yet.', { importance: 'essential' });
      return;
    }
    const { shapes, report } = cleanUp(app.scene.all);
    const changed = report.snapped.length + report.smoothed + report.joined.length + report.closed.length > 0;
    if (changed) app.scene.replaceAll(shapes);
    app.earcon(changed ? 'beautify' : 'blocked');
    void app.say(describeCleanup(report), { importance: 'essential' });
  });

  const magic = byId<HTMLButtonElement>('btn-magic');
  magic.addEventListener('click', async () => {
    if (app.scene.size === 0) {
      app.earcon('blocked');
      void app.say('Draw something first.', { importance: 'essential' });
      return;
    }
    magic.disabled = true;
    magic.textContent = 'Working its magic…';
    void app.say('Cleaning up and choosing a style…', { importance: 'essential' });
    try {
      const { shapes, report } = cleanUp(app.scene.all);
      if (report.snapped.length + report.smoothed + report.joined.length + report.closed.length > 0) app.scene.replaceAll(shapes);
      const pick = await chooseStyle(app.scene.all);
      setStyle(pick.style, false);
      if (pick.title && pick.title !== 'Untitled') app.setTitle(pick.title);
      app.earcon('beautify');
      const s = ART_STYLES.find((a) => a.id === pick.style)!;
      const cleaned = describeCleanup(report).replace(/ Undo brings back the original\./, '');
      void app.say(`${cleaned} Style: ${s.name}. ${pick.reason} Title: ${pick.title}.`, { importance: 'essential' });
    } finally {
      magic.disabled = false;
      magic.textContent = 'Surprise me: AI picks a style and title';
    }
  });
}

/** A spoken, played tour of every sound in the app, so they are easy to learn. */
export function mountSoundGuide(app: App): void {
  const btn = byId<HTMLButtonElement>('btn-sound-guide');
  const families: { id: EarconId; text: string; then?: EarconId[] }[] = [
    { id: 'explore-on', text: 'Marimba: drawing tools. Rising means on.' },
    { id: 'explore-off', text: 'Falling means off.' },
    { id: 'tool-pen', text: 'Each tool is one note, climbing from pen to select.', then: ['tool-line', 'tool-rect', 'tool-circle', 'tool-fill', 'tool-eraser', 'tool-select'] },
    { id: 'undo', text: 'Wood block: undo.' },
    { id: 'redo', text: 'and redo.' },
    { id: 'save', text: 'Harp: saving, opening and exporting. An arpeggio means done.' },
    { id: 'ask', text: 'Glockenspiel: AI and magic.' },
    { id: 'play', text: 'Kalimba: shape actions.' },
    { id: 'dialog-open', text: 'Steel drum: help, settings and closing.' },
    { id: 'blocked', text: 'Tom drum: nothing to do.' },
  ];
  let running = false;
  btn.addEventListener('click', async () => {
    if (running) {
      running = false;
      app.speaker.stop();
      return;
    }
    running = true;
    btn.textContent = 'Stop the sound guide';
    for (const f of families) {
      if (!running) break;
      await app.say(f.text, { importance: 'essential', interrupt: false });
      if (!running) break;
      app.earcon(f.id);
      for (const next of f.then ?? []) {
        await new Promise((r) => setTimeout(r, 380));
        if (running) app.earcon(next);
      }
      await new Promise((r) => setTimeout(r, 900));
    }
    for (const c of COLOR_IDS) {
      if (!running) break;
      await app.say(`${COLORS[c].name}: ${COLORS[c].instrument}.`, { importance: 'essential', interrupt: false });
      if (!running) break;
      app.audio.previewColor(c);
      await new Promise((r) => setTimeout(r, 800));
    }
    running = false;
    btn.textContent = 'Play the sound guide';
  });

  byId('sound-families').replaceChildren(
    ...EARCON_FAMILIES.map((f) => h('li', {}, h('strong', {}, f.instrument), `: ${f.meaning}`)),
    h('li', {}, h('strong', {}, 'Colours'), `: ${COLOR_IDS.map((c) => `${COLORS[c].name} ${COLORS[c].instrument}`).join(', ')}`),
  );
}
