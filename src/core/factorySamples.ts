/**
 * Factory one-shots are synthesized locally at load time. No audio files,
 * no copyright worries, and the app stays tiny. Every generator is
 * deterministic so a kit sounds the same on every launch.
 */

type Renderer = (ctx: AudioContext) => AudioBuffer;

interface FactoryDef {
  name: string;
  kind: string;
  render: Renderer;
}

const TAU = Math.PI * 2;

function makeNoise(seed = 1) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return (state / 0xffffffff) * 2 - 1;
  };
}

function buffer(ctx: AudioContext, seconds: number, fill: (data: Float32Array, sr: number, rand: () => number) => void, seed = 7) {
  const sr = ctx.sampleRate;
  const frames = Math.max(1, Math.floor(seconds * sr));
  const audio = ctx.createBuffer(1, frames, sr);
  const data = audio.getChannelData(0);
  const rand = makeNoise(seed);
  fill(data, sr, rand);
  // Remove DC and normalize to a comfortable level.
  let mean = 0;
  for (let i = 0; i < frames; i++) mean += data[i];
  mean /= frames;
  let peak = 0;
  for (let i = 0; i < frames; i++) {
    data[i] -= mean;
    peak = Math.max(peak, Math.abs(data[i]));
  }
  if (peak > 0) {
    const scale = 0.89 / peak;
    for (let i = 0; i < frames; i++) data[i] *= scale;
  }
  return audio;
}

function softClip(x: number) {
  return Math.tanh(x * 1.3);
}

function lowpassCoefficient(hz: number, sr: number) {
  return 1 - Math.exp((-TAU * hz) / sr);
}

function kick(ctx: AudioContext, startHz: number, endHz: number, drop: number, decay: number, click: number, seed = 2) {
  return buffer(
    ctx,
    0.75,
    (data, sr, rand) => {
      let phase = 0;
      let lp = 0;
      const a = lowpassCoefficient(4800, sr);
      for (let i = 0; i < data.length; i++) {
        const t = i / sr;
        const f = endHz + (startHz - endHz) * Math.exp(-t * drop);
        phase += (TAU * f) / sr;
        const amp = Math.exp(-t / decay);
        const clickSample = rand() * Math.exp(-t * 420) * click;
        lp += (clickSample - lp) * a;
        data[i] = softClip(Math.sin(phase) * amp + lp);
      }
    },
    seed,
  );
}

function snare(ctx: AudioContext, toneHz: number, decay: number, brightness: number, seed = 4) {
  return buffer(
    ctx,
    0.6,
    (data, sr, rand) => {
      let lp = 0;
      const a = lowpassCoefficient(brightness, sr);
      let phase = 0;
      for (let i = 0; i < data.length; i++) {
        const t = i / sr;
        const noise = rand();
        lp += (noise - lp) * a;
        const hp = noise - lp;
        phase += (TAU * toneHz * (1 + 0.16 * Math.exp(-t * 30))) / sr;
        const body = Math.sin(phase) * Math.exp(-t / (decay * 0.55)) * 0.55;
        const snap = hp * Math.exp(-t / decay) * 0.9;
        data[i] = softClip(body + snap);
      }
    },
    seed,
  );
}

function clap(ctx: AudioContext, seed = 9) {
  return buffer(
    ctx,
    0.55,
    (data, sr, rand) => {
      let lp = 0;
      const a = lowpassCoefficient(2800, sr);
      const bursts = [0, 0.011, 0.023, 0.036];
      for (let i = 0; i < data.length; i++) {
        const t = i / sr;
        let amp = 0;
        for (const offset of bursts) {
          if (t >= offset) amp += Math.exp(-(t - offset) / 0.012);
        }
        const tail = t > 0.04 ? Math.exp(-(t - 0.04) / 0.18) * 0.5 : 0;
        const noise = rand();
        lp += (noise - lp) * a;
        data[i] = (noise - lp) * Math.min(1, amp + tail) * 0.8;
      }
    },
    seed,
  );
}

function hat(ctx: AudioContext, decay: number, seed = 11) {
  return buffer(
    ctx,
    1.2,
    (data, sr, rand) => {
      let lp = 0;
      const a = lowpassCoefficient(6200, sr);
      for (let i = 0; i < data.length; i++) {
        const t = i / sr;
        const noise = rand();
        lp += (noise - lp) * a;
        data[i] = (noise - lp) * Math.exp(-t / decay) * 0.75;
      }
    },
    seed,
  );
}

