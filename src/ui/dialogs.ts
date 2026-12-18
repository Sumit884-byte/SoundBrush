import { byId, h } from './dom.ts';

type DialogSound = (kind: 'open' | 'close') => void;
let dialogSound: DialogSound = () => {};
/** Let the app give dialogs their steel-drum open/close earcons. */
export function setDialogSound(fn: DialogSound): void {
  dialogSound = fn;
}

/**
 * Open a native modal <dialog>. Native dialogs give us focus trapping, Escape
 * to close and an inert background for free; we only add focus restoration.
 */
export function openDialog(dialog: HTMLDialogElement, focus?: HTMLElement, opts: { quiet?: boolean } = {}): Promise<string> {
  const previous = document.activeElement as HTMLElement | null;
  if (!opts.quiet) dialogSound('open');
  return new Promise((resolve) => {
    const onClose = () => {
      dialog.removeEventListener('close', onClose);
      // Only a dismissal gets the "close" sound; a chosen action plays its own.
      if (['', 'cancel', 'close'].includes(dialog.returnValue)) dialogSound('close');
      // Restore focus to where the user was, e.g. the canvas, so drawing can continue.
      if (previous && document.contains(previous)) previous.focus();
      resolve(dialog.returnValue);
    };
    dialog.addEventListener('close', onClose);
    dialog.returnValue = '';
    dialog.showModal();
    if (focus) focus.focus();
  });
}

export async function promptText(opts: { title: string; label: string; value?: string; hint?: string }): Promise<string | null> {
  const dialog = byId<HTMLDialogElement>('dlg-text');
  const input = byId<HTMLInputElement>('dlg-text-input');
  byId('dlg-text-title').textContent = opts.title;
  byId('dlg-text-label').textContent = opts.label;
  byId('dlg-text-hint').textContent = opts.hint ?? "Tip: use your keyboard's microphone key to dictate.";
  input.value = opts.value ?? '';
  const result = await openDialog(dialog, input);
  if (result !== 'ok') return null;
  return input.value.trim();
}

export interface Choice<T extends string> {
  value: T;
  label: string;
  /** Optional action when an option receives focus (e.g. preview a colour's sound). */
  onFocus?: () => void;
  current?: boolean;
}

export async function choose<T extends string>(title: string, choices: Choice<T>[], layout: 'grid' | 'list' = 'list'): Promise<T | null> {
  const dialog = byId<HTMLDialogElement>('dlg-choice');
  const box = byId('dlg-choice-options');
  byId('dlg-choice-title').textContent = title;
  box.className = `choice-grid${layout === 'list' ? ' list' : ''}`;
  box.replaceChildren(
    ...choices.map((c) => {
      const b = h('button', { type: 'submit', class: `btn${c.current ? ' btn-primary' : ''}`, value: c.value }, c.label);
      if (c.current) b.setAttribute('aria-current', 'true');
      if (c.onFocus) b.addEventListener('focus', c.onFocus);
      return b;
    }),
  );
  const first = (box.querySelector('[aria-current]') ?? box.firstElementChild) as HTMLElement | null;
  const result = await openDialog(dialog, first ?? undefined);
  return choices.find((c) => c.value === result)?.value ?? null;
}
