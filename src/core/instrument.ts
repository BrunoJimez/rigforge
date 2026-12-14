import type { EngineKind, PadConfig, SampleZone } from '../types';

export interface Instrument {
  readonly engine: EngineKind;
  readonly output: GainNode;
  noteOn(midi: number, velocity: number, when?: number): void;
  noteOff(midi: number, when?: number): void;
  allNotesOff(when?: number): void;
  setPitchBend(semitones: number): void;
  setModWheel(value: number): void;
  setMacro(index: number, value: number): void;
  setVolume(value: number): void;
  /** Hot-swap a drum pad without rebuilding the whole instrument. */
  updatePad?(pad: PadConfig): void;
  /** Hot-swap a sampler zone without rebuilding the whole instrument. */
  updateZone?(zone: SampleZone): void;
  dispose(): void;
  activeVoices(): number;
}

export function makeNoiseBuffer(ctx: AudioContext, seconds = 2) {
  const frames = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(2, frames, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    let last = 0;
    for (let i = 0; i < frames; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.15 + white * 0.85;
      data[i] = last;
    }
  }
  return buffer;
}

export function makeDriveCurve(amount: number) {
  const samples = 2048;
  const curve = new Float32Array(samples);
  const k = Math.max(0.001, amount) * 80;
  for (let i = 0; i < samples; i++) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * (1 + k)) / Math.tanh(1 + k);
  }
  return curve;
}

export function makeImpulse(ctx: AudioContext, seconds = 2.8) {
  const frames = Math.floor(ctx.sampleRate * seconds);
  const impulse = ctx.createBuffer(2, frames, ctx.sampleRate);
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel);
    for (let i = 0; i < frames; i++) {
      const t = i / frames;
      const early = i < ctx.sampleRate * 0.08 ? (Math.random() * 2 - 1) * 0.55 : 0;
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 3.1) * 0.7 + early;
    }
  }
  return impulse;
}
