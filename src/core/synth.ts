import type { Envelope, FMConfig, SynthConfig } from '../types';
import { clamp, midiToFreq } from '../util';
import { makeDriveCurve, makeNoiseBuffer, type Instrument } from './instrument';

function nowOr(when: number | undefined, ctx: AudioContext) {
  return Math.max(ctx.currentTime, when ?? ctx.currentTime);
}

function scheduleAttack(param: AudioParam, when: number, attack: number, peak: number) {
  const end = when + Math.max(0.0015, attack);
  param.setValueAtTime(0.0001, when);
  param.linearRampToValueAtTime(peak, end);
  return end;
}

function scheduleRelease(param: AudioParam, when: number, release: number, ctx: AudioContext) {
  const start = Math.max(when, ctx.currentTime);
  try {
    param.cancelAndHoldAtTime(start);
  } catch {
    param.cancelScheduledValues(start);
  }
  param.linearRampToValueAtTime(0.0001, start + Math.max(0.015, release));
}

function makeChorus(ctx: AudioContext, amount: number) {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const dry = ctx.createGain();
  const wet = ctx.createGain();
  const delay = ctx.createDelay(0.08);
  const lfo = ctx.createOscillator();
  const depth = ctx.createGain();
  delay.delayTime.value = 0.019;
  lfo.frequency.value = 0.53;
  depth.gain.value = 0.0035;
  lfo.connect(depth).connect(delay.delayTime);
  input.connect(dry).connect(output);
  input.connect(delay).connect(wet).connect(output);
  dry.gain.value = 1;
  wet.gain.value = 0.32 * amount;
  lfo.start();
  return {
    input,
    output,
    setAmount(value: number) {
      wet.gain.setTargetAtTime(0.38 * clamp(value, 0, 1), ctx.currentTime, 0.04);
    },
    dispose() {
      try {
        lfo.stop();
      } catch {
        /* noop */
      }
      input.disconnect();
      output.disconnect();
      dry.disconnect();
      wet.disconnect();
      delay.disconnect();
      lfo.disconnect();
      depth.disconnect();
    },
  };
}

function makeTremolo(ctx: AudioContext, amount: number, rate: number) {
  const input = ctx.createGain();
  const output = ctx.createGain();
  const gain = ctx.createGain();
  const lfo = ctx.createOscillator();
  const depth = ctx.createGain();
  lfo.type = 'sine';
  lfo.frequency.value = rate;
  gain.gain.value = 1 - amount * 0.5;
  depth.gain.value = amount * 0.5;
  lfo.connect(depth).connect(gain.gain);
  input.connect(gain).connect(output);
  lfo.start();
  return {
    input,
    output,
    setAmount(value: number) {
      const a = clamp(value, 0, 1);
      gain.gain.setTargetAtTime(1 - a * 0.5, ctx.currentTime, 0.03);
      depth.gain.setTargetAtTime(a * 0.5, ctx.currentTime, 0.03);
    },
    dispose() {
      try {
        lfo.stop();
      } catch {
        /* noop */
      }
      input.disconnect();
      output.disconnect();
      gain.disconnect();
      lfo.disconnect();
      depth.disconnect();
    },
  };
}

interface SynthVoice {
  midi: number;
  startedAt: number;
  released: boolean;
  dead: boolean;
  amp: GainNode;
  filter: BiquadFilterNode;
  panner: StereoPannerNode;
  tremolo: GainNode;
  oscs: OscillatorNode[];
  oscDetunes: number[];
  subOsc: OscillatorNode | null;
  lfo: OscillatorNode;
  lfoPitch: GainNode;
  lfoFilter: GainNode;
  lfoAmp: GainNode;
  noise: AudioBufferSourceNode | null;
  cleanupTimer: number | null;
}

export class SubtractiveInstrument implements Instrument {
  readonly engine = 'subtractive' as const;
  readonly output: GainNode;
  private ctx: AudioContext;
  private patch: SynthConfig;
  private input: GainNode;
  private drive: WaveShaperNode;
  private driveComp: GainNode;
  private chorus: ReturnType<typeof makeChorus>;
  private tremolo: ReturnType<typeof makeTremolo>;
  private noiseBuffer: AudioBuffer;
  private voices: SynthVoice[] = [];
  private bend = 0;
  private modWheel = 0;
  private lastMidi: number | null = null;
  private volume: number;

