import {
  aiStatus,
  askAboutDrawing,
  builtInAltText,
  critiqueDrawing,
  listAiModels,
  UserError,
  type AiStatus,
} from '../ai/client';
import type { App } from '../app';
import { demoDrawing } from '../core/demo';
import { summarizeScene, type Focus } from '../core/describe';
import { shapePath } from '../core/render';
import { colorInfo } from '../core/colors';
import type { ArtStyle } from '../core/artStyles';
import type { AiProviderId, Drawing, InteractionProfile, TactilePageSize } from '../core/types';
import { downloadBlob, slugify, svgToPng } from '../export/download';
import { colourSvg, tactileLegendText, tactileSvg } from '../export/svg';
import type { AudioOutputMode, SpeechOutput, VoiceEngine } from '../settings';
import { openDialog, promptText } from './dialogs';
import { byId, h } from './dom';

// ---------------------------------------------------------------------------
// "What does this look like?"
// ---------------------------------------------------------------------------

export function mountAskPanel(app: App): void {
  const form = byId<HTMLFormElement>('ask-form');
  const qField = byId('question-field');
  const qInput = byId<HTMLInputElement>('question');
  const btn = byId<HTMLButtonElement>('ask-btn');
  const coachBtn = document.getElementById('ask-coach-btn') as HTMLButtonElement | null;
  const answer = byId('answer');
  const answerText = byId('answer-text');
  const answerSource = byId('answer-source');
  let controller: AbortController | null = null;

  form.addEventListener('change', () => {
    const focus = new FormData(form).get('focus');
    qField.hidden = focus !== 'question';
    if (focus === 'question') qInput.focus();
  });

  byId('answer-repeat').addEventListener('click', () => {
    if (answerText.textContent) app.say(answerText.textContent, { importance: 'essential' });
  });

  coachBtn?.addEventListener('click', async () => {
    if (controller) {
      controller.abort();
      return;
    }
    controller = new AbortController();
    coachBtn.textContent = 'Coaching…';
    app.earcon('ask');
    app.say('Looking at shapes and balance…', { importance: 'essential' });
    try {
      const c = await critiqueDrawing(app.scene.all, qInput.value.trim(), controller.signal);
      const text = [
        c.observation,
        c.strengths.length ? `What works well: ${c.strengths.join(' ')}` : '',
        c.uncertainty,
        c.suggestions.length ? `Optional ideas: ${c.suggestions.join(' ')}` : '',
      ]
        .filter(Boolean)
        .join(' ');
      answer.hidden = false;
      answerText.textContent = text;
      answerSource.textContent =
        c.source === 'cloud-gemini'
          ? 'Art coaching from Cloud Gemini (opt-in).'
          : c.source === 'local-model'
            ? 'Art coaching from the AI model running on this computer.'
            : `Art coaching from SoundBrush's offline geometry coach. ${c.note ?? ''}`.trim();
      app.earcon('answer');
      app.say(text, { importance: 'essential' });
    } catch {
      app.say('Cancelled.', { importance: 'essential' });
    } finally {
      controller = null;
      coachBtn.textContent = 'Coach my drawing';
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (controller) {
      controller.abort();
      return;
    }
    const focus = (new FormData(form).get('focus') as Focus) ?? 'shape';
    const question = qInput.value.trim();
    if (focus === 'question' && !question) {
      app.say('Please type your question first.', { importance: 'essential' });
      qInput.focus();
      return;
    }
    controller = new AbortController();
    app.earcon('ask');
    form.setAttribute('aria-busy', 'true');
    btn.textContent = 'Thinking… (press again to cancel)';
    app.say('Looking at your drawing…', { importance: 'essential' });
    try {
      const res = await askAboutDrawing(app.scene.all, focus, question, 'describe', controller.signal);
      answer.hidden = false;
      answerText.textContent = res.text;
      answerSource.textContent =
        res.source === 'cloud-gemini'
          ? 'Answer from Cloud Gemini (opt-in).'
          : res.source === 'local-model'
            ? 'Answer from the AI model running on this computer.'
            : `Answer from SoundBrush's built-in describer. ${res.note ?? ''}`.trim();
      app.earcon('answer');
      app.say(res.text, { importance: 'essential' });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') app.say('Cancelled.', { importance: 'essential' });
      else app.say(err instanceof UserError ? err.message : 'Something went wrong. Please try again.', { importance: 'essential' });
    } finally {
      controller = null;
      form.removeAttribute('aria-busy');
      btn.textContent = 'Describe my drawing';
    }
  });
}

export async function refreshAiStatus(): Promise<AiStatus> {
  const status = await aiStatus();
  const text = status.ai
    ? `Local AI ready: ${status.model}. Your drawing never leaves this computer.${status.geminiConfigured ? ' Cloud Gemini is also available in Settings.' : ''}`
    : `Using the built-in describer. ${status.reason ?? ''}${status.geminiConfigured ? ' Cloud Gemini (opt-in) is available in Settings.' : ' For richer local answers, install Ollama and a vision model.'}`;
  byId('ai-status').textContent = text;
  byId('settings-ai').textContent = text;
  return status;
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export function mountSettings(app: App, replayTutorial: () => void): void {
  const dlg = byId<HTMLDialogElement>('dlg-settings');
  const vol = byId<HTMLInputElement>('set-volume');
  const rate = byId<HTMLInputElement>('set-rate');
  const calm = byId<HTMLInputElement>('set-calm');
  const vib = byId<HTMLInputElement>('set-vibration');
  const large = byId<HTMLInputElement>('set-large');
  const list = byId<HTMLInputElement>('set-list');
  const ask = byId<HTMLInputElement>('set-asklabel');
  const earcons = byId<HTMLInputElement>('set-earcons');
  const voiceSelect = byId<HTMLSelectElement>('set-kokoro-voice');
  const voiceStatus = byId('voice-status');
  const form = byId<HTMLFormElement>('settings-form');

  const aiProviderSel = document.getElementById('set-ai-provider') as HTMLSelectElement | null;
  const aiModelSel = document.getElementById('set-ai-model') as HTMLSelectElement | null;
  const aiPrivacy = document.getElementById('set-ai-privacy');

  const refreshModels = async () => {
    const cat = await listAiModels();
    if (!aiModelSel) return;
    const opts = [
      h('option', { value: '' }, `Auto (${cat.defaultModel || 'default'})`),
      ...cat.ollama.map((m) => h('option', { value: m.id }, `${m.id}${m.vision ? ' [vision]' : ''}`)),
      ...cat.gemini.map((g) => h('option', { value: g.id }, g.label)),
    ];
    aiModelSel.replaceChildren(...opts);
    aiModelSel.value = app.settings.current.aiModel;
  };

  const sync = () => {
    const s = app.settings.current;
    vol.value = String(s.volume);
    vol.setAttribute('aria-valuetext', `${Math.round(s.volume * 100)} percent`);
    rate.value = String(s.speechRate);
    rate.setAttribute('aria-valuetext', `${s.speechRate.toFixed(1)} times`);
    calm.checked = s.calm;
    vib.checked = s.vibration;
    large.checked = s.largeUI;
    list.checked = s.showList;
    ask.checked = s.askLabel;
    for (const r of form.querySelectorAll<HTMLInputElement>('input[name="profile"]')) r.checked = r.value === s.profile;
    for (const r of form.querySelectorAll<HTMLInputElement>('input[name="audioOutput"]')) r.checked = r.value === s.audioOutput;
    for (const r of form.querySelectorAll<HTMLInputElement>('input[name="speechOutput"]')) r.checked = r.value === s.speechOutput;
    for (const r of form.querySelectorAll<HTMLInputElement>('input[name="voiceEngine"]')) r.checked = r.value === s.voiceEngine;
    for (const r of form.querySelectorAll<HTMLInputElement>('input[name="tactilePage"]')) r.checked = r.value === s.tactilePageSize;
    if (aiProviderSel) aiProviderSel.value = s.aiProvider;
    if (aiModelSel) aiModelSel.value = s.aiModel;
    if (aiPrivacy) aiPrivacy.hidden = s.aiProvider !== 'gemini';
    earcons.checked = s.earcons;
    voiceSelect.value = s.kokoroVoice;
    voiceSelect.disabled = s.voiceEngine !== 'kokoro';
  };

  const renderVoiceStatus = () => {
    const k = app.voice.info;
    if (k.voices.length && voiceSelect.options.length === 0) {
      voiceSelect.replaceChildren(...k.voices.map((v) => h('option', { value: v.id }, v.name)));
      voiceSelect.value = app.settings.current.kokoroVoice;
    }
    voiceStatus.textContent = k.ready
      ? 'Kokoro natural voice is ready. It runs on this computer.'
      : k.loading
        ? 'Kokoro voice is loading…'
        : `Kokoro voice is unavailable (${k.error ?? 'not set up'}); using the system voice. Run "npm run setup:voice" once to install it.`;
  };
  app.voice.onStatus(renderVoiceStatus);
  renderVoiceStatus();

  earcons.addEventListener('change', () => {
    app.settings.set({ earcons: earcons.checked });
    if (earcons.checked) app.earcon('success');
  });
  voiceSelect.addEventListener('change', () => {
    app.settings.set({ kokoroVoice: voiceSelect.value });
    void app.say('Hello! This is my voice. I will describe your drawings.', { importance: 'essential' });
  });
  byId('btn-test-voice').addEventListener('click', () => void app.say('Hello! This is my voice. I will describe your drawings.', { importance: 'essential' }));

  if (!app.haptics.supported) {
    vib.disabled = true;
    byId('vibration-note').hidden = false;
  }

  vol.addEventListener('input', () => app.settings.set({ volume: Number(vol.value) }));
  vol.addEventListener('change', () => app.audio.previewColor('blue'));
  rate.addEventListener('change', () => {
    app.settings.set({ speechRate: Number(rate.value) });
    app.say(`Speech rate ${Number(rate.value).toFixed(1)}.`, { importance: 'essential' });
  });
  calm.addEventListener('change', () => {
    app.settings.set(calm.checked ? { calm: true, vibration: false } : { calm: false });
    app.say(calm.checked ? 'Calm mode on.' : 'Calm mode off.', { importance: 'essential' });
  });
  vib.addEventListener('change', () => {
    app.settings.set({ vibration: vib.checked });
    if (vib.checked) app.haptics.success();
  });
  large.addEventListener('change', () => app.settings.set({ largeUI: large.checked }));
  list.addEventListener('change', () => app.settings.set({ showList: list.checked }));
  ask.addEventListener('change', () => app.settings.set({ askLabel: ask.checked }));
  aiProviderSel?.addEventListener('change', () => {
    app.settings.set({ aiProvider: aiProviderSel.value as AiProviderId });
  });
  aiModelSel?.addEventListener('change', () => {
    app.settings.set({ aiModel: aiModelSel.value });
  });
  form.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name === 'profile') {
      app.settings.set({ profile: t.value as InteractionProfile });
      const msg =
        t.value === 'silent'
          ? 'Visual and silent drawing profile enabled. Sound muted.'
          : t.value === 'braille'
            ? 'Braille and haptic profile enabled. Compact display active.'
            : 'Audio and tactile drawing profile enabled.';
      app.say(msg, { importance: 'essential' });
    }
    if (t.name === 'audioOutput') app.settings.set({ audioOutput: t.value as AudioOutputMode });
    if (t.name === 'tactilePage') app.settings.set({ tactilePageSize: t.value as TactilePageSize });
    if (t.name === 'speechOutput') app.settings.set({ speechOutput: t.value as SpeechOutput });
    if (t.name === 'voiceEngine') {
      app.settings.set({ voiceEngine: t.value as VoiceEngine });
      void app.say(t.value === 'kokoro' ? 'Natural voice.' : 'System voice.', { importance: 'essential' });
    }
  });
  app.settings.subscribe(sync);

  byId('btn-settings').addEventListener('click', () => {
    sync();
    void refreshAiStatus();
    void refreshModels();
    void openDialog(dlg);
  });
  byId('btn-tutorial').addEventListener('click', () => {
    dlg.close();
    replayTutorial();
  });
}

