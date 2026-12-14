export interface GamepadHandlers {
  onAction?: (action: string, pressed: boolean) => void;
  onAxis?: (action: string, value: number) => void;
  onDevices?: (name: string | null) => void;
}

type Binding = string; // "button:0" or "axis:2+"

export const DEFAULT_GAMEPAD_MAP: Record<string, Binding> = {
  pad1: 'button:0',
  pad2: 'button:1',
  pad3: 'button:2',
  pad4: 'button:3',
  octaveDown: 'button:4',
  octaveUp: 'button:5',
  scenePrev: 'button:6',
  sceneNext: 'button:7',
  panic: 'button:8',
  linkPlay: 'button:9',
  scenePrevAlt: 'button:12',
  sceneNextAlt: 'button:13',
  octaveDownAlt: 'button:14',
  octaveUpAlt: 'button:15',
  pitch: 'axis:0',
  mod: 'axis:1',
  macro1: 'axis:2',
  macro2: 'axis:3',
};

export class GamepadInput {
  mapping: Record<string, Binding> = { ...DEFAULT_GAMEPAD_MAP };
  connectedName: string | null = null;
  axes = [0, 0, 0, 0];
  buttons: boolean[] = [];
  private handlers: GamepadHandlers = {};
  private running = false;
  private raf = 0;
  private lastButtons: boolean[] = [];
  private lastAxes = [0, 0, 0, 0];
  private learnAction: string | null = null;
  private learnHandler: ((binding: string) => void) | null = null;

  setHandlers(handlers: GamepadHandlers) {
    this.handlers = { ...this.handlers, ...handlers };
  }

  start() {
    if (this.running) return;
    this.running = true;
    const loop = () => {
      if (!this.running) return;
      this.poll();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
  }

  learn(action: string, handler: (binding: string) => void) {
    this.learnAction = action;
    this.learnHandler = handler;
  }

  cancelLearn() {
    this.learnAction = null;
    this.learnHandler = null;
  }

  private poll() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let pad: Gamepad | null = null;
    for (const candidate of pads) {
      if (candidate && candidate.connected) {
        pad = candidate;
        break;
      }
    }
    if (!pad) {
      if (this.connectedName) {
        this.connectedName = null;
        this.handlers.onDevices?.(null);
      }
      return;
    }
    if (this.connectedName !== pad.id) {
      this.connectedName = pad.id;
      this.handlers.onDevices?.(pad.id);
    }
    const pressed = pad.buttons.map((button) => button.pressed || button.value > 0.5);
    this.buttons = pressed;
    this.axes = [pad.axes[0] ?? 0, pad.axes[1] ?? 0, pad.axes[2] ?? 0, pad.axes[3] ?? 0];

    if (this.learnAction) {
      for (let i = 0; i < pressed.length; i++) {
        if (pressed[i] && !this.lastButtons[i]) {
          this.mapping[this.learnAction] = `button:${i}`;
          const callback = this.learnHandler;
          const action = this.learnAction;
          this.learnAction = null;
          this.learnHandler = null;
          callback?.(`button:${i}`);
          this.handlers.onAction?.(`learned:${action}:button:${i}`, true);
          this.lastButtons = pressed;
          return;
        }
      }
      for (let i = 0; i < this.axes.length; i++) {
        if (Math.abs(this.axes[i]) > 0.65 && Math.abs(this.lastAxes[i]) <= 0.65) {
          const binding = `axis:${i}${this.axes[i] > 0 ? '+' : '-'}`;
          this.mapping[this.learnAction] = binding;
          const callback = this.learnHandler;
          const action = this.learnAction;
          this.learnAction = null;
          this.learnHandler = null;
          callback?.(binding);
          this.handlers.onAction?.(`learned:${action}:${binding}`, true);
          this.lastButtons = pressed;
          this.lastAxes = [...this.axes];
          return;
        }
      }
    }

    for (const [action, binding] of Object.entries(this.mapping)) {
      if (action === 'pitch' || action === 'mod' || action === 'macro1' || action === 'macro2') continue;
      if (!binding.startsWith('button:')) continue;
      const index = Number(binding.split(':')[1]);
      if (!Number.isFinite(index)) continue;
      const isDown = pressed[index] ?? false;
      const wasDown = this.lastButtons[index] ?? false;
      if (isDown !== wasDown) this.handlers.onAction?.(action, isDown);
    }

    for (const [action, binding] of Object.entries(this.mapping)) {
      if (!binding.startsWith('axis:')) continue;
      const spec = binding.slice(5);
      const axisIndex = Number(spec.replace(/[+-]$/, ''));
      const direction = spec.endsWith('-') ? -1 : 1;
      const raw = (this.axes[axisIndex] ?? 0) * direction;
      const value = Math.max(0, raw);
      const previous = this.lastAxes[axisIndex] ?? 0;
      if (Math.abs(value) > 0.06 || Math.abs(previous) > 0.06) {
        this.handlers.onAxis?.(action, value);
      }
    }

    this.lastButtons = pressed;
    this.lastAxes = [...this.axes];
  }
}
