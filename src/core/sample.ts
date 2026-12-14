import type { DrumConfig, PadConfig, SamplerConfig, SampleZone } from '../types';
import { clamp } from '../util';
import type { Instrument } from './instrument';
import type { SampleBank } from './samples';

const reverseCache = new WeakMap<AudioBuffer, AudioBuffer>();

function reversedBuffer(ctx: AudioContext, buffer: AudioBuffer) {
  const cached = reverseCache.get(buffer);
  if (cached) return cached;
  const reversed = ctx.createBuffer(buffer.numberOfChannels, buffer.length, buffer.sampleRate);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const source = buffer.getChannelData(channel);
    const target = reversed.getChannelData(channel);
    for (let i = 0; i < source.length; i++) target[i] = source[source.length - 1 - i];
  }
  reverseCache.set(buffer, reversed);
  return reversed;
}

interface SampleVoiceOptions {
  rate: number;
  gain: number;
  pan: number;
  cutoff: number;
  resonance: number;
  attack: number;
  decay: number;
  release: number;
  start: number;
  end: number;
  loop: boolean;
  reverse: boolean;
  oneShot: boolean;
  choke: number;
  destination: AudioNode;
  onEnd?: (voice: SampleVoice) => void;
}

export class SampleVoice {
  source: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  gain: GainNode;
  panner: StereoPannerNode;
  midi: number;
  choke: number;
  oneShot: boolean;
  baseRate: number;
  active = true;
  private ctx: AudioContext;
  private options: SampleVoiceOptions;
  private startedAt: number;
  private onEnd?: (voice: SampleVoice) => void;

  constructor(ctx: AudioContext, midi: number, buffer: AudioBuffer, options: SampleVoiceOptions, when: number) {
    this.ctx = ctx;
    this.midi = midi;
    this.options = options;
    this.baseRate = options.rate;
    this.choke = options.choke;
    this.oneShot = options.oneShot;
    this.onEnd = options.onEnd;
    this.startedAt = when;
    const useBuffer = options.reverse ? reversedBuffer(ctx, buffer) : buffer;
    const duration = useBuffer.duration;
    let start = clamp(options.start, 0, 0.995) * duration;
    let end = clamp(options.end, 0.005, 1) * duration;
    if (options.reverse) {
      const originalStart = start;
      start = duration - end;
      end = duration - originalStart;
    }
    if (end <= start) end = Math.min(duration, start + 0.03);

    this.source = ctx.createBufferSource();
    this.source.buffer = useBuffer;
    this.source.playbackRate.value = options.rate;
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = clamp(options.cutoff, 40, 19000);
    this.filter.Q.value = clamp(options.resonance, 0, 20);
    this.gain = ctx.createGain();
    this.gain.gain.value = 0.0001;
    this.panner = ctx.createStereoPanner();
    this.panner.pan.value = clamp(options.pan, -1, 1);
    this.source.connect(this.filter).connect(this.gain).connect(this.panner).connect(options.destination);

    if (options.loop) {
      this.source.loop = true;
      this.source.loopStart = start;
      this.source.loopEnd = end;
      this.source.start(when, start);
    } else {
      this.source.start(when, start, Math.max(0.01, end - start));
    }

    const peak = Math.max(0.0001, options.gain);
    const attack = Math.max(0.001, options.attack);
    this.gain.gain.setValueAtTime(0.0001, when);
    this.gain.gain.linearRampToValueAtTime(peak, when + attack);
    if (options.oneShot && !options.loop) {
      const decay = Math.max(attack + 0.02, options.decay);
      this.gain.gain.setTargetAtTime(0.0001, when + attack, Math.max(0.015, (decay - attack) / 3));
    } else {
      this.gain.gain.setValueAtTime(peak, when + attack);
    }

    this.source.onended = () => this.cleanup();
  }

  stop(when = this.ctx.currentTime, releaseOverride?: number) {
    if (!this.active) return;
    const release = Math.max(0.01, releaseOverride ?? this.options.release);
    const start = Math.max(when, this.ctx.currentTime);
    try {
      this.gain.gain.cancelAndHoldAtTime(start);
    } catch {
      this.gain.gain.cancelScheduledValues(start);
    }
    this.gain.gain.linearRampToValueAtTime(0.0001, start + release);
    try {
      this.source.stop(start + release + 0.03);
    } catch {
      /* already stopped */
    }
  }

  setRate(rate: number) {
    if (!this.active) return;
    this.baseRate = rate;
    this.source.playbackRate.setTargetAtTime(Math.max(0.02, rate), this.ctx.currentTime, 0.01);
  }

  private cleanup() {
    if (!this.active) return;
    this.active = false;
    try {
      this.source.disconnect();
      this.filter.disconnect();
      this.gain.disconnect();
      this.panner.disconnect();
    } catch {
      /* noop */
    }
    this.onEnd?.(this);
  }