  constructor(ctx: AudioContext, patch: SynthConfig) {
    this.ctx = ctx;
    this.patch = { ...patch, oscillators: patch.oscillators.map((o) => ({ ...o })), ampEnv: { ...patch.ampEnv }, filterEnv: { ...patch.filterEnv } };
    this.volume = patch.volume;
    this.output = ctx.createGain();
    this.output.gain.value = patch.volume;
    this.input = ctx.createGain();
    this.drive = ctx.createWaveShaper();
    this.drive.curve = makeDriveCurve(patch.drive);
    this.drive.oversample = '2x';
    this.driveComp = ctx.createGain();
    this.driveComp.gain.value = 1 / (1 + patch.drive * 0.55);
    this.chorus = makeChorus(ctx, patch.chorus);
    this.tremolo = makeTremolo(ctx, 0, patch.lfoRate);
    this.input.connect(this.drive).connect(this.driveComp).connect(this.chorus.input);
    this.chorus.output.connect(this.tremolo.input);
    this.tremolo.output.connect(this.output);
    this.noiseBuffer = makeNoiseBuffer(ctx);
  }

  private keyCutoff(midi: number) {
    return clamp(this.patch.cutoff * Math.pow(2, ((midi - 60) / 12) * this.patch.keytrack), 25, 18500);
  }

