import type {
  DrumConfig,
  Envelope,
  FMConfig,
  Macro,
  OscLayer,
  PadConfig,
  Patch,
  PatchCategory,
  SampleZone,
  SamplerConfig,
  SynthConfig,
} from '../types';

const env = (attack: number, decay: number, sustain: number, release: number): Envelope => ({
  attack,
  decay,
  sustain,
  release,
});

const osc = (
  wave: OscillatorType,
  octave: number,
  detune: number,
  level: number,
  pan = 0,
): OscLayer => ({ wave, octave, detune, level, pan });

const defaultSynth: SynthConfig = {
  engine: 'subtractive',
  oscillators: [osc('sawtooth', 0, 0, 0.7), osc('sawtooth', 0, 9, 0.45)],
  subLevel: 0.2,
  subOctave: -1,
  noiseLevel: 0,
  filterType: 'lowpass',
  cutoff: 2600,
  resonance: 3,
  filterEnvAmount: 1.6,
  keytrack: 0.35,
  drive: 0.08,
  filterEnv: env(0.005, 0.35, 0.35, 0.4),
  ampEnv: env(0.008, 0.25, 0.72, 0.28),
  lfoRate: 5,
  lfoShape: 'sine',
  lfoPitch: 0,
  lfoFilter: 0,
  lfoAmp: 0,
  glide: 0,
  unison: 1,
  spread: 0.35,
  mono: false,
  legato: false,
  chorus: 0,
  volume: 0.8,
};

function synthConfig(partial: Partial<SynthConfig>): SynthConfig {
  return { ...defaultSynth, ...partial, engine: 'subtractive' };
}

const defaultFM: FMConfig = {
  engine: 'fm',
  ratio: 1,
  modRatio: 2,
  index: 1.2,
  detune: 0,
  indexEnv: env(0.003, 0.4, 0.1, 0.3),
  ampEnv: env(0.006, 0.8, 0.35, 0.5),
  tremolo: 0,
  tremoloRate: 5,
  chorus: 0,
  cutoff: 9000,
  resonance: 0.5,
  volume: 0.78,
};

function fmConfig(partial: Partial<FMConfig>): FMConfig {
  return { ...defaultFM, ...partial, engine: 'fm' };
}

function normLog(value: number, min: number, max: number) {
  return Math.log(Math.max(min, value) / min) / Math.log(max / min);
}

function macrosFor(config: SynthConfig | FMConfig | DrumConfig | SamplerConfig, reverb: number, delay: number): Macro[] {
  if (config.engine === 'subtractive') {
    return [
      { label: 'CORTE', value: normLog(config.cutoff, 80, 14000) },
      { label: 'RES', value: config.resonance / 24 },
      { label: 'ATAQUE', value: normLog(config.ampEnv.attack, 0.001, 2) },
      { label: 'DECAY', value: normLog(config.ampEnv.decay, 0.02, 3) },
      { label: 'SUST', value: config.ampEnv.sustain },
      { label: 'RELEASE', value: normLog(config.ampEnv.release, 0.02, 4) },
      { label: 'DRIVE', value: config.drive },
      { label: 'ESPAÇO', value: reverb },
    ];
  }
  if (config.engine === 'fm') {
    return [
      { label: 'ÍNDICE', value: Math.min(1, config.index / 5) },
      { label: 'RATIO', value: Math.min(1, (config.modRatio - 0.5) / 7.5) },
      { label: 'CORTE', value: normLog(config.cutoff, 200, 14000) },
      { label: 'ATAQUE', value: normLog(config.ampEnv.attack, 0.001, 1) },
      { label: 'DECAY', value: normLog(config.ampEnv.decay, 0.02, 3) },
      { label: 'TREM', value: config.tremolo },
      { label: 'CHORUS', value: config.chorus },
      { label: 'ESPAÇO', value: reverb },
    ];
  }
  if (config.engine === 'drums') {
    return [
      { label: 'TUNO', value: 0.5 },
      { label: 'DECAY', value: 0.5 },
      { label: 'CORTE', value: 0.78 },
      { label: 'PAN', value: 0 },
      { label: 'VOL', value: 0.7 },
      { label: 'REVERB', value: reverb },
      { label: 'DELAY', value: delay },
      { label: 'CHOKE', value: 0.5 },
    ];
  }
  return [
    { label: 'TUNO', value: 0.5 },
    { label: 'START', value: 0 },
    { label: 'CORTE', value: 0.9 },
    { label: 'ATAQUE', value: 0 },
    { label: 'RELEASE', value: 0.3 },
    { label: 'PAN', value: 0 },
    { label: 'ESPAÇO', value: reverb },
    { label: 'VOL', value: 0.8 },
  ];
}