  /** Used when the instrument is disposed; no envelope, immediate silence. */
  kill() {
    if (!this.active) return;
    try {
      this.source.stop();
    } catch {
      /* noop */
    }
    this.cleanup();
  }
}

export class DrumInstrument implements Instrument {
  readonly engine = 'drums' as const;
  readonly output: GainNode;
  private ctx: AudioContext;
  private config: DrumConfig;
  private bank: SampleBank;
  private pads = new Map<number, PadConfig>();
  private voices: SampleVoice[] = [];
  private macroTune = 0;
  private macroDecay = 1;
  private macroCutoff = 1;
  private macroPan = 0;
  private macroVolume = 1;
  private baseVolume: number;

  constructor(ctx: AudioContext, config: DrumConfig, bank: SampleBank) {
    this.ctx = ctx;
    this.config = { ...config, pads: config.pads.map((pad) => ({ ...pad })) };
    this.bank = bank;
    this.baseVolume = config.volume;
    this.output = ctx.createGain();
    this.output.gain.value = config.volume;
    for (const pad of this.config.pads) this.pads.set(pad.note, pad);
  }

  noteOn(midi: number, velocity: number, when?: number) {
    const pad = this.pads.get(midi);
    if (!pad) return;
    const buffer = this.bank.get(pad.sampleId);
    if (!buffer) return;
    const time = Math.max(this.ctx.currentTime, when ?? this.ctx.currentTime);
    const choke = pad.choke || (pad.sampleId.includes('hat') ? 1 : 0);
    if (choke > 0) {
      for (const voice of this.voices) {
        if (voice.choke === choke && voice.active) voice.stop(time, 0.02);
      }
    }
    if (pad.loop) {
      for (const voice of this.voices) {
        if (voice.midi === midi && voice.active) voice.stop(time, 0.03);
      }
    }
    const tune = pad.tune + this.macroTune;
    const voice = new SampleVoice(
      this.ctx,
      midi,
      buffer,
      {
        rate: Math.pow(2, tune / 12),
        gain: clamp(pad.gain * velocity, 0.0001, 1.5),
        pan: pad.pan + this.macroPan,
        cutoff: clamp(pad.cutoff * this.macroCutoff, 40, 19000),
        resonance: pad.resonance,
        attack: pad.attack,
        decay: Math.max(0.03, pad.decay * this.macroDecay),
        release: pad.release,
        start: pad.start,
        end: pad.end,
        loop: pad.loop,
        reverse: pad.reverse,
        oneShot: !pad.loop,
        choke,
        destination: this.output,
      },
      time,
    );
    this.voices.push(voice);
    voice.source.addEventListener('ended', () => {
      this.voices = this.voices.filter((item) => item !== voice);
    });
  }

  updatePad(pad: PadConfig) {
    const copy = { ...pad };
    this.pads.set(copy.note, copy);
    const index = this.config.pads.findIndex((item) => item.note === copy.note);
    if (index >= 0) this.config.pads[index] = copy;
    else this.config.pads.push(copy);
  }

  noteOff(_midi: number, _when?: number) {
    /* drums are one-shot */
  }

  allNotesOff(when?: number) {
    const time = Math.max(this.ctx.currentTime, when ?? this.ctx.currentTime);
    for (const voice of this.voices) voice.stop(time, 0.03);
  }

  setPitchBend(_semitones: number) {
    /* not meaningful for a drum kit */
  }

  setModWheel(_value: number) {
    /* reserved */
  }

  setMacro(index: number, value: number) {
    const v = clamp(value, 0, 1);
    if (index === 0) this.macroTune = (v - 0.5) * 24;
    else if (index === 1) this.macroDecay = 0.25 + v * 2.5;
    else if (index === 2) this.macroCutoff = 0.25 + v * 3.5;
    else if (index === 3) this.macroPan = (v - 0.5) * 0.6;
    else if (index === 4) {
      this.macroVolume = 0.2 + v * 1.3;
      this.output.gain.setTargetAtTime(clamp(this.baseVolume * this.macroVolume, 0, 1.4), this.ctx.currentTime, 0.04);
    }
  }

  setVolume(value: number) {
    this.baseVolume = clamp(value, 0, 1.5);
    this.output.gain.setTargetAtTime(this.baseVolume * this.macroVolume, this.ctx.currentTime, 0.03);
  }

  activeVoices() {
    return this.voices.filter((voice) => voice.active).length;
  }

  dispose() {
    for (const voice of [...this.voices]) voice.kill();
    this.voices = [];
    this.output.disconnect();
  }
}