function tom(ctx: AudioContext, hz: number, decay = 0.42, seed = 13) {
  return buffer(
    ctx,
    0.9,
    (data, sr) => {
      let phase = 0;
      for (let i = 0; i < data.length; i++) {
        const t = i / sr;
        phase += (TAU * (hz * 0.72 + hz * 0.28 * Math.exp(-t * 8))) / sr;
        data[i] = Math.sin(phase) * Math.exp(-t / decay) * 0.9;
      }
    },
    seed,
  );
}

function rim(ctx: AudioContext) {
  return buffer(ctx, 0.2, (data, sr) => {
    for (let i = 0; i < data.length; i++) {
      const t = i / sr;
      data[i] = (Math.sin(TAU * 790 * t) * 0.5 + Math.sin(TAU * 1650 * t) * 0.35) * Math.exp(-t * 38);
    }
  });
}

function cowbell(ctx: AudioContext) {
  return buffer(ctx, 0.7, (data, sr) => {
    for (let i = 0; i < data.length; i++) {
      const t = i / sr;
      const a = Math.sin(TAU * 540 * t) > 0 ? 1 : -1;
      const b = Math.sin(TAU * 800 * t) > 0 ? 1 : -1;
      data[i] = (a * 0.43 + b * 0.35) * Math.exp(-t * 7);
    }
  });
}

function crash(ctx: AudioContext, seed = 17) {
  return buffer(
    ctx,
    2.2,
    (data, sr, rand) => {
      let lp = 0;
      const a = lowpassCoefficient(5200, sr);
      for (let i = 0; i < data.length; i++) {
        const t = i / sr;
        const noise = rand();
        lp += (noise - lp) * a;
        data[i] = (noise - lp) * Math.exp(-t / 0.65) * 0.8;
      }
    },
    seed,
  );
}

function shaker(ctx: AudioContext) {
  return buffer(
    ctx,
    0.4,
    (data, sr, rand) => {
      let lp = 0;
      const a = lowpassCoefficient(7200, sr);
      for (let i = 0; i < data.length; i++) {
        const t = i / sr;
        const noise = rand();
        lp += (noise - lp) * a;
        const env = Math.min(1, t / 0.008) * Math.exp(-t * 18);
        data[i] = (noise - lp) * env * 0.7;
      }
    },
    19,
  );
}

function conga(ctx: AudioContext, hz: number) {
  return buffer(ctx, 0.7, (data, sr) => {
    let phase = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / sr;
      phase += (TAU * (hz * 0.88 + hz * 0.12 * Math.exp(-t * 12))) / sr;
      const body = Math.sin(phase) * Math.exp(-t * 6.5);
      const slap = Math.sin(TAU * hz * 3.1 * t) * Math.exp(-t * 30) * 0.16;
      data[i] = body + slap;
    }
  });
}

function agogo(ctx: AudioContext, high: boolean) {
  return buffer(ctx, 0.9, (data, sr) => {
    const a = high ? 820 : 560;
    const b = high ? 1240 : 840;
    for (let i = 0; i < data.length; i++) {
      const t = i / sr;
      data[i] = (Math.sin(TAU * a * t) * 0.55 + Math.sin(TAU * b * t) * 0.3) * Math.exp(-t * 4.2);
    }
  });
}

function surdo(ctx: AudioContext) {
  return buffer(ctx, 0.8, (data, sr) => {
    let phase = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / sr;
      phase += (TAU * (52 + 20 * Math.exp(-t * 18))) / sr;
      data[i] = softClip(Math.sin(phase) * Math.exp(-t * 3.5) + (t < 0.008 ? 0.4 : 0));
    }
  });
}

function tamborim(ctx: AudioContext) {
  return buffer(
    ctx,
    0.3,
    (data, sr, rand) => {
      let lp = 0;
      const a = lowpassCoefficient(9000, sr);
      for (let i = 0; i < data.length; i++) {
        const t = i / sr;
        const noise = rand();
        lp += (noise - lp) * a;
        data[i] = (noise - lp) * Math.exp(-t * 30) * 0.7 + Math.sin(TAU * 1100 * t) * Math.exp(-t * 20) * 0.2;
      }
    },
    23,
  );
}

function cuica(ctx: AudioContext) {
  return buffer(ctx, 0.9, (data, sr) => {
    let phase = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / sr;
      const wobble = Math.sin(TAU * 9 * t) * 30;
      phase += (TAU * (160 + wobble + 120 * Math.exp(-t * 6))) / sr;
      data[i] = Math.sin(phase) * Math.min(1, t / 0.04) * Math.exp(-t * 2.5) * 0.7;
    }
  });
}