function patch(
  code: string,
  name: string,
  category: PatchCategory,
  config: SynthConfig | FMConfig | DrumConfig | SamplerConfig,
  options: { description?: string; reverb?: number; delay?: number } = {},
): Patch {
  const reverb = options.reverb ?? 0.18;
  const delay = options.delay ?? 0.12;
  return {
    id: `p${code}`,
    code,
    name,
    category,
    description: options.description,
    config,
    reverb,
    delay,
    macros: macrosFor(config, reverb, delay),
    factory: true,
  };
}

/* ------------------------------------------------------------------ drums */

const PAD_COLORS = ['#ff5f45', '#ffa23f', '#ffe14a', '#b8f24a', '#4af2a1', '#3fd9ff', '#5a9cff', '#b06bff', '#ff6bd6'];
const pad = (note: number, label: string, sampleId: string, extra: Partial<PadConfig> = {}): PadConfig => ({
  note,
  label,
  sampleId,
  gain: 0.9,
  pan: 0,
  tune: 0,
  start: 0,
  end: 1,
  reverse: false,
  loop: false,
  cutoff: 16000,
  resonance: 0.4,
  attack: 0.001,
  decay: 0.4,
  release: 0.06,
  choke: 0,
  color: PAD_COLORS[(note - 36) % PAD_COLORS.length],
  ...extra,
});

const KIT_808: PadConfig[] = [
  pad(36, 'BUMBO', 'f:kick808', { color: PAD_COLORS[0] }),
  pad(37, 'CAIXA', 'f:snare', { color: PAD_COLORS[1] }),
  pad(38, 'PALMA', 'f:clap', { color: PAD_COLORS[2] }),
  pad(39, 'CHIMBAL', 'f:hatClosed', { color: PAD_COLORS[3] }),
  pad(40, 'ABERTO', 'f:hatOpen', { color: PAD_COLORS[4], choke: 1 }),
  pad(41, 'TOM G', 'f:tomLow', { color: PAD_COLORS[5] }),
  pad(42, 'TOM M', 'f:tomMid', { color: PAD_COLORS[6] }),
  pad(43, 'TOM A', 'f:tomHigh', { color: PAD_COLORS[7] }),
  pad(44, 'ARO', 'f:rim', { color: PAD_COLORS[8] }),
  pad(45, 'COWBELL', 'f:cowbell', { color: PAD_COLORS[0] }),
  pad(46, 'GANZÁ', 'f:shaker', { color: PAD_COLORS[1] }),
  pad(47, 'CONGA', 'f:conga', { color: PAD_COLORS[2] }),
  pad(48, 'AGOGÔ', 'f:agogoHigh', { color: PAD_COLORS[3] }),
  pad(49, 'CRASH', 'f:crash', { color: PAD_COLORS[4] }),
  pad(50, 'ZAP', 'f:zap', { color: PAD_COLORS[5] }),
  pad(51, 'VINIL', 'f:vinyl', { color: PAD_COLORS[6], loop: true, gain: 0.35 }),
];