export class SamplerInstrument implements Instrument {
  readonly engine = 'sampler' as const;
  readonly output: GainNode;
  private ctx: AudioContext;
  private config: SamplerConfig;
  private bank: SampleBank;
  private voices: SampleVoice[] = [];
  private bend = 0;
  private macroTune = 0;
  private macroStart = 0;
  private macroCutoff = 1;
  private macroAttack = 0;
  private macroRelease = 0;
  private macroPan = 0;
  private baseVolume: number;
  private macroVolume = 1;

  constructor(ctx: AudioContext, config: SamplerConfig, bank: SampleBank) {
    this.ctx = ctx;
    this.config = { ...config, zones: config.zones.map((zone) => ({ ...zone })) };
    this.bank = bank;
    this.baseVolume = config.volume;
    this.output = ctx.createGain();
    this.output.gain.value = config.volume;
  }

  private zoneFor(midi: number): SampleZone | null {
    const zones = this.config.zones.filter((zone) => midi >= zone.low && midi <= zone.high);
    if (!zones.length) return null;
    zones.sort((a, b) => a.high - a.low - (b.high - b.low));
    return zones[0];
  }

  noteOn(midi: number, velocity: number, when?: number) {
    const zone = this.zoneFor(midi);
    if (!zone) return;
    const buffer = this.bank.get(zone.sampleId);
    if (!buffer) return;
    const time = Math.max(this.ctx.currentTime, when ?? this.ctx.currentTime);
    const tune = midi - zone.root + zone.tune + this.macroTune;
    const start = clamp(zone.start + this.macroStart, 0, 0.99);
    const voice = new SampleVoice(
      this.ctx,
      midi,
      buffer,
      {
        rate: Math.pow(2, (tune + this.bend) / 12),
        gain: clamp(zone.gain * velocity, 0.0001, 1.5),
        pan: zone.pan + this.macroPan,
        cutoff: clamp(zone.cutoff * this.macroCutoff, 40, 19000),
        resonance: 0.4,
        attack: Math.max(0.001, zone.attack + this.macroAttack),
        decay: buffer.duration,
        release: Math.max(0.01, zone.release + this.macroRelease),
        start,
        end: zone.end,
        loop: zone.loop,
        reverse: zone.reverse,
        oneShot: false,
        choke: 0,
        destination: this.output,
      },
      time,
    );
    this.voices.push(voice);
    voice.source.addEventListener('ended', () => {
      this.voices = this.voices.filter((item) => item !== voice);
    });
  }

  updateZone(zone: SampleZone) {
    const copy = { ...zone };
    const index = this.config.zones.findIndex((item) => item.id === copy.id);
    if (index >= 0) this.config.zones[index] = copy;
    else this.config.zones.push(copy);
  }

  noteOff(midi: number, when?: number) {
    const time = Math.max(this.ctx.currentTime, when ?? this.ctx.currentTime);
    for (const voice of this.voices) {
      if (voice.midi === midi && voice.active) voice.stop(time);
    }
  }

  allNotesOff(when?: number) {
    const time = Math.max(this.ctx.currentTime, when ?? this.ctx.currentTime);
    for (const voice of this.voices) voice.stop(time, 0.04);
  }

  setPitchBend(semitones: number) {
    this.bend = semitones;
    for (const voice of this.voices) {
      const zone = this.zoneFor(voice.midi);
      if (!zone) continue;
      const tune = voice.midi - zone.root + zone.tune + this.macroTune;
      voice.setRate(Math.pow(2, (tune + this.bend) / 12));
    }
  }

  setModWheel(_value: number) {
    /* reserved */
  }

  setMacro(index: number, value: number) {
    const v = clamp(value, 0, 1);
    if (index === 0) this.macroTune = (v - 0.5) * 24;
    else if (index === 1) this.macroStart = v * 0.35;
    else if (index === 2) this.macroCutoff = 0.2 + v * 4;
    else if (index === 3) this.macroAttack = v * 0.4;
    else if (index === 4) this.macroRelease = v * 1.2;
    else if (index === 5) this.macroPan = (v - 0.5) * 0.8;
    else if (index === 7) {
      this.macroVolume = 0.2 + v * 1.3;
      this.output.gain.setTargetAtTime(clamp(this.baseVolume * this.macroVolume, 0, 1.4), this.ctx.currentTime, 0.03);
    }
  }

  setVolume(value: number) {
    this.baseVolume = clamp(value, 0, 1.5);
    this.output.gain.setTargetAtTime(this.baseVolume * this.macroVolume, this.ctx.currentTime, 0.03);
  }

  activeVoices() {
    return this.voices.filter((voice) => voice.active).length;
  }

  dispose() {
    for (const voice of [...this.voices]) voice.kill();
    this.voices = [];
    this.output.disconnect();
  }
}
