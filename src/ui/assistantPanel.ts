import { askAssistant, critiqueDrawing, type AssistantTurn } from '../ai/client.ts';
import type { App } from '../app.ts';
import type { Lesson } from '../lessons/types.ts';
import { byId, h } from './dom.ts';
import type { LessonController } from './lessonPanel.ts';

/**
 * Conversational AI Drawing Partner: lets artists describe what they want to draw,
 * inspect optional step-by-step plans (loaded only if the user chooses), or ask for
 * non-judgmental compositional coaching at any time.
 */
export function mountAssistantPanel(app: App, lessons: LessonController): void {
  const form = byId<HTMLFormElement>('partner-form');
  const input = byId<HTMLInputElement>('partner-input');
  const sendBtn = byId<HTMLButtonElement>('partner-send');
  const coachBtn = byId<HTMLButtonElement>('partner-coach');
  const loadPlanBtn = byId<HTMLButtonElement>('partner-load-plan');
  const log = byId<HTMLUListElement>('partner-log');

  const history: AssistantTurn[] = [];
  let pendingPlan: { lesson: Lesson; source: 'local-model' | 'cloud-gemini' | 'built-in' } | null = null;
  let controller: AbortController | null = null;

  const appendTurn = (role: 'user' | 'assistant', text: string, meta?: string) => {
    history.push({ role, text });
    const item = h(
      'li',
      { class: `partner-turn partner-${role}` },
      h('strong', {}, role === 'user' ? 'You: ' : 'Partner: '),
      h('span', {}, text),
      ...(meta ? [h('p', { class: 'small' }, meta)] : []),
    );
    log.append(item);
    log.hidden = false;
    log.scrollTop = log.scrollHeight;
  };

  loadPlanBtn.addEventListener('click', () => {
    if (!pendingPlan) return;
    const plan = pendingPlan;
    void lessons.start(plan.lesson, plan.source);
  });

  coachBtn.addEventListener('click', async () => {
    if (controller) {
      controller.abort();
      return;
    }
    controller = new AbortController();
    coachBtn.textContent = 'Reviewing…';
    app.earcon('ask');
    void app.say('Reviewing your drawing…', { importance: 'essential' });
    try {
      const c = await critiqueDrawing(app.scene.all, input.value.trim(), controller.signal);
      const summary = [
        c.observation,
        c.strengths.length ? `What works well: ${c.strengths.join(' ')}` : '',
        c.uncertainty,
        c.suggestions.length ? `Ideas if you want them: ${c.suggestions.join(' ')}` : '',
      ]
        .filter(Boolean)
        .join(' ');
      appendTurn('assistant', summary, c.note || `Coach (${c.source})`);
      app.earcon('answer');
      void app.say(summary, { importance: 'essential' });
    } catch {
      void app.say('Coaching cancelled.', { importance: 'essential' });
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
    const msg = input.value.trim();
    if (!msg) {
      app.say('Type what you want to draw or ask for feedback.', { importance: 'essential' });
      input.focus();
      return;
    }
    input.value = '';
    appendTurn('user', msg);
    controller = new AbortController();
    sendBtn.textContent = 'Thinking…';
    app.earcon('ask');
    try {
      const res = await askAssistant(history.slice(-6), msg, app.scene.all, controller.signal);
      const full = [res.reply, res.suggestionNote].filter(Boolean).join(' ');
      appendTurn('assistant', res.reply, res.suggestionNote);
      if (res.lesson) {
        pendingPlan = { lesson: res.lesson, source: res.source };
        loadPlanBtn.textContent = `Load optional guide: ${res.lesson.title} (${res.lesson.steps.length} steps)`;
        loadPlanBtn.hidden = false;
      } else {
        pendingPlan = null;
        loadPlanBtn.hidden = true;
      }
      app.earcon('answer');
      void app.say(full, { importance: 'essential' });
    } catch {
      void app.say('Cancelled.', { importance: 'essential' });
    } finally {
      controller = null;
      sendBtn.textContent = 'Ask partner';
    }
  });
}
