import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import './styles.css';
import { App } from './app.ts';
import { summarizeScene } from './core/describe.ts';
import type { InteractionProfile } from './core/types.ts';
import { byId } from './ui/dom.ts';
import { isEarconId } from './audio/earcons.ts';
import { mountAssistantPanel } from './ui/assistantPanel.ts';
import { checkSharedHash, mountCommunity } from './ui/communityPanel.ts';
import { mountGuess, mountMakeCool, mountSoundGuide } from './ui/creativePanels.ts';
import { setDialogSound } from './ui/dialogs.ts';
import { LessonController } from './ui/lessonPanel.ts';
import { Onboarding, TUTORIAL_LINES } from './ui/onboarding.ts';
import { mountAskPanel, mountExport, mountGallery, mountHelp, mountSettings, refreshAiStatus } from './ui/panels.ts';

const app = new App();
app.mount();

const onboarding = new Onboarding(app);
const lessons = new LessonController(app);
mountAskPanel(app);
mountAssistantPanel(app, lessons);
mountSettings(app, () => onboarding.start());
mountGallery(app);
mountExport(app);
mountCommunity(app);
mountHelp();
mountGuess(app);
mountMakeCool(app);
mountSoundGuide(app);

// Every element with data-earcon plays its instrument confirmation when pressed.
document.addEventListener(
  'click',
  (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-earcon]');
    const id = el?.dataset.earcon;
    if (id && isEarconId(id) && !(el as HTMLButtonElement).disabled) app.earcon(id);
  },
  { capture: true },
);
setDialogSound((kind) => app.earcon(kind === 'open' ? 'dialog-open' : 'dialog-close'));

// The Kokoro voice loads on the local server; start using it as soon as it is ready,
// and pre-generate the tutorial and fixed vocabulary so they play without delay.
void app.voice.init().then((status) => {
  if (status.ready) app.prefetchVocabulary(app.settings.current.onboarded ? [] : TUTORIAL_LINES);
});

// ---------------------------------------------------------------------------
// Welcome screen & shared link boot
// ---------------------------------------------------------------------------

const welcome = byId('welcome');
const appShell = byId('app');
const srBox = byId<HTMLInputElement>('welcome-sr');
srBox.checked = app.settings.current.speechOutput === 'screenreader';
srBox.addEventListener('change', () => app.settings.set({ speechOutput: srBox.checked ? 'screenreader' : 'app' }));

for (const radio of document.querySelectorAll<HTMLInputElement>('input[name="welcomeProfile"]')) {
  radio.checked = radio.value === app.settings.current.profile;
  radio.addEventListener('change', () => {
    if (radio.checked) app.settings.set({ profile: radio.value as InteractionProfile });
  });
}

void checkSharedHash(app).then((loaded) => {
  if (loaded) {
    welcome.hidden = true;
    appShell.hidden = false;
    byId('canvas').focus();
  }
});

byId('start').addEventListener('click', () => {
  app.audio.resume();
  app.audio.warmUp();
  app.earcon('success');
  welcome.hidden = true;
  appShell.hidden = false;
  const canvas = byId('canvas');
  canvas.focus();
  if (!app.settings.current.onboarded) {
    onboarding.start();
  } else {
    const n = app.scene.size;
    app.say(
      n > 0 ? `Welcome back. Your drawing is restored: ${summarizeScene(app.scene.all)} Draw mode.` : 'Draw mode. The canvas is empty. Start drawing.',
      { importance: 'essential' },
    );
  }
});

void refreshAiStatus();

// ---------------------------------------------------------------------------
// Offline support. Only in production builds, so development never serves stale files.
// ---------------------------------------------------------------------------

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => {
      /* offline support is a bonus; the app works without it */
    });
  });
}

// Expose for e2e tests and debugging.
declare global {
  interface Window {
    soundbrush?: App;
  }
}
window.soundbrush = app;
void lessons;