  private createVoice(midi: number, velocity: number, when: number) {
    if (this.patch.mono) {
      for (const voice of this.voices) {
        if (!voice.released) this.releaseVoice(voice, when, 0.04);
      }
    }
    while (this.voices.filter((v) => !v.released).length >= (this.patch.mono ? 1 : 20)) {
      const victim = this.voices.find((v) => !v.released);
      if (!victim) break;
      this.releaseVoice(victim, when, 0.025);
    }

    const amp = this.ctx.createGain();
    amp.gain.value = 0.0001;
    const filter = this.ctx.createBiquadFilter();
    filter.type = this.patch.filterType;
    filter.frequency.value = this.keyCutoff(midi);
    filter.Q.value = this.patch.resonance;
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = clamp(Math.sin(midi * 1.7) * this.patch.spread * 0.45, -0.9, 0.9);
    const tremolo = this.ctx.createGain();
    tremolo.gain.value = 1 - this.patch.lfoAmp * 0.5;

    filter.connect(amp).connect(tremolo).connect(panner).connect(this.input);

    const baseFreq = midiToFreq(midi);
    const startFreq = this.patch.glide > 0 && this.lastMidi != null ? midiToFreq(this.lastMidi) : baseFreq;
    const oscs: OscillatorNode[] = [];
    const oscDetunes: number[] = [];
    const unison = clamp(Math.round(this.patch.unison), 1, 4);
    const layerScale = 1 / Math.sqrt(unison);

    for (const layer of this.patch.oscillators) {
      for (let u = 0; u < unison; u++) {
        const osc = this.ctx.createOscillator();
        osc.type = layer.wave;
        const spread = unison > 1 ? (u / (unison - 1) - 0.5) * 2 * this.patch.spread * 22 : 0;
        const detune = layer.detune + spread + this.bend * 100;
        osc.detune.value = detune;
        const level = Math.max(0.0001, layer.level * layerScale);
        const gain = this.ctx.createGain();
        gain.gain.value = level;
        const target = baseFreq * Math.pow(2, layer.octave) * Math.pow(2, this.bend / 12);
        const from = startFreq * Math.pow(2, layer.octave) * Math.pow(2, this.bend / 12);
        osc.frequency.setValueAtTime(Math.max(8, from), when);
        if (this.patch.glide > 0 && Math.abs(from - target) > 0.5) {
          osc.frequency.exponentialRampToValueAtTime(Math.max(8, target), when + this.patch.glide);
        }
        osc.connect(gain).connect(filter);
        osc.start(when);
        oscs.push(osc);
        oscDetunes.push(detune);
      }
    }

    // Sub oscillator.
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.value = baseFreq * Math.pow(2, this.patch.subOctave) * Math.pow(2, this.bend / 12);
    const subGain = this.ctx.createGain();
    subGain.gain.value = this.patch.subLevel;
    sub.connect(subGain).connect(filter);
    sub.start(when);
    oscs.push(sub);
    oscDetunes.push(0);

    let noise: AudioBufferSourceNode | null = null;
    if (this.patch.noiseLevel > 0.001) {
      noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      noise.loop = true;
      const noiseGain = this.ctx.createGain();
      noiseGain.gain.value = this.patch.noiseLevel * 0.22;
      noise.connect(noiseGain).connect(filter);
      noise.start(when);
    }

    const lfo = this.ctx.createOscillator();
    lfo.type = this.patch.lfoShape;
    lfo.frequency.value = this.patch.lfoRate;
    const lfoPitch = this.ctx.createGain();
    lfoPitch.gain.value = (this.patch.lfoPitch + this.modWheel * 0.28) * 100;
    const lfoFilter = this.ctx.createGain();
    lfoFilter.gain.value = this.patch.lfoFilter * 1200;
    const lfoAmp = this.ctx.createGain();
    lfoAmp.gain.value = this.patch.lfoAmp * 0.5;
    lfo.connect(lfoPitch);
    lfo.connect(lfoFilter).connect(filter.detune);
    lfo.connect(lfoAmp).connect(tremolo.gain);
    for (const osc of oscs) lfoPitch.connect(osc.detune);
    lfo.start(when);

    const attackEnd = scheduleAttack(amp.gain, when, this.patch.ampEnv.attack, velocity * 0.26);
    amp.gain.setTargetAtTime(
      Math.max(0.0001, velocity * 0.26 * this.patch.ampEnv.sustain),
      attackEnd,
      Math.max(0.02, this.patch.ampEnv.decay / 3),
    );

    filter.detune.setValueAtTime(0, when);
    filter.detune.linearRampToValueAtTime(this.patch.filterEnvAmount * 1200, when + Math.max(0.001, this.patch.filterEnv.attack));
    filter.detune.setTargetAtTime(
      this.patch.filterEnvAmount * 1200 * this.patch.filterEnv.sustain,
      when + Math.max(0.001, this.patch.filterEnv.attack),
      Math.max(0.02, this.patch.filterEnv.decay / 3),
    );

    const voice: SynthVoice = {
      midi,
      startedAt: when,
      released: false,
      dead: false,
      amp,
      filter,
      panner,
      tremolo,
      oscs,
      oscDetunes,
      subOsc: sub,
      lfo,
      lfoPitch,
      lfoFilter,
      lfoAmp,
      noise,
      cleanupTimer: null,
    };
    this.voices.push(voice);
    this.lastMidi = midi;
    return voice;
  }

  private releaseVoice(voice: SynthVoice, when: number, releaseOverride?: number) {
    if (voice.released || voice.dead) return;
    voice.released = true;
    const release = releaseOverride ?? this.patch.ampEnv.release;
    scheduleRelease(voice.amp.gain, when, release, this.ctx);
    voice.filter.detune.cancelScheduledValues(when);
    voice.filter.detune.setTargetAtTime(0, when, Math.max(0.02, release / 3));
    const stopAt = Math.max(this.ctx.currentTime, when) + release + 0.2;
    try {
      voice.oscs.forEach((osc) => osc.stop(stopAt));
      voice.noise?.stop(stopAt);
      voice.lfo.stop(stopAt);
    } catch {
      /* already stopped */
    }
    voice.cleanupTimer = window.setTimeout(() => this.destroyVoice(voice), Math.max(0, (stopAt - this.ctx.currentTime) * 1000 + 60));
  }

