import type { ArpConfig } from '../types';

export interface ArpCallbacks {
  noteOn: (midi: number, velocity: number, when: number) => void;
  noteOff: (midi: number, when: number) => void;
}

interface HeldNote {
  midi: number;
  velocity: number;
  order: number;
}

/**
 * Look-ahead arpeggiator. Steps are scheduled ahead on the Web Audio clock,
 * which keeps timing steady even when the UI is busy.
 */
export class Arpeggiator {
  config: ArpConfig = {
    enabled: false,
    rate: 16,
    pattern: 'up',
    octaves: 1,
    gate: 0.55,
    latch: false,
  };
  bpm = 120;
  private held = new Map<number, HeldNote>();
  private physical = new Set<number>();
  private order = 0;
  private nextStepTime = 0;
  private stepIndex = 0;
  private timer: number | null = null;
  private scheduled: { midi: number; off: number }[] = [];
  private callbacks: ArpCallbacks;
  private ctx: AudioContext;
  activeStep = 0;

  constructor(ctx: AudioContext, callbacks: ArpCallbacks) {
    this.ctx = ctx;
    this.callbacks = callbacks;
  }

  setConfig(config: Partial<ArpConfig>) {
    Object.assign(this.config, config);
    if (!this.config.enabled) this.clearScheduled();
  }

  setBpm(bpm: number) {
    this.bpm = Math.max(40, bpm);
  }

  press(midi: number, velocity: number) {
    if (this.config.latch && this.physical.size === 0 && this.held.size > 0) {
      // A new chord after all keys were released replaces the latched chord.
      this.held.clear();
    }
    this.physical.add(midi);
    this.held.set(midi, { midi, velocity, order: this.order++ });
    if (this.config.enabled) this.ensureTimer();
  }

  release(midi: number) {
    this.physical.delete(midi);
    if (!this.config.latch) {
      this.held.delete(midi);
      this.releaseHeld(midi);
    }
    if (!this.held.size) this.cancelTimer();
  }

  releaseAll() {
    for (const note of [...this.held.keys()]) this.releaseHeld(note);
    this.held.clear();
    this.physical.clear();
    this.cancelTimer();
  }

  private releaseHeld(midi: number) {
    const now = this.ctx.currentTime;
    this.callbacks.noteOff(midi, now);
    this.scheduled = this.scheduled.filter((item) => item.midi !== midi);
  }

  private clearScheduled() {
    for (const item of this.scheduled) this.callbacks.noteOff(item.midi, this.ctx.currentTime);
    this.scheduled = [];
  }

  private ensureTimer() {
    if (this.timer || !this.config.enabled) return;
    this.nextStepTime = Math.max(this.nextStepTime, this.ctx.currentTime + 0.04);
    this.timer = window.setInterval(() => this.tick(), 25);
  }

  private cancelTimer() {
    if (this.timer) window.clearInterval(this.timer);
    this.timer = null;
    this.clearScheduled();
  }

  private noteList() {
    const notes = [...this.held.values()];
    if (this.config.pattern === 'order') notes.sort((a, b) => a.order - b.order);
    else notes.sort((a, b) => a.midi - b.midi);
    const expanded: HeldNote[] = [];
    for (let octave = 0; octave < Math.max(1, Math.min(4, this.config.octaves)); octave++) {
      for (const note of notes) expanded.push({ ...note, midi: note.midi + octave * 12 });
    }
    if (this.config.pattern === 'down') expanded.reverse();
    return expanded;
  }

  private tick() {
    if (!this.config.enabled) return;
    if (!this.held.size) {
      this.cancelTimer();
      return;
    }
    const list = this.noteList();
    if (!list.length) return;
    const stepDuration = (60 / this.bpm) * (4 / this.config.rate);
    const horizon = this.ctx.currentTime + 0.12;
    while (this.nextStepTime < horizon) {
      let note: HeldNote;
      if (this.config.pattern === 'random') {
        note = list[Math.floor(Math.random() * list.length)];
      } else if (this.config.pattern === 'updown') {
        const cycle = Math.max(1, list.length * 2 - 2);
        const index = this.stepIndex % cycle;
        note = list[index < list.length ? index : cycle - index];
      } else {
        note = list[this.stepIndex % list.length];
      }
      const gate = Math.max(0.05, Math.min(1, this.config.gate));
      const when = this.nextStepTime;
      this.callbacks.noteOn(note.midi, note.velocity, when);
      const off = when + stepDuration * gate;
      this.scheduled.push({ midi: note.midi, off });
      this.callbacks.noteOff(note.midi, off);
      this.scheduled = this.scheduled.filter((item) => item.off > this.ctx.currentTime);
      this.activeStep = this.stepIndex;
      this.stepIndex++;
      this.nextStepTime += stepDuration;
    }
  }

  activeNotes() {
    return this.scheduled.filter((item) => item.off > this.ctx.currentTime).map((item) => item.midi);
  }
}
