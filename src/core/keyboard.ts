import type { NoteSource } from './performance';

/** Two full octaves plus a few extra keys, mapped by physical key position. */
export const KEY_MAP: Record<string, number> = {
  KeyZ: 0,
  KeyS: 1,
  KeyX: 2,
  KeyD: 3,
  KeyC: 4,
  KeyV: 5,
  KeyG: 6,
  KeyB: 7,
  KeyH: 8,
  KeyN: 9,
  KeyJ: 10,
  KeyM: 11,
  Comma: 12,
  KeyL: 13,
  Period: 14,
  Semicolon: 15,
  Slash: 16,

  KeyQ: 12,
  Digit2: 13,
  KeyW: 14,
  Digit3: 15,
  KeyE: 16,
  KeyR: 17,
  Digit5: 18,
  KeyT: 19,
  Digit6: 20,
  KeyY: 21,
  Digit7: 22,
  KeyU: 23,
  KeyI: 24,
  Digit9: 25,
  KeyO: 26,
  Digit0: 27,
  KeyP: 28,
  BracketLeft: 29,
  Equal: 30,
  BracketRight: 31,
};

export const KEY_ROWS: Array<Array<{ code: string; offset: number; label: string }>> = [
  [
    { code: 'KeyZ', offset: 0, label: 'Z' },
    { code: 'KeyS', offset: 1, label: 'S' },
    { code: 'KeyX', offset: 2, label: 'X' },
    { code: 'KeyD', offset: 3, label: 'D' },
    { code: 'KeyC', offset: 4, label: 'C' },
    { code: 'KeyV', offset: 5, label: 'V' },
    { code: 'KeyG', offset: 6, label: 'G' },
    { code: 'KeyB', offset: 7, label: 'B' },
    { code: 'KeyH', offset: 8, label: 'H' },
    { code: 'KeyN', offset: 9, label: 'N' },
    { code: 'KeyJ', offset: 10, label: 'J' },
    { code: 'KeyM', offset: 11, label: 'M' },
    { code: 'Comma', offset: 12, label: ',' },
    { code: 'KeyL', offset: 13, label: 'L' },
    { code: 'Period', offset: 14, label: '.' },
    { code: 'Semicolon', offset: 15, label: ';' },
    { code: 'Slash', offset: 16, label: '/' },
  ],
  [
    { code: 'KeyQ', offset: 12, label: 'Q' },
    { code: 'Digit2', offset: 13, label: '2' },
    { code: 'KeyW', offset: 14, label: 'W' },
    { code: 'Digit3', offset: 15, label: '3' },
    { code: 'KeyE', offset: 16, label: 'E' },
    { code: 'KeyR', offset: 17, label: 'R' },
    { code: 'Digit5', offset: 18, label: '5' },
    { code: 'KeyT', offset: 19, label: 'T' },
    { code: 'Digit6', offset: 20, label: '6' },
    { code: 'KeyY', offset: 21, label: 'Y' },
    { code: 'Digit7', offset: 22, label: '7' },
    { code: 'KeyU', offset: 23, label: 'U' },
    { code: 'KeyI', offset: 24, label: 'I' },
    { code: 'Digit9', offset: 25, label: '9' },
    { code: 'KeyO', offset: 26, label: 'O' },
    { code: 'Digit0', offset: 27, label: '0' },
    { code: 'KeyP', offset: 28, label: 'P' },
    { code: 'BracketLeft', offset: 29, label: '[' },
    { code: 'Equal', offset: 30, label: '=' },
    { code: 'BracketRight', offset: 31, label: ']' },
  ],
];

export interface KeyboardHandlers {
  noteOn: (midi: number, velocity: number) => void;
  noteOff: (midi: number) => void;
  octave: (delta: number) => void;
  patch: (delta: number) => void;
  hold: () => void;
  panic: () => void;
  view: (index: number) => void;
  settings: () => void;
}

/**
 * Computer keyboard player. Keys are tracked by physical code so the same
 * piano layout works on ABNT2, US and other layouts.
 */
export class QwertyInput {
  baseMidi = 48;
  velocity = 0.82;
  private handlers: KeyboardHandlers;
  private down = new Set<string>();
  private enabled = true;

  constructor(handlers: KeyboardHandlers) {
    this.handlers = handlers;
  }

  setBase(midi: number) {
    this.baseMidi = midi;
  }

  setVelocity(value: number) {
    this.velocity = value;
  }

  setEnabled(value: boolean) {
    this.enabled = value;
    if (!value) this.releaseAll();
  }

  private isEditable(target: EventTarget | null) {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
  }

  keydown = (event: KeyboardEvent) => {
    if (!this.enabled) return;
    if (this.isEditable(event.target)) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const code = event.code;
    if (event.repeat) {
      if (KEY_MAP[code] != null) event.preventDefault();
      return;
    }
    if (event.code === 'Space') {
      event.preventDefault();
      this.handlers.hold();
      return;
    }
    if (event.code === 'Escape') {
      event.preventDefault();
      this.handlers.panic();
      return;
    }
    if (event.code === 'ArrowLeft') {
      event.preventDefault();
      this.handlers.octave(-1);
      return;
    }
    if (event.code === 'ArrowRight') {
      event.preventDefault();
      this.handlers.octave(1);
      return;
    }
    if (event.code === 'ArrowUp') {
      event.preventDefault();
      this.handlers.patch(1);
      return;
    }
    if (event.code === 'ArrowDown') {
      event.preventDefault();
      this.handlers.patch(-1);
      return;
    }
    if (/^F[1-6]$/.test(event.code)) {
      event.preventDefault();
      this.handlers.view(Number(event.code.slice(1)) - 1);
      return;
    }
    if (event.code === 'F9') {
      event.preventDefault();
      this.handlers.settings();
      return;
    }
    const offset = KEY_MAP[code];
    if (offset == null) return;
    event.preventDefault();
    if (this.down.has(code)) return;
    this.down.add(code);
    const accent = event.shiftKey ? 1 : this.velocity;
    this.handlers.noteOn(this.baseMidi + offset, accent);
  };

  keyup = (event: KeyboardEvent) => {
    if (this.isEditable(event.target)) return;
    const offset = KEY_MAP[event.code];
    if (offset == null) return;
    event.preventDefault();
    if (!this.down.has(event.code)) return;
    this.down.delete(event.code);
    this.handlers.noteOff(this.baseMidi + offset);
  };

  releaseAll() {
    for (const code of this.down) {
      const offset = KEY_MAP[code];
      if (offset != null) this.handlers.noteOff(this.baseMidi + offset);
    }
    this.down.clear();
  }

  attach(target: Window = window) {
    target.addEventListener('keydown', this.keydown as EventListener);
    target.addEventListener('keyup', this.keyup as EventListener);
    target.addEventListener('blur', this.releaseAll);
  }

  detach(target: Window = window) {
    target.removeEventListener('keydown', this.keydown as EventListener);
    target.removeEventListener('keyup', this.keyup as EventListener);
    target.removeEventListener('blur', this.releaseAll);
  }
}

export function midiForOffset(offset: number, octave: number) {
  return (octave + 1) * 12 + offset;
}

export function sourceForMouse(): NoteSource {
  return 'mouse';
}