  private destroyVoice(voice: SynthVoice) {
    if (voice.dead) return;
    voice.dead = true;
    if (voice.cleanupTimer) window.clearTimeout(voice.cleanupTimer);
    try {
      voice.oscs.forEach((osc) => osc.disconnect());
      voice.noise?.disconnect();
      voice.lfo.disconnect();
      voice.lfoPitch.disconnect();
      voice.lfoFilter.disconnect();
      voice.lfoAmp.disconnect();
      voice.filter.disconnect();
      voice.amp.disconnect();
      voice.tremolo.disconnect();
      voice.panner.disconnect();
    } catch {
      /* noop */
    }
    this.voices = this.voices.filter((item) => item !== voice);
  }

  noteOn(midi: number, velocity: number, when?: number) {
    const time = nowOr(when, this.ctx);
    for (const voice of this.voices) {
      if (voice.midi === midi && !voice.released) this.releaseVoice(voice, time, 0.025);
    }
    this.createVoice(midi, clamp(velocity, 0.02, 1), time);
  }

  noteOff(midi: number, when?: number) {
    const time = nowOr(when, this.ctx);
    for (const voice of this.voices) {
      if (voice.midi === midi && !voice.released) this.releaseVoice(voice, time);
    }
  }

  allNotesOff(when?: number) {
    const time = nowOr(when, this.ctx);
    for (const voice of this.voices) this.releaseVoice(voice, time, 0.03);
  }

  setPitchBend(semitones: number) {
    this.bend = semitones;
    for (const voice of this.voices) {
      voice.oscs.slice(0, -1).forEach((osc, index) => {
        osc.detune.setTargetAtTime(this.bend * 100 + (voice.oscDetunes[index] || 0), this.ctx.currentTime, 0.01);
      });
      voice.subOsc?.frequency.setTargetAtTime(
        midiToFreq(voice.midi) * Math.pow(2, this.patch.subOctave) * Math.pow(2, this.bend / 12),
        this.ctx.currentTime,
        0.01,
      );
    }
  }

  setModWheel(value: number) {
    this.modWheel = value;
    for (const voice of this.voices) {
      voice.lfoPitch.gain.setTargetAtTime((this.patch.lfoPitch + value * 0.28) * 100, this.ctx.currentTime, 0.02);
    }
  }

  setVolume(value: number) {
    this.volume = clamp(value, 0, 1.5);
    this.output.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
  }

  setMacro(index: number, value: number) {
    const v = clamp(value, 0, 1);
    if (index === 0) {
      this.patch.cutoff = 80 * Math.pow(14000 / 80, v);
      for (const voice of this.voices) voice.filter.frequency.setTargetAtTime(this.keyCutoff(voice.midi), this.ctx.currentTime, 0.03);
    } else if (index === 1) {
      this.patch.resonance = v * 24;
      for (const voice of this.voices) voice.filter.Q.setTargetAtTime(this.patch.resonance, this.ctx.currentTime, 0.03);
    } else if (index === 2) {
      this.patch.ampEnv.attack = 0.001 * Math.pow(2000, v);
    } else if (index === 3) {
      this.patch.ampEnv.decay = 0.02 * Math.pow(150, v);
    } else if (index === 4) {
      this.patch.ampEnv.sustain = v;
    } else if (index === 5) {
      this.patch.ampEnv.release = 0.02 * Math.pow(200, v);
    } else if (index === 6) {
      this.patch.drive = v;
      this.drive.curve = makeDriveCurve(v);
      this.driveComp.gain.setTargetAtTime(1 / (1 + v * 0.55), this.ctx.currentTime, 0.03);
    }
  }

  dispose() {
    for (const voice of [...this.voices]) this.destroyVoice(voice);
    try {
      this.chorus.dispose();
      this.tremolo.dispose();
      this.input.disconnect();
      this.drive.disconnect();
      this.driveComp.disconnect();
      this.output.disconnect();
    } catch {
      /* noop */
    }
  }

  activeVoices() {
    return this.voices.filter((v) => !v.dead).length;
  }
}

/* --------------------------------------------------------------------- FM */

interface FMVoice {
  midi: number;
  startedAt: number;
  released: boolean;
  dead: boolean;
  carrier: OscillatorNode;
  modulator: OscillatorNode;
  modGain: GainNode;
  modDepth: GainNode;
  amp: GainNode;
  filter: BiquadFilterNode;
  panner: StereoPannerNode;
  baseModFreq: number;
  startIndex: number;
  cleanupTimer: number | null;
}