function zap(ctx: AudioContext) {
  return buffer(ctx, 0.55, (data, sr) => {
    let phase = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / sr;
      const f = 1200 * Math.exp(-t * 7) + 60;
      phase += (TAU * f) / sr;
      data[i] = Math.sin(phase) * Math.exp(-t * 9);
    }
  });
}

function vinyl(ctx: AudioContext) {
  return buffer(
    ctx,
    2,
    (data, sr, rand) => {
      for (let i = 0; i < data.length; i++) {
        const t = i / sr;
        const tick = rand() > 0.9995 ? rand() * 1.4 : 0;
        data[i] = tick * Math.exp(-t * 0.4) + rand() * 0.012;
      }
    },
    27,
  );
}

/** Pitched factory one-shots for the sampler: root note is C4 (MIDI 60). */
function tonal(ctx: AudioContext, kind: 'marimba' | 'bell' | 'pluck' | 'glass' | 'choir') {
  return buffer(ctx, kind === 'choir' ? 2.4 : 1.8, (data, sr) => {
    const root = 261.625565;
    if (kind === 'marimba') {
      for (let i = 0; i < data.length; i++) {
        const t = i / sr;
        data[i] =
          Math.sin(TAU * root * t) * Math.exp(-t * 3.4) * 0.7 +
          Math.sin(TAU * root * 3.97 * t) * Math.exp(-t * 9) * 0.18 +
          Math.sin(TAU * root * 9.1 * t) * Math.exp(-t * 20) * 0.06;
      }
    } else if (kind === 'bell') {
      for (let i = 0; i < data.length; i++) {
        const t = i / sr;
        data[i] =
          Math.sin(TAU * root * 2 * t) * Math.exp(-t * 1.8) * 0.48 +
          Math.sin(TAU * root * 3.01 * t) * Math.exp(-t * 2.6) * 0.32 +
          Math.sin(TAU * root * 5.4 * t) * Math.exp(-t * 4) * 0.18;
      }
    } else if (kind === 'pluck') {
      const period = Math.round(sr / root);
      const line = new Float32Array(period);
      const rand = makeNoise(31);
      for (let i = 0; i < period; i++) line[i] = rand();
      for (let i = 0; i < data.length; i++) {
        const idx = i % period;
        const next = (idx + 1) % period;
        const value = line[idx];
        line[idx] = (value + line[next]) * 0.497;
        data[i] = value * Math.exp(-(i / sr) * 0.9);
      }
    } else if (kind === 'glass') {
      for (let i = 0; i < data.length; i++) {
        const t = i / sr;
        data[i] =
          Math.sin(TAU * root * 2 * t + Math.sin(TAU * 5 * t) * 0.06) * Math.exp(-t * 1.2) * 0.4 +
          Math.sin(TAU * root * 3 * t + Math.sin(TAU * 3.2 * t) * 0.08) * Math.exp(-t * 1.8) * 0.25;
      }
    } else {
      for (let i = 0; i < data.length; i++) {
        const t = i / sr;
        const vibrato = Math.sin(TAU * 5.1 * t) * 0.012;
        const env = Math.min(1, t / 0.35) * Math.min(1, (1.9 - t) / 0.4);
        data[i] =
          Math.sin(TAU * root * 2 * t + vibrato) * 0.3 * env +
          Math.sin(TAU * root * 2.5 * t) * 0.16 * env +
          Math.sin(TAU * root * 3 * t) * 0.12 * env;
      }
    }
  });
}