// ---------------------------------------------------------------------------
// Save & gallery
// ---------------------------------------------------------------------------

function thumbnail(d: Drawing): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 1000 1000');
  svg.setAttribute('class', 'gallery-thumb');
  svg.setAttribute('aria-hidden', 'true');
  for (const s of d.shapes) {
    const p = document.createElementNS(ns, 'path');
    p.setAttribute('d', shapePath(s));
    p.setAttribute('fill', 'none');
    p.setAttribute('stroke', s.customHex ?? colorInfo(s.color).hex);
    p.setAttribute('stroke-width', '24');
    p.setAttribute('stroke-linecap', 'round');
    svg.append(p);
  }
  return svg;
}

export function mountGallery(app: App): void {
  const dlg = byId<HTMLDialogElement>('dlg-gallery');
  const list = byId<HTMLUListElement>('gallery-list');

  const render = () => {
    const drawings = app.gallery.list();
    if (drawings.length === 0) {
      list.replaceChildren(h('li', { class: 'empty' }, 'No saved drawings yet. Use Save to keep one here.'));
      return;
    }
    list.replaceChildren(
      ...drawings.map((d) => {
        const summary = summarizeScene(d.shapes);
        const titleId = `g-${d.id}`;
        const listen = h('button', { type: 'button', class: 'btn', 'aria-describedby': titleId }, 'Listen');
        const open = h('button', { type: 'button', class: 'btn btn-primary', 'aria-describedby': titleId }, 'Open');
        const del = h('button', { type: 'button', class: 'btn btn-danger', 'aria-describedby': titleId }, 'Delete');
        listen.addEventListener('click', () => app.say(`${d.title}. ${summary}`, { importance: 'essential' }));
        open.addEventListener('click', () => {
          app.loadDrawing(d.shapes, d.title, d.id, d.artStyle as ArtStyle | undefined);
          app.earcon('open');
          dlg.close();
          app.say(`Opened ${d.title}. ${summary}`, { importance: 'essential' });
        });
        del.addEventListener('click', () => {
          app.gallery.remove(d.id);
          app.earcon('delete');
          app.say(`Deleted ${d.title} from the gallery.`, { importance: 'essential' });
          render();
          (list.querySelector('button') as HTMLElement | null)?.focus();
        });
        return h(
          'li',
          { class: 'gallery-item' },
          thumbnail(d),
          h(
            'div',
            {},
            h('h3', { id: titleId }, d.title),
            h('p', { class: 'small' }, `${summary} Saved ${new Date(d.updatedAt).toLocaleString()}.`),
            h('div', { class: 'button-row' }, listen, open, del),
          ),
        );
      }),
    );
  };

  byId('btn-gallery').addEventListener('click', () => {
    render();
    app.earcon('gallery');
    void openDialog(dlg, undefined, { quiet: true });
  });

  byId('btn-demo').addEventListener('click', () => {
    app.loadDrawing(demoDrawing(), 'Demo: sun, house and tree');
    app.earcon('open');
    dlg.close();
    app.setMode('explore', false);
    app.say('Demo drawing opened in explore mode: a sun, a house with a roof and door, a tree and the ground. Slide over the canvas to find them.', {
      importance: 'essential',
    });
  });

  byId('btn-save').addEventListener('click', async () => {
    if (app.scene.size === 0) {
      app.say('Nothing to save yet. Draw something first.', { importance: 'essential' });
      return;
    }
    const title = await promptText({ title: 'Save drawing', label: 'Title', value: app.drawingTitle, hint: 'Drawings are saved in this browser only.' });
    if (title === null) return;
    try {
      const d = app.gallery.save(title, app.scene.all, app.drawingId, app.artStyle);
      app.setSaved(d.id, d.title);
      app.earcon('save');
      app.say(`Saved ${d.title}.`, { importance: 'essential' });
    } catch (err) {
      app.say(err instanceof Error ? err.message : 'Could not save.', { importance: 'essential' });
    }
  });
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export function mountExport(app: App): void {
  const dlg = byId<HTMLDialogElement>('dlg-export');
  const alt = byId<HTMLTextAreaElement>('alt-text');
  const preview = byId('tactile-preview');
  const aiBtn = byId<HTMLButtonElement>('btn-alt-ai');

  byId('btn-export').addEventListener('click', () => {
    if (app.scene.size === 0) {
      app.say('Nothing to export yet. Draw something first.', { importance: 'essential' });
      return;
    }
    if (!alt.value.trim()) alt.value = builtInAltText(app.scene.all);
    preview.innerHTML = tactileSvg(app.scene.all, app.drawingTitle || 'My drawing', {
      pageSize: app.settings.current.tactilePageSize,
    });
    app.earcon('export');
    void openDialog(dlg, undefined, { quiet: true });
  });

  aiBtn.addEventListener('click', async () => {
    aiBtn.disabled = true;
    aiBtn.textContent = 'Drafting…';
    app.say('Drafting alt text…', { importance: 'essential' });
    try {
      const res = await askAboutDrawing(app.scene.all, 'shape', '', 'alttext');
      alt.value = res.text;
      app.say(`Alt text: ${res.text}`, { importance: 'essential' });
    } finally {
      aiBtn.disabled = false;
      aiBtn.textContent = 'Draft alt text with AI';
    }
  });

  byId('btn-alt-copy').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(alt.value);
      app.earcon('success');
      app.say('Alt text copied.', { importance: 'essential' });
    } catch {
      alt.select();
      app.say('Could not copy automatically. The text is selected; copy it with your keyboard.', { importance: 'essential' });
    }
  });

  byId('btn-png').addEventListener('click', async () => {
    const title = app.drawingTitle || 'SoundBrush drawing';
    try {
      const png = await svgToPng(colourSvg(app.scene.all, title, alt.value, app.artStyle), 1000);
      app.earcon('download');
      downloadBlob(png, `${slugify(title)}.png`);
      if (alt.value.trim()) downloadBlob(new Blob([alt.value.trim() + '\n'], { type: 'text/plain' }), `${slugify(title)}-alt-text.txt`);
      app.say('PNG downloaded, with its alt text as a text file.', { importance: 'essential' });
    } catch (err) {
      app.say(err instanceof Error ? err.message : 'Could not export the PNG.', { importance: 'essential' });
    }
  });

  byId('btn-tactile').addEventListener('click', () => {
    const title = app.drawingTitle || 'My drawing';
    const svg = tactileSvg(app.scene.all, title, { pageSize: app.settings.current.tactilePageSize });
    downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), `${slugify(title)}-tactile.svg`);
    app.earcon('download');
    app.say('Tactile SVG downloaded. Print it on swell paper or send it to a braille embosser.', { importance: 'essential' });
  });

  document.getElementById('btn-braille-legend')?.addEventListener('click', () => {
    const title = app.drawingTitle || 'My drawing';
    const legend = tactileLegendText(app.scene.all, title);
    downloadBlob(new Blob([legend], { type: 'text/plain' }), `${slugify(title)}-braille-legend.txt`);
    app.earcon('download');
    app.say('Braille legend downloaded as plain text.', { importance: 'essential' });
  });
}

export function mountHelp(): void {
  const dlg = byId<HTMLDialogElement>('dlg-help');
  byId('btn-help').addEventListener('click', () => void openDialog(dlg));
}