export class FMInstrument implements Instrument {
  readonly engine = 'fm' as const;
  readonly output: GainNode;
  private ctx: AudioContext;
  private patch: FMConfig;
  private input: GainNode;
  private chorus: ReturnType<typeof makeChorus>;
  private tremolo: ReturnType<typeof makeTremolo>;
  private voices: FMVoice[] = [];
  private bend = 0;
  private volume: number;

  constructor(ctx: AudioContext, patch: FMConfig) {
    this.ctx = ctx;
    this.patch = { ...patch, ampEnv: { ...patch.ampEnv }, indexEnv: { ...patch.indexEnv } };
    this.volume = patch.volume;
    this.output = ctx.createGain();
    this.output.gain.value = patch.volume;
    this.input = ctx.createGain();
    this.chorus = makeChorus(ctx, patch.chorus);
    this.tremolo = makeTremolo(ctx, patch.tremolo, patch.tremoloRate);
    this.input.connect(this.chorus.input);
    this.chorus.output.connect(this.tremolo.input);
    this.tremolo.output.connect(this.output);
  }

  private createVoice(midi: number, velocity: number, when: number) {
    while (this.voices.filter((v) => !v.released).length >= 18) {
      const victim = this.voices.find((v) => !v.released);
      if (!victim) break;
      this.releaseVoice(victim, when, 0.02);
    }
    const base = midiToFreq(midi);
    const carrierFreq = base * this.patch.ratio * Math.pow(2, this.bend / 12);
    const modFreq = base * this.patch.modRatio * Math.pow(2, this.bend / 12);
    const carrier = this.ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.value = carrierFreq;
    carrier.detune.value = this.patch.detune;
    const modulator = this.ctx.createOscillator();
    modulator.type = 'sine';
    modulator.frequency.value = modFreq;
    const modGain = this.ctx.createGain();
    modGain.gain.value = 0.0001;
    const modDepth = this.ctx.createGain();
    modDepth.gain.value = 1;
    modulator.connect(modGain).connect(modDepth).connect(carrier.frequency);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = this.patch.cutoff;
    filter.Q.value = this.patch.resonance;
    const amp = this.ctx.createGain();
    amp.gain.value = 0.0001;
    const panner = this.ctx.createStereoPanner();
    panner.pan.value = clamp(Math.sin(midi * 1.3) * 0.3, -0.6, 0.6);
    carrier.connect(filter).connect(amp).connect(panner).connect(this.input);

    carrier.start(when);
    modulator.start(when);
    const attackEnd = scheduleAttack(amp.gain, when, this.patch.ampEnv.attack, velocity * 0.32);
    amp.gain.setTargetAtTime(
      Math.max(0.0001, velocity * 0.32 * this.patch.ampEnv.sustain),
      attackEnd,
      Math.max(0.03, this.patch.ampEnv.decay / 3),
    );
    const indexPeak = Math.max(0.01, this.patch.index) * modFreq;
    modGain.gain.setValueAtTime(0.0001, when);
    modGain.gain.linearRampToValueAtTime(indexPeak, when + Math.max(0.001, this.patch.indexEnv.attack));
    modGain.gain.setTargetAtTime(
      Math.max(0.0001, indexPeak * this.patch.indexEnv.sustain),
      when + Math.max(0.001, this.patch.indexEnv.attack),
      Math.max(0.02, this.patch.indexEnv.decay / 3),
    );

    const voice: FMVoice = {
      midi,
      startedAt: when,
      released: false,
      dead: false,
      carrier,
      modulator,
      modGain,
      modDepth,
      amp,
      filter,
      panner,
      baseModFreq: modFreq,
      startIndex: Math.max(0.01, this.patch.index),
      cleanupTimer: null,
    };
    this.voices.push(voice);
  }