export const FACTORY_SAMPLES: Record<string, FactoryDef> = {
  'f:kick808': { name: 'Bumbo 808', kind: 'kick', render: (ctx) => kick(ctx, 165, 44, 19, 0.38, 0.08, 2) },
  'f:kick909': { name: 'Bumbo 909', kind: 'kick', render: (ctx) => kick(ctx, 195, 52, 26, 0.24, 0.18, 3) },
  'f:kickLofi': { name: 'Bumbo fita', kind: 'kick', render: (ctx) => kick(ctx, 140, 48, 16, 0.32, 0.04, 5) },
  'f:kickSub': { name: 'Bumbo sub', kind: 'kick', render: (ctx) => kick(ctx, 120, 35, 12, 0.52, 0.02, 8) },
  'f:snare': { name: 'Caixa', kind: 'snare', render: (ctx) => snare(ctx, 186, 0.13, 2800, 4) },
  'f:snareTight': { name: 'Caixa seca', kind: 'snare', render: (ctx) => snare(ctx, 220, 0.08, 4200, 6) },
  'f:snareLofi': { name: 'Caixa fita', kind: 'snare', render: (ctx) => snare(ctx, 165, 0.2, 1600, 7) },
  'f:clap': { name: 'Palma', kind: 'clap', render: (ctx) => clap(ctx, 9) },
  'f:clapTrap': { name: 'Palma trap', kind: 'clap', render: (ctx) => clap(ctx, 15) },
  'f:hatClosed': { name: 'Chimbal fechado', kind: 'hat', render: (ctx) => hat(ctx, 0.05, 11) },
  'f:hatOpen': { name: 'Chimbal aberto', kind: 'hat', render: (ctx) => hat(ctx, 0.42, 12) },
  'f:hatPedal': { name: 'Chimbal pedal', kind: 'hat', render: (ctx) => hat(ctx, 0.11, 13) },
  'f:rim': { name: 'Aro', kind: 'perc', render: rim },
  'f:cowbell': { name: 'Cowbell', kind: 'perc', render: cowbell },
  'f:tomLow': { name: 'Tom grave', kind: 'tom', render: (ctx) => tom(ctx, 92, 0.5, 14) },
  'f:tomMid': { name: 'Tom médio', kind: 'tom', render: (ctx) => tom(ctx, 132, 0.4, 15) },
  'f:tomHigh': { name: 'Tom agudo', kind: 'tom', render: (ctx) => tom(ctx, 182, 0.32, 16) },
  'f:crash': { name: 'Prato crash', kind: 'cymbal', render: (ctx) => crash(ctx, 17) },
  'f:shaker': { name: 'Ganzá', kind: 'perc', render: shaker },
  'f:conga': { name: 'Conga', kind: 'perc', render: (ctx) => conga(ctx, 230) },
  'f:congaHigh': { name: 'Conga aguda', kind: 'perc', render: (ctx) => conga(ctx, 310) },
  'f:agogoLow': { name: 'Agogô grave', kind: 'perc', render: (ctx) => agogo(ctx, false) },
  'f:agogoHigh': { name: 'Agogô agudo', kind: 'perc', render: (ctx) => agogo(ctx, true) },
  'f:surdo': { name: 'Surdo', kind: 'perc', render: surdo },
  'f:tamborim': { name: 'Tamborim', kind: 'perc', render: tamborim },
  'f:cuica': { name: 'Cuíca', kind: 'perc', render: cuica },
  'f:zap': { name: 'Zap laser', kind: 'fx', render: zap },
  'f:vinyl': { name: 'Vinil', kind: 'fx', render: vinyl },
  'f:marimbaC': { name: 'Marimba C4', kind: 'tonal', render: (ctx) => tonal(ctx, 'marimba') },
  'f:bellC': { name: 'Sino C4', kind: 'tonal', render: (ctx) => tonal(ctx, 'bell') },
  'f:pluckC': { name: 'Cordas C4', kind: 'tonal', render: (ctx) => tonal(ctx, 'pluck') },
  'f:glassC': { name: 'Vidro C4', kind: 'tonal', render: (ctx) => tonal(ctx, 'glass') },
  'f:choirC': { name: 'Coral C4', kind: 'tonal', render: (ctx) => tonal(ctx, 'choir') },
};

export const FACTORY_SAMPLE_LIST = Object.entries(FACTORY_SAMPLES).map(([id, def]) => ({
  id,
  name: def.name,
  kind: def.kind,
  source: 'factory' as const,
}));

export const DRUM_SAMPLE_IDS = [
  'f:kick808',
  'f:kick909',
  'f:kickLofi',
  'f:kickSub',
  'f:snare',
  'f:snareTight',
  'f:snareLofi',
  'f:clap',
  'f:clapTrap',
  'f:hatClosed',
  'f:hatOpen',
  'f:hatPedal',
  'f:rim',
  'f:cowbell',
  'f:tomLow',
  'f:tomMid',
  'f:tomHigh',
  'f:crash',
  'f:shaker',
  'f:conga',
  'f:congaHigh',
  'f:agogoLow',
  'f:agogoHigh',
  'f:surdo',
  'f:tamborim',
  'f:cuica',
  'f:zap',
  'f:vinyl',
];
