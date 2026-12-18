import { listEntry } from '../core/describe.ts';
import type { Shape } from '../core/types.ts';
import { h } from './dom.ts';

export type ShapeAction = 'play' | 'rename' | 'recolor' | 'move' | 'delete' | 'duplicate' | 'front' | 'back';

export interface ShapeListHost {
  shapes(): readonly Shape[];
  selectedId(): string | null;
  select(id: string | null, opts?: { speak?: boolean; fromList?: boolean }): void;
  act(action: ShapeAction, id: string): void;
  keyboardShortcut(e: KeyboardEvent): boolean;
}

/**
 * The screen-reader layer: every shape as a listbox option with a roving
 * tabindex. Arrow keys move, Enter plays, and letter keys act on the shape.
 * The same actions are available as buttons for touch users.
 */
export class ShapeList {
  constructor(
    private readonly list: HTMLUListElement,
    private readonly empty: HTMLElement,
    private readonly count: HTMLElement,
    private readonly actions: HTMLElement,
    private readonly host: ShapeListHost,
  ) {
    list.addEventListener('keydown', (e) => this.onKey(e));
    // Tabbing into the list selects the focused shape, so arrows and commands act on what is heard.
    list.addEventListener('focusin', (e) => {
      const id = (e.target as HTMLElement).dataset.id;
      if (id && id !== this.host.selectedId()) this.host.select(id, { speak: true, fromList: true });
    });
    list.addEventListener('click', (e) => {
      const li = (e.target as HTMLElement).closest<HTMLLIElement>('[data-id]');
      if (!li?.dataset.id) return;
      const id = li.dataset.id;
      if (id === this.host.selectedId()) this.host.act('play', id);
      else this.host.select(id, { speak: true });
      li.focus();
    });
    actions.addEventListener('click', (e) => {
      const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-act]');
      const id = this.host.selectedId();
      if (btn && id) this.host.act(btn.dataset.act as ShapeAction, id);
    });
  }

  private renderedKey = '';

  render(): void {
    const shapes = this.host.shapes();
    const sel = this.host.selectedId();
    const key = shapes.map((s, i) => `${s.id}|${listEntry(s, i)}`).join('\n');
    const hasSel = !!sel && shapes.some((s) => s.id === sel);
    for (const b of this.actions.querySelectorAll('button')) b.disabled = !hasSel;
    if (key === this.renderedKey) {
      // Same shapes: only move the selection, keeping DOM nodes (and focus) stable.
      this.list.querySelectorAll<HTMLElement>('[role="option"]').forEach((li, i) => {
        const selected = li.dataset.id === sel;
        li.setAttribute('aria-selected', String(selected));
        li.tabIndex = selected || (!sel && i === 0) ? 0 : -1;
      });
      return;
    }
    this.renderedKey = key;
    const hadFocus = this.list.contains(document.activeElement);
    const items = shapes.map((s, i) => {
      const selected = s.id === sel;
      return h('li', {
        role: 'option',
        class: 'shape-item',
        id: `opt-${s.id}`,
        'data-id': s.id,
        'aria-selected': String(selected),
        tabindex: selected || (!sel && i === 0) ? '0' : '-1',
      }, listEntry(s, i));
    });
    this.list.replaceChildren(...items);
    this.empty.hidden = shapes.length > 0;
    this.count.textContent = `(${shapes.length})`;
    if (hadFocus) this.focusSelected();
  }

  focusSelected(): void {
    const sel = this.host.selectedId();
    const el = (sel && this.list.querySelector<HTMLElement>(`[data-id="${CSS.escape(sel)}"]`)) || this.list.querySelector<HTMLElement>('[role="option"]');
    el?.focus();
  }

  private onKey(e: KeyboardEvent): void {
    const shapes = this.host.shapes();
    if (shapes.length === 0) return;
    const sel = this.host.selectedId();
    let index = Math.max(0, shapes.findIndex((s) => s.id === sel));
    const id = shapes[index]?.id;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    switch (e.key) {
      case 'ArrowDown':
        index = Math.min(shapes.length - 1, index + 1);
        break;
      case 'ArrowUp':
        index = Math.max(0, index - 1);
        break;
      case 'Home':
        index = 0;
        break;
      case 'End':
        index = shapes.length - 1;
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (id) this.host.act('play', id);
        return;
      case 'Delete':
      case 'Backspace':
        e.preventDefault();
        if (id) this.host.act('delete', id);
        return;
      case 'l':
      case 'L':
        e.preventDefault();
        if (id) this.host.act('rename', id);
        return;
      case 'c':
      case 'C':
        e.preventDefault();
        if (id) this.host.act('recolor', id);
        return;
      case 'm':
      case 'M':
        e.preventDefault();
        if (id) this.host.act('move', id);
        return;
      case 'd':
      case 'D':
        e.preventDefault();
        if (id) this.host.act('duplicate', id);
        return;
      case 'f':
      case 'F':
        e.preventDefault();
        if (id) this.host.act('front', id);
        return;
      case 'b':
      case 'B':
        e.preventDefault();
        if (id) this.host.act('back', id);
        return;
      default:
        if (this.host.keyboardShortcut(e)) e.preventDefault();
        return;
    }
    e.preventDefault();
    this.host.select(shapes[index].id, { speak: true, fromList: true });
    this.focusSelected();
  }
}