const KIT_909: PadConfig[] = [
  pad(36, 'BUMBO 909', 'f:kick909', { color: PAD_COLORS[0], tune: 0.5 }),
  pad(37, 'CAIXA 909', 'f:snareTight', { color: PAD_COLORS[1] }),
  pad(38, 'PALMA', 'f:clapTrap', { color: PAD_COLORS[2] }),
  pad(39, 'CHIMBAL', 'f:hatClosed', { color: PAD_COLORS[3], tune: 0.8 }),
  pad(40, 'ABERTO', 'f:hatOpen', { color: PAD_COLORS[4], choke: 1 }),
  pad(41, 'PEDAL', 'f:hatPedal', { color: PAD_COLORS[5], choke: 1 }),
  pad(42, 'TOM G', 'f:tomLow', { color: PAD_COLORS[6] }),
  pad(43, 'TOM A', 'f:tomHigh', { color: PAD_COLORS[7] }),
  pad(44, 'ARO', 'f:rim', { color: PAD_COLORS[8] }),
  pad(45, 'COWBELL', 'f:cowbell', { color: PAD_COLORS[0] }),
  pad(46, 'CRASH', 'f:crash', { color: PAD_COLORS[1] }),
  pad(47, 'GANZÁ', 'f:shaker', { color: PAD_COLORS[2] }),
  pad(48, 'CONGA', 'f:congaHigh', { color: PAD_COLORS[3] }),
  pad(49, 'AGOGÔ', 'f:agogoLow', { color: PAD_COLORS[4] }),
  pad(50, 'ZAP', 'f:zap', { color: PAD_COLORS[5] }),
  pad(51, 'VINIL', 'f:vinyl', { color: PAD_COLORS[6], loop: true, gain: 0.3 }),
];

const KIT_LOFI: PadConfig[] = [
  pad(36, 'BUMBO FITA', 'f:kickLofi', { color: '#d8895b', cutoff: 1600, tune: 0.9 }),
  pad(37, 'CAIXA FITA', 'f:snareLofi', { color: '#d8a15b', cutoff: 2600 }),
  pad(38, 'PALMA', 'f:clap', { color: '#d8c15b', cutoff: 2200, tune: 0.92 }),
  pad(39, 'CHIMBAL', 'f:hatClosed', { color: '#a9c65c', cutoff: 4200, tune: 0.86 }),
  pad(40, 'ABERTO', 'f:hatOpen', { color: '#75c78a', cutoff: 3800, tune: 0.86, choke: 1 }),
  pad(41, 'TOM G', 'f:tomLow', { color: '#65c2b7', tune: 0.9 }),
  pad(42, 'TOM M', 'f:tomMid', { color: '#67a8c9', tune: 0.9 }),
  pad(43, 'TOM A', 'f:tomHigh', { color: '#7f8ed0', tune: 0.9 }),
  pad(44, 'ARO', 'f:rim', { color: '#a58bd4', tune: 0.95 }),
  pad(45, 'COWBELL', 'f:cowbell', { color: '#c889c7', tune: 0.9 }),
  pad(46, 'GANZÁ', 'f:shaker', { color: '#d889a7', cutoff: 5000 }),
  pad(47, 'CONGA', 'f:conga', { color: '#d88b7d', tune: 0.92 }),
  pad(48, 'AGOGÔ', 'f:agogoLow', { color: '#caa06f', tune: 0.9 }),
  pad(49, 'CRASH', 'f:crash', { color: '#a7a06f', cutoff: 3200 }),
  pad(50, 'ZAP', 'f:zap', { color: '#8d9c73', cutoff: 2000 }),
  pad(51, 'VINIL', 'f:vinyl', { color: '#7c7c7c', loop: true, gain: 0.4 }),
];

const KIT_BRASIL: PadConfig[] = [
  pad(36, 'SURDO', 'f:surdo', { color: '#ff6b35' }),
  pad(37, 'TAMBORIM', 'f:tamborim', { color: '#ffb03b' }),
  pad(38, 'AGOGÔ G', 'f:agogoLow', { color: '#ffe45e' }),
  pad(39, 'AGOGÔ A', 'f:agogoHigh', { color: '#b6ed5b' }),
  pad(40, 'CONGA', 'f:conga', { color: '#49e0a0' }),
  pad(41, 'CONGA A', 'f:congaHigh', { color: '#39d9d0' }),
  pad(42, 'GANZÁ', 'f:shaker', { color: '#3fbfff' }),
  pad(43, 'CUÍCA', 'f:cuica', { color: '#6f8dff' }),
  pad(44, 'ARO', 'f:rim', { color: '#a97bff' }),
  pad(45, 'PALMA', 'f:clap', { color: '#e878e8' }),
  pad(46, 'COWBELL', 'f:cowbell', { color: '#ff7bb2' }),
  pad(47, 'BUMBO', 'f:kickLofi', { color: '#ff5f45' }),
  pad(48, 'CAIXA', 'f:snareLofi', { color: '#ffa23f' }),
  pad(49, 'CHIMBAL', 'f:hatClosed', { color: '#ffe14a' }),
  pad(50, 'CRASH', 'f:crash', { color: '#b8f24a' }),
  pad(51, 'ZAP', 'f:zap', { color: '#4af2a1' }),
];