  private releaseVoice(voice: FMVoice, when: number, override?: number) {
    if (voice.released || voice.dead) return;
    voice.released = true;
    const release = override ?? this.patch.ampEnv.release;
    scheduleRelease(voice.amp.gain, when, release, this.ctx);
    scheduleRelease(voice.modGain.gain, when, Math.min(release, 0.25), this.ctx);
    const stopAt = Math.max(this.ctx.currentTime, when) + release + 0.2;
    try {
      voice.carrier.stop(stopAt);
      voice.modulator.stop(stopAt);
    } catch {
      /* noop */
    }
    voice.cleanupTimer = window.setTimeout(() => this.destroyVoice(voice), Math.max(0, (stopAt - this.ctx.currentTime) * 1000 + 60));
  }

  private destroyVoice(voice: FMVoice) {
    if (voice.dead) return;
    voice.dead = true;
    if (voice.cleanupTimer) window.clearTimeout(voice.cleanupTimer);
    try {
      voice.carrier.disconnect();
      voice.modulator.disconnect();
      voice.modGain.disconnect();
      voice.modDepth.disconnect();
      voice.filter.disconnect();
      voice.amp.disconnect();
      voice.panner.disconnect();
    } catch {
      /* noop */
    }
    this.voices = this.voices.filter((item) => item !== voice);
  }

  noteOn(midi: number, velocity: number, when?: number) {
    const time = nowOr(when, this.ctx);
    for (const voice of this.voices) {
      if (voice.midi === midi && !voice.released) this.releaseVoice(voice, time, 0.02);
    }
    this.createVoice(midi, clamp(velocity, 0.02, 1), time);
  }

  noteOff(midi: number, when?: number) {
    const time = nowOr(when, this.ctx);
    for (const voice of this.voices) {
      if (voice.midi === midi && !voice.released) this.releaseVoice(voice, time);
    }
  }

  allNotesOff(when?: number) {
    const time = nowOr(when, this.ctx);
    for (const voice of this.voices) this.releaseVoice(voice, time, 0.03);
  }

  setPitchBend(semitones: number) {
    this.bend = semitones;
    const factor = Math.pow(2, this.bend / 12);
    for (const voice of this.voices) {
      const base = midiToFreq(voice.midi);
      voice.carrier.frequency.setTargetAtTime(base * this.patch.ratio * factor, this.ctx.currentTime, 0.01);
      voice.modulator.frequency.setTargetAtTime(base * this.patch.modRatio * factor, this.ctx.currentTime, 0.01);
    }
  }

  setModWheel(_value: number) {
    /* reserved for future FM morphing */
  }

  setVolume(value: number) {
    this.volume = clamp(value, 0, 1.5);
    this.output.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
  }

  setMacro(index: number, value: number) {
    const v = clamp(value, 0, 1);
    if (index === 0) {
      this.patch.index = 0.05 + v * 5;
      for (const voice of this.voices) {
        voice.modDepth.gain.setTargetAtTime(this.patch.index / voice.startIndex, this.ctx.currentTime, 0.03);
      }
    } else if (index === 1) {
      this.patch.modRatio = 0.5 + v * 7.5;
      for (const voice of this.voices) {
        const base = midiToFreq(voice.midi);
        voice.modulator.frequency.setTargetAtTime(base * this.patch.modRatio * Math.pow(2, this.bend / 12), this.ctx.currentTime, 0.03);
      }
    } else if (index === 2) {
      this.patch.cutoff = 200 * Math.pow(70, v);
      for (const voice of this.voices) voice.filter.frequency.setTargetAtTime(this.patch.cutoff, this.ctx.currentTime, 0.03);
    } else if (index === 3) {
      this.patch.ampEnv.attack = 0.001 * Math.pow(1000, v);
    } else if (index === 4) {
      this.patch.ampEnv.decay = 0.02 * Math.pow(150, v);
    } else if (index === 5) {
      this.patch.tremolo = v;
      this.tremolo.setAmount(v);
    } else if (index === 6) {
      this.patch.chorus = v;
      this.chorus.setAmount(v);
    }
  }

  dispose() {
    for (const voice of [...this.voices]) this.destroyVoice(voice);
    try {
      this.chorus.dispose();
      this.tremolo.dispose();
      this.input.disconnect();
      this.output.disconnect();
    } catch {
      /* noop */
    }
  }

  activeVoices() {
    return this.voices.filter((v) => !v.dead).length;
  }
}