const KIT_INDUSTRIAL: PadConfig[] = [
  pad(36, 'SUB', 'f:kickSub', { color: '#ff4d4d', cutoff: 900 }),
  pad(37, 'CAIXA', 'f:snareTight', { color: '#ff7a3d', tune: 0.8, cutoff: 6500 }),
  pad(38, 'ARO', 'f:rim', { color: '#ffae3d', tune: 0.78 }),
  pad(39, 'PEDAL', 'f:hatPedal', { color: '#ffe23d', tune: 0.72 }),
  pad(40, 'CHIMBAL', 'f:hatClosed', { color: '#c6f23d', tune: 0.7, choke: 1 }),
  pad(41, 'CRASH', 'f:crash', { color: '#67f23d', cutoff: 3800 }),
  pad(42, 'TOM G', 'f:tomLow', { color: '#3df2a0', tune: 0.72 }),
  pad(43, 'TOM M', 'f:tomMid', { color: '#3dd9f2', tune: 0.72 }),
  pad(44, 'ZAP', 'f:zap', { color: '#3d9bf2', cutoff: 2600 }),
  pad(45, 'COWBELL', 'f:cowbell', { color: '#5a5af2', tune: 0.66 }),
  pad(46, 'BUMBO', 'f:kick909', { color: '#9b5af2', tune: 0.7 }),
  pad(47, 'PALMA', 'f:clapTrap', { color: '#e25af2' }),
  pad(48, 'GANZÁ', 'f:shaker', { color: '#f25aa9', cutoff: 7000 }),
  pad(49, 'CUÍCA', 'f:cuica', { color: '#f25a5a', tune: 0.7 }),
  pad(50, 'VINIL', 'f:vinyl', { color: '#8a8a8a', loop: true, gain: 0.5 }),
  pad(51, 'ABERTO', 'f:hatOpen', { color: '#f2d35a', tune: 0.7, choke: 1 }),
];

const drumConfig = (pads: PadConfig[], volume = 0.9): DrumConfig => ({ engine: 'drums', pads, volume });

/* ---------------------------------------------------------------- sampler */

const zone = (id: string, sampleId: string, low: number, high: number, root: number, extra: Partial<SampleZone> = {}): SampleZone => ({
  id,
  sampleId,
  low,
  high,
  root,
  gain: 0.9,
  pan: 0,
  tune: 0,
  start: 0,
  end: 1,
  reverse: false,
  loop: false,
  attack: 0.001,
  release: 0.15,
  cutoff: 16000,
  ...extra,
});

const samplerConfig = (zones: SampleZone[], volume = 0.85, glide = 0): SamplerConfig => ({
  engine: 'sampler',
  zones,
  volume,
  glide,
});

const MELODIC_ZONES: SampleZone[] = [
  zone('z1', 'f:marimbaC', 48, 59, 60, { cutoff: 9000, release: 0.3 }),
  zone('z2', 'f:bellC', 60, 71, 60, { cutoff: 12000, release: 0.6 }),
  zone('z3', 'f:glassC', 72, 83, 60, { cutoff: 10000, release: 0.5 }),
  zone('z4', 'f:choirC', 84, 95, 60, { cutoff: 7000, release: 0.8, attack: 0.05 }),
  zone('z5', 'f:pluckC', 96, 107, 60, { cutoff: 8000, release: 0.25 }),
];

/* ------------------------------------------------------------------ patches */

export const FACTORY_PATCHES: Patch[] = [
  patch('101', 'RUA 808', 'drums', drumConfig(KIT_808), { description: 'Bumbo redondo, caixa seca e palmas de rua.', reverb: 0.14, delay: 0.1 }),
  patch('102', 'SUJEIRA 909', 'drums', drumConfig(KIT_909), { description: 'A batida crua das máquinas de dança.', reverb: 0.16, delay: 0.13 }),
  patch('103', 'LO-FI FITA', 'drums', drumConfig(KIT_LOFI), { description: 'Tudo passado por fita e filtro.', reverb: 0.22, delay: 0.2 }),
  patch('104', 'PERCUSSÃO BRASIL', 'drums', drumConfig(KIT_BRASIL), { description: 'Surdo, tamborim, agogô e cuíca.', reverb: 0.18, delay: 0.08 }),
  patch('105', 'MÁQUINA INDUSTRIAL', 'drums', drumConfig(KIT_INDUSTRIAL), { description: 'Metal, sub e ruído para paredões.', reverb: 0.2, delay: 0.16 }),

  patch('201', 'RHODES DX', 'keys', fmConfig({ ratio: 1, modRatio: 2, index: 1.15, indexEnv: env(0.004, 0.55, 0.08, 0.4), ampEnv: env(0.006, 1.4, 0.25, 0.6), chorus: 0.32, tremolo: 0.18, tremoloRate: 4.7, cutoff: 7600 }), { description: 'Piano elétrico FM com coro e tremolo.', reverb: 0.26, delay: 0.08 }),
  patch('202', 'CAMPANHA', 'keys', fmConfig({ ratio: 2, modRatio: 3.5, index: 2.4, indexEnv: env(0.002, 1.2, 0, 0.6), ampEnv: env(0.002, 2.2, 0.02, 1.8), cutoff: 11000 }), { description: 'Sino de igreja e natal.', reverb: 0.48, delay: 0.16 }),
  patch('203', 'PIANO DE BRINQUEDO', 'keys', fmConfig({ ratio: 2, modRatio: 3.01, index: 0.7, ampEnv: env(0.002, 0.55, 0.1, 0.3), cutoff: 9800 }), { description: 'Caixinha de música barata e feliz.', reverb: 0.2, delay: 0.12 }),
  patch('204', 'ÓRGÃO DE IGREJA', 'keys', synthConfig({ oscillators: [osc('square', 0, 0, 0.5), osc('triangle', 1, 4, 0.42), osc('sine', 2, -3, 0.24)], subLevel: 0.28, filterType: 'lowpass', cutoff: 4200, resonance: 1.2, filterEnvAmount: 0.2, ampEnv: env(0.01, 0.1, 1, 0.18), filterEnv: env(0.01, 0.1, 1, 0.2), chorus: 0.38, drive: 0.08 }), { description: 'Sustentado, cheio e com coro.', reverb: 0.4, delay: 0.1 }),
  patch('205', 'CRAVO BARROCO', 'keys', synthConfig({ oscillators: [osc('sawtooth', 0, 0, 0.55), osc('square', 1, 7, 0.3)], subLevel: 0.12, filterType: 'lowpass', cutoff: 3200, resonance: 2.4, filterEnvAmount: 2.2, ampEnv: env(0.002, 0.4, 0.12, 0.24), filterEnv: env(0.002, 0.2, 0.15, 0.2), drive: 0.04 }), { description: 'Cordas metálicas pinçadas.', reverb: 0.24, delay: 0.06 }),
  patch('206', 'CELESTA', 'keys', fmConfig({ ratio: 2, modRatio: 4, index: 0.9, ampEnv: env(0.001, 1.4, 0.03, 0.8), cutoff: 12000 }), { description: 'Estrelas de vidro em oitavas altas.', reverb: 0.36, delay: 0.18 }),

  patch('301', 'SUB TERREMOTO', 'bass', synthConfig({ oscillators: [osc('sine', 0, 0, 0.8)], subLevel: 0.65, filterType: 'lowpass', cutoff: 420, resonance: 0.8, filterEnvAmount: 0.3, ampEnv: env(0.006, 0.2, 0.8, 0.12), mono: true, legato: true, glide: 0.02, drive: 0.12 }), { description: 'Grave limpo para o peso do beat.', reverb: 0.02, delay: 0 }),
  patch('302', 'REESE NOTURNO', 'bass', synthConfig({ oscillators: [osc('sawtooth', 0, -14, 0.6), osc('sawtooth', 0, 15, 0.6)], subLevel: 0.35, filterType: 'lowpass', cutoff: 720, resonance: 4.2, filterEnvAmount: 1.1, ampEnv: env(0.02, 0.3, 0.85, 0.18), filterEnv: env(0.02, 0.5, 0.25, 0.3), chorus: 0.25, mono: true, legato: true, glide: 0.03, drive: 0.22 }), { description: 'Dois serrotes em movimento, estilo drum & bass.', reverb: 0.06, delay: 0.04 }),
  patch('303', 'FUNK 303', 'bass', synthConfig({ oscillators: [osc('sawtooth', 0, 0, 0.7)], subLevel: 0.18, filterType: 'lowpass', cutoff: 560, resonance: 16, filterEnvAmount: 3.4, ampEnv: env(0.002, 0.24, 0.16, 0.12), filterEnv: env(0.002, 0.16, 0.05, 0.12), mono: true, legato: false, glide: 0.035, drive: 0.42 }), { description: 'Acid 303 com ressonância e drive.', reverb: 0.05, delay: 0.08 }),
  patch('304', 'BAIXO ACÚSTICO', 'bass', synthConfig({ oscillators: [osc('triangle', 0, 0, 0.65), osc('sine', -1, 0, 0.5)], subLevel: 0.25, filterType: 'lowpass', cutoff: 1150, resonance: 1.6, filterEnvAmount: 1.2, ampEnv: env(0.008, 0.55, 0.22, 0.22), filterEnv: env(0.008, 0.32, 0.1, 0.2), mono: true, legato: true, glide: 0.012, drive: 0.05 }), { description: 'Dedilhado redondo com queda rápida.', reverb: 0.1, delay: 0 }),
  patch('305', 'TRAP 808', 'bass', synthConfig({ oscillators: [osc('sine', 0, 0, 0.9)], subLevel: 0.4, filterType: 'lowpass', cutoff: 380, resonance: 0.6, filterEnvAmount: 0.5, ampEnv: env(0.004, 0.4, 0.5, 0.6), mono: true, legato: true, glide: 0.08, drive: 0.2 }), { description: '808 longa, com glide entre notas.', reverb: 0.03, delay: 0.05 }),

  patch('401', 'NEON LEAD', 'lead', synthConfig({ oscillators: [osc('sawtooth', 0, -8, 0.5), osc('sawtooth', 0, 8, 0.5), osc('square', 1, 0, 0.2)], subLevel: 0.1, filterType: 'lowpass', cutoff: 3600, resonance: 3.5, filterEnvAmount: 1.8, ampEnv: env(0.01, 0.18, 0.68, 0.22), filterEnv: env(0.005, 0.25, 0.45, 0.3), chorus: 0.2, unison: 2, spread: 0.5, drive: 0.1 }), { description: 'Serrote brilhante para melodia e solo.', reverb: 0.22, delay: 0.28 }),
  patch('402', 'ACID 303', 'lead', synthConfig({ oscillators: [osc('sawtooth', 0, 0, 0.75)], subLevel: 0.1, filterType: 'lowpass', cutoff: 820, resonance: 18, filterEnvAmount: 3.8, ampEnv: env(0.003, 0.2, 0.2, 0.1), filterEnv: env(0.003, 0.14, 0.04, 0.08), mono: true, glide: 0.028, drive: 0.48 }), { description: 'Linha ácida, cortante e ressonante.', reverb: 0.06, delay: 0.22 }),
  patch('403', 'FLAUTA ANALÓGICA', 'lead', synthConfig({ oscillators: [osc('sine', 0, 0, 0.7), osc('triangle', 1, 3, 0.18)], noiseLevel: 0.06, filterType: 'lowpass', cutoff: 3200, resonance: 1.2, filterEnvAmount: 0.5, ampEnv: env(0.055, 0.2, 0.8, 0.3), filterEnv: env(0.05, 0.3, 0.7, 0.3), lfoRate: 5.2, lfoPitch: 0.035, chorus: 0.1 }), { description: 'Sopro doce com vibrato.', reverb: 0.28, delay: 0.18 }),
  patch('404', 'TROMPETE DE RUA', 'lead', synthConfig({ oscillators: [osc('sawtooth', 0, 0, 0.65), osc('square', 0, 6, 0.24)], filterType: 'lowpass', cutoff: 1900, resonance: 2.8, filterEnvAmount: 2.2, ampEnv: env(0.025, 0.2, 0.75, 0.2), filterEnv: env(0.02, 0.25, 0.5, 0.2), lfoRate: 4.2, lfoPitch: 0.018, drive: 0.18 }), { description: 'Metais com ataque e vibrato de banda.', reverb: 0.2, delay: 0.12 }),
  patch('405', 'THEREMIN', 'lead', synthConfig({ oscillators: [osc('sine', 0, 0, 0.9)], filterType: 'lowpass', cutoff: 5200, resonance: 0.8, filterEnvAmount: 0, ampEnv: env(0.18, 0.2, 0.9, 0.45), lfoRate: 6, lfoPitch: 0.09, mono: true, legato: true, glide: 0.16, chorus: 0.28 }), { description: 'Deslize fantasmagórico sem teclas presas.', reverb: 0.46, delay: 0.24 }),

  patch('501', 'VIDRO FRIO', 'pad', synthConfig({ oscillators: [osc('sawtooth', 0, -7, 0.32), osc('triangle', 0, 7, 0.34), osc('sine', 1, 0, 0.18)], subLevel: 0.1, noiseLevel: 0.02, filterType: 'lowpass', cutoff: 2300, resonance: 2.2, filterEnvAmount: 0.6, ampEnv: env(1.1, 1.8, 0.75, 2.8), filterEnv: env(1.4, 2, 0.4, 2.4), lfoRate: 0.18, lfoFilter: 0.18, chorus: 0.52, spread: 0.7, volume: 0.68 }), { description: 'Pad de vidro, lento e espaçoso.', reverb: 0.58, delay: 0.24 }),
  patch('502', 'CORAL SINTÉTICO', 'pad', synthConfig({ oscillators: [osc('triangle', 0, -5, 0.38), osc('sine', 0, 5, 0.42), osc('triangle', 1, 0, 0.16)], noiseLevel: 0.03, filterType: 'lowpass', cutoff: 2600, resonance: 1.1, filterEnvAmount: 0.3, ampEnv: env(0.8, 1.2, 0.9, 1.6), lfoRate: 0.32, lfoPitch: 0.012, chorus: 0.65, spread: 0.8, volume: 0.66 }), { description: 'Vozes sintéticas para acordes longos.', reverb: 0.62, delay: 0.18 }),
  patch('503', 'CINEMA 84', 'pad', synthConfig({ oscillators: [osc('sawtooth', 0, -9, 0.4), osc('sawtooth', 0, 9, 0.4), osc('square', -1, 0, 0.16)], filterType: 'lowpass', cutoff: 1700, resonance: 3.2, filterEnvAmount: 0.9, ampEnv: env(0.9, 1.4, 0.7, 2.2), filterEnv: env(1.2, 1.8, 0.5, 2), lfoRate: 0.22, lfoFilter: 0.12, chorus: 0.4, spread: 0.65, volume: 0.67 }), { description: 'Serrotes largos de trilha dos anos 80.', reverb: 0.5, delay: 0.3 }),
  patch('504', 'NEBLINA', 'pad', synthConfig({ oscillators: [osc('sine', 0, 0, 0.5), osc('triangle', 0, 12, 0.22)], noiseLevel: 0.09, filterType: 'lowpass', cutoff: 1400, resonance: 0.8, filterEnvAmount: 0.4, ampEnv: env(1.6, 2.4, 0.8, 3.4), filterEnv: env(2, 2.6, 0.4, 3), lfoRate: 0.12, lfoFilter: 0.24, chorus: 0.3, volume: 0.6 }), { description: 'Textura de névoa para respirar entre seções.', reverb: 0.72, delay: 0.36 }),

  patch('601', 'MARIMBA', 'pluck', synthConfig({ oscillators: [osc('sine', 0, 0, 0.7), osc('triangle', 1, 5, 0.22)], filterType: 'lowpass', cutoff: 6200, resonance: 1.5, filterEnvAmount: 1.6, ampEnv: env(0.002, 0.42, 0.02, 0.24), filterEnv: env(0.002, 0.25, 0.02, 0.2), drive: 0.03 }), { description: 'Madeira quente e percussiva.', reverb: 0.2, delay: 0.12 }),
  patch('602', 'KALIMBA', 'pluck', synthConfig({ oscillators: [osc('triangle', 0, 0, 0.6), osc('sine', 1, 2, 0.25)], filterType: 'lowpass', cutoff: 4000, resonance: 2.8, filterEnvAmount: 2, ampEnv: env(0.001, 0.5, 0.03, 0.4), filterEnv: env(0.001, 0.16, 0.02, 0.2), glide: 0.01 }), { description: 'Lâminas metálicas com cauda curta.', reverb: 0.3, delay: 0.16 }),
  patch('603', 'GUITARRA FANTASMA', 'pluck', synthConfig({ oscillators: [osc('sawtooth', 0, -4, 0.45), osc('square', 0, 5, 0.24)], subLevel: 0.08, filterType: 'lowpass', cutoff: 1800, resonance: 4.4, filterEnvAmount: 2.8, ampEnv: env(0.002, 0.5, 0.1, 0.3), filterEnv: env(0.002, 0.3, 0.04, 0.2), drive: 0.16 }), { description: 'Cordas picadas com filtro e drive.', reverb: 0.24, delay: 0.22 }),
  patch('604', 'HARPA DE VIDRO', 'pluck', synthConfig({ oscillators: [osc('sine', 0, 0, 0.6), osc('sine', 1, 7, 0.24), osc('triangle', 2, -5, 0.1)], filterType: 'lowpass', cutoff: 9000, resonance: 1.2, filterEnvAmount: 0.8, ampEnv: env(0.002, 1.1, 0.04, 0.8), filterEnv: env(0.002, 0.4, 0.1, 0.3), chorus: 0.22 }), { description: 'Arpejos cristalinos e longos.', reverb: 0.4, delay: 0.26 }),

  patch('701', 'SIRENE', 'fx', synthConfig({ oscillators: [osc('sawtooth', 0, 0, 0.55), osc('square', 0, 7, 0.25)], filterType: 'bandpass', cutoff: 1800, resonance: 7, filterEnvAmount: 1.2, ampEnv: env(0.02, 0.3, 0.8, 0.3), lfoRate: 0.8, lfoPitch: 0.5, mono: true, glide: 0.12, drive: 0.2, volume: 0.6 }), { description: 'Alarme de pista com LFO lento.', reverb: 0.22, delay: 0.18 }),
  patch('702', 'TAÇA CANTANTE', 'fx', synthConfig({ oscillators: [osc('sine', 0, 0, 0.55), osc('sine', 2, 9, 0.18)], filterType: 'lowpass', cutoff: 7800, resonance: 3, filterEnvAmount: 0.3, ampEnv: env(0.35, 1.8, 0.55, 2.8), lfoRate: 3.8, lfoPitch: 0.014, chorus: 0.4, volume: 0.58 }), { description: 'Ressonância de taça com dedo molhado.', reverb: 0.6, delay: 0.28 }),
  patch('703', 'PERCUSSÃO METÁLICA', 'fx', synthConfig({ oscillators: [osc('square', 2, 0, 0.35), osc('sawtooth', 3, 11, 0.22)], noiseLevel: 0.15, filterType: 'highpass', cutoff: 1400, resonance: 4.5, filterEnvAmount: 1.4, ampEnv: env(0.001, 0.24, 0.02, 0.18), filterEnv: env(0.001, 0.14, 0.02, 0.1), volume: 0.55 }), { description: 'Golpes metálicos para acentos.', reverb: 0.28, delay: 0.2 }),

  patch('801', 'SAMPLER LIVRE', 'sampler', samplerConfig([]), { description: 'Mapeie seus próprios samples em cada tecla.', reverb: 0.2, delay: 0.14 }),
  patch('802', 'KIT MELÓDICO', 'sampler', samplerConfig(MELODIC_ZONES), { description: 'Marimba, sino, vidro, coral e cordas por faixa de teclas.', reverb: 0.3, delay: 0.2 }),
];

export const ALL_PATCHES = FACTORY_PATCHES;

export function findPatch(idOrCode: string): Patch | undefined {
  return ALL_PATCHES.find((item) => item.id === idOrCode || item.code === idOrCode);
}

export function patchesByCategory(category: PatchCategory): Patch[] {
  return ALL_PATCHES.filter((item) => item.category === category);
}

export function randomPatch(): Patch {
  return ALL_PATCHES[Math.floor(Math.random() * ALL_PATCHES.length)];
}

export const CATEGORY_LABELS: Record<PatchCategory, string> = {
  drums: 'Bateria',
  keys: 'Teclas',
  bass: 'Baixo',
  lead: 'Lead',
  pad: 'Pad',
  pluck: 'Pulse / Pluck',
  fx: 'Efeitos',
  sampler: 'Sampler',
};
