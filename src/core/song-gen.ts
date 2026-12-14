/**
 * Learning mode: composes a short song (backing track + lead + drums), writes
 * lyrics for it and builds a matching chart, all locally with an
 * OfflineAudioContext.
 */

import { noteName } from '../util';
import { ROOTS, SCALES } from './theory';
import type { LyricLine, SectionInfo } from './song-analysis';
import { buildLessonChart, type TrainerChart, type TrainerDifficulty } from './trainer-chart';

export type LearnGenre = 'rap' | 'boombap' | 'trap' | 'mpb' | 'sertanejo' | 'funk';

export const LEARN_GENRES: { id: LearnGenre; label: string; hint: string }[] = [
  { id: 'rap', label: 'Rap', hint: 'beat seco e verso falado' },
  { id: 'boombap', label: 'Boom bap', hint: 'sample quente e caixa gorda' },
  { id: 'trap', label: 'Trap', hint: '808, hats rápidos e espaço' },
  { id: 'mpb', label: 'MPB', hint: 'acordes abertos e melodia' },
  { id: 'sertanejo', label: 'Sertanejo', hint: 'viola e batida de modão' },
  { id: 'funk', label: 'Funk', hint: 'grave pesado e tamborzão' },
];

export interface GeneratedSong {
  title: string;
  genre: LearnGenre;
  genreLabel: string;
  bpm: number;
  keyRoot: number;
  keyLabel: string;
  theme: string;
  seed: number;
  buffer: AudioBuffer;
  chart: TrainerChart;
  lyrics: LyricLine[];
  sections: SectionInfo[];
}

interface GenreProfile {
  bpm: number;
  scale: string;
  progression: number[];
  kick: string;
  snare: string;
  hat: string;
  hatDiv: 8 | 16;
  bass: 'long' | 'sync' | '808' | 'walk';
  pad: number;
  lead: number;
  swing: number;
}

const PROFILES: Record<LearnGenre, GenreProfile> = {
  rap: {
    bpm: 92,
    scale: 'minor',
    progression: [0, 5, 3, 4],
    kick: 'x..x..x...x..x..',
    snare: '....x.......x...',
    hat: 'x.x.x.x.x.x.x.x.',
    hatDiv: 8,
    bass: 'long',
    pad: 0.14,
    lead: 0.22,
    swing: 0.02,
  },
  boombap: {
    bpm: 88,
    scale: 'dorian',
    progression: [0, 3, 4, 5],
    kick: 'x.....x.x..x....',
    snare: '....x.......x...',
    hat: 'x.x.x.x.x.x.x.x.',
    hatDiv: 8,
    bass: 'walk',
    pad: 0.16,
    lead: 0.18,
    swing: 0.035,
  },
  trap: {
    bpm: 140,
    scale: 'phrygian',
    progression: [0, 5, 3, 1],
    kick: 'x.....x...x.....',
    snare: '....x.......x...',
    hat: 'xxxxxxxxxxxxxxxx',
    hatDiv: 16,
    bass: '808',
    pad: 0.1,
    lead: 0.2,
    swing: 0,
  },
  mpb: {
    bpm: 78,
    scale: 'major',
    progression: [1, 4, 0, 5],
    kick: 'x.......x.......',
    snare: '....x.......x...',
    hat: '..x...x...x...x.',
    hatDiv: 8,
    bass: 'walk',
    pad: 0.22,
    lead: 0.26,
    swing: 0.015,
  },
  sertanejo: {
    bpm: 104,
    scale: 'major',
    progression: [0, 4, 5, 3],
    kick: 'x...x...x...x...',
    snare: '....x.......x...',
    hat: 'x...x...x...x...',
    hatDiv: 8,
    bass: 'sync',
    pad: 0.18,
    lead: 0.24,
    swing: 0.01,
  },
  funk: {
    bpm: 128,
    scale: 'minor',
    progression: [0, 6, 5, 4],
    kick: 'x..x..x...x.x...',
    snare: '..x.....x...x.x.',
    hat: 'x.x.x.x.x.x.x.x.',
    hatDiv: 8,
    bass: 'sync',
    pad: 0.08,
    lead: 0.16,
    swing: 0,
  },
};

const THEMES = [
  'a cidade que não dorme',
  'saudade de quem ficou',
  'correr atrás do sonho',
  'o primeiro amor',
  'fé em meio ao caos',
  'dinheiro, rua e família',
  'recomeçar do zero',
  'a noite de São Paulo',
];

const HOOKS: Record<LearnGenre, string[][]> = {
  rap: [
    ['Não é só sobre {tema}, é sobre o que eu virei', 'Cada linha é um pedaço do que eu não contei', 'Se a memória pesa, a rima me segura', 'Transformo o que doeu em batida que cura'],
    ['Eu escrevo {tema} no meio do caos', 'Se o mundo não escuta, meu verso é a voz', 'Cada sílaba é tijolo, cada pausa é suor', 'E o que era ferida virou labirinto de cor'],
  ],
  boombap: [
    ['Sobre {tema} eu escrevo no caderno', 'Cada página um passo, cada rima um inferno', 'Mas se o groove me chama, eu atendo na hora', 'Boom bap na veia, a memória não chora'],
    ['Amarro {tema} num compasso de vinil', 'O que era pesadelo virou verso de abril', 'Se o tempo é um sample, eu recorto o melhor', 'E devolvo pro mundo um pedaço do amor'],
  ],
  trap: [
    ['{tema} no pulso, diamante no olhar', 'Eu conto em verso o que a rua me dá', 'Se o beat é o cavalo, minha voz é o freio', 'Eu vim pra tomar o que é meu, sem receio'],
    ['Cem mil na cabeça, {tema} na veia', 'A noite é comprida, a ambição é cadeia', 'Se me perguntam de onde eu vim', 'Eu aponto pro beat e digo: é daqui'],
  ],
  mpb: [
    ['O que eu sei de {tema} cabe num refrão', 'Voa com o vento, volta como canção', 'Se a saudade aperta, eu deixo ela dançar', 'Que o tempo é maestro e eu vim pra cantar'],
    ['A luz da varanda desenha {tema}', 'O mar guarda a rima, a noite é poema', 'Se é dor ou é festa, eu não vou separar', 'Eu abro a janela e deixo o mundo entrar'],
  ],
  sertanejo: [
    ['Falo de {tema} com o peito na mão', 'É modão de verdade, não é ilusão', 'Se a viola chora, eu choro também', 'Mas amar de novo é o que me faz bem'],
    ['{tema} na estrada, poeira e cansaço', 'Levo teu nome colado no abraço', 'Se a lua é de ouro e o céu é de papel', 'Eu volto pra casa no meio do mel'],
  ],
  funk: [
    ['É sobre {tema}, é sobre o que nós vive', 'O baile não pergunta, o beat me descreve', 'Se tu me vê na pista é porque eu sou daqui', 'Chego chegando e não peço pra ficar aqui'],
    ['Tem {tema} no ar, tem suor na parede', 'A massa não para, ninguém se arrepende', 'Se o grave é o rei, eu sou a coroa', 'Bota mais um e joga na pessoa'],
  ],
};

const COUPLETS: Record<LearnGenre, string[]> = {
  rap: [
    'A rua me ensinou a não parar no meio do caminho|Cada cicatriz que eu carrego virou parte do meu ninho',
    'Eu venho do corre, da fila e do suor|Se hoje eu brilho é porque eu não esqueci o valor',
    'O beat é a base, a mente é o alicerce|Enquanto uns desistem, a minha voz permanece',
  ],
  boombap: [
    'Vinil na veia, poeira no caixote|A alma do groove é o meu alicate',
    'Microfone velho, fita cassete|O tempo não apaga o que a rima promete',
    'Caneta no caderno, o peito no compasso|Se o mundo fecha a porta, eu invento outro espaço',
  ],
  trap: [
    'Bolso cheio de sonho, pente cheio de flow|Quem duvidou da minha história hoje canta o meu show',
    '808 no peito, a mente no espaço|Gasto o que ganhei, mas não gasto o que eu passo',
    'Meu verso é tijolo, minha voz é cimento|Levanto o que caiu com o tempo que eu não lamento',
  ],
  mpb: [
    'O mar guardou a minha canção|A areia escreveu teu nome no chão',
    'Luz de vela, saudade na varanda|O tempo passa e a saudade não anda',
    'Se a noite foi longa, o amanhecer é meu|Ninguém me deu o mapa, eu desenhei o que é meu',
  ],
  sertanejo: [
    'A saudade bateu na porta com teu cheiro|Deixei a janela aberta pro teu retrato no espelho',
    'Modão de dor, viola no chiado|Coração de boi, mas peito apaixonado',
    'No bolso pouco dinheiro, na cabeça muita ideia|A rima é a ponte entre a fazenda e a plateia',
  ],
  funk: [
    'Tá todo mundo no grau, o baile não para|Se tu olha pra mim, eu já sei a tua cara',
    'Grave na caixa, a pista no chão|Quem veio pra dançar não pede permissão',
    'A rua me ensinou a não parar no meio do caminho|Cada cicatriz que eu carrego virou parte do meu ninho',
  ],
};

function makeRandom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(items: T[], random: () => number): T {
  return items[Math.floor(random() * items.length) % items.length];
}

function scaleNotes(root: number, scaleId: string) {
  const scale = SCALES.find((item) => item.id === scaleId) ?? SCALES[0];
  return scale.intervals;
}

function chordFor(root: number, intervals: number[], degree: number, octave = 4) {
  const base = root + (octave + 1) * 12;
  return [0, 2, 4].map((step) => {
    const index = degree + step;
    const oct = Math.floor(index / intervals.length);
    return base + intervals[((index % intervals.length) + intervals.length) % intervals.length] + oct * 12;
  });
}

function noiseBuffer(ctx: BaseAudioContext, seconds: number, random: () => number) {
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = random() * 2 - 1;
  return buffer;
}

function kick(ctx: BaseAudioContext, when: number, gain: number, out: AudioNode) {
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(150, when);
  osc.frequency.exponentialRampToValueAtTime(46, when + 0.12);
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.exponentialRampToValueAtTime(gain, when + 0.005);
  amp.gain.exponentialRampToValueAtTime(0.0001, when + 0.26);
  osc.connect(amp).connect(out);
  osc.start(when);
  osc.stop(when + 0.3);
}

function snare(ctx: BaseAudioContext, when: number, gain: number, out: AudioNode, noise: AudioBuffer) {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = 1900;
  filter.Q.value = 0.9;
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(gain, when);
  amp.gain.exponentialRampToValueAtTime(0.0001, when + 0.16);
  src.connect(filter).connect(amp).connect(out);
  src.start(when);
  src.stop(when + 0.2);
  const body = ctx.createOscillator();
  const bodyAmp = ctx.createGain();
  body.type = 'triangle';
  body.frequency.setValueAtTime(190, when);
  body.frequency.exponentialRampToValueAtTime(140, when + 0.08);
  bodyAmp.gain.setValueAtTime(gain * 0.5, when);
  bodyAmp.gain.exponentialRampToValueAtTime(0.0001, when + 0.1);
  body.connect(bodyAmp).connect(out);
  body.start(when);
  body.stop(when + 0.12);
}

function hat(ctx: BaseAudioContext, when: number, gain: number, out: AudioNode, noise: AudioBuffer, open = false) {
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const filter = ctx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = 7200;
  const amp = ctx.createGain();
  const length = open ? 0.16 : 0.035;
  amp.gain.setValueAtTime(gain, when);
  amp.gain.exponentialRampToValueAtTime(0.0001, when + length);
  src.connect(filter).connect(amp).connect(out);
  src.start(when);
  src.stop(when + length + 0.02);
}

function bassNote(ctx: BaseAudioContext, when: number, duration: number, freq: number, gain: number, out: AudioNode, style: GenreProfile['bass']) {
  const osc = ctx.createOscillator();
  const filter = ctx.createBiquadFilter();
  const amp = ctx.createGain();
  osc.type = style === '808' ? 'sine' : 'sawtooth';
  osc.frequency.setValueAtTime(freq, when);
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(style === '808' ? 240 : 420, when);
  filter.Q.value = style === '808' ? 2 : 0.8;
  const attack = style === '808' ? 0.012 : 0.02;
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.exponentialRampToValueAtTime(gain, when + attack);
  amp.gain.setValueAtTime(gain, when + duration * 0.62);
  amp.gain.exponentialRampToValueAtTime(0.0001, when + duration);
  osc.connect(filter).connect(amp).connect(out);
  osc.start(when);
  osc.stop(when + duration + 0.05);
}

function padChord(ctx: BaseAudioContext, when: number, duration: number, notes: number[], gain: number, out: AudioNode) {
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.setValueAtTime(900, when);
  filter.frequency.linearRampToValueAtTime(1500, when + duration * 0.5);
  filter.Q.value = 0.7;
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.exponentialRampToValueAtTime(gain, when + 0.25);
  amp.gain.setValueAtTime(gain, when + duration * 0.7);
  amp.gain.exponentialRampToValueAtTime(0.0001, when + duration);
  filter.connect(amp).connect(out);
  for (const midi of notes) {
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
    osc.detune.value = (midi % 3 - 1) * 6;
    osc.connect(filter);
    osc.start(when);
    osc.stop(when + duration + 0.05);
  }
}

function leadNote(ctx: BaseAudioContext, when: number, duration: number, midi: number, gain: number, out: AudioNode, style: LearnGenre) {
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  osc.type = style === 'mpb' || style === 'sertanejo' ? 'triangle' : 'square';
  osc.frequency.value = 440 * Math.pow(2, (midi - 69) / 12);
  filter.type = 'lowpass';
  filter.frequency.value = style === 'trap' ? 2200 : 1600;
  filter.Q.value = 0.9;
  amp.gain.setValueAtTime(0.0001, when);
  amp.gain.exponentialRampToValueAtTime(gain, when + 0.01);
  amp.gain.setValueAtTime(gain, when + Math.max(0.02, duration * 0.6));
  amp.gain.exponentialRampToValueAtTime(0.0001, when + duration);
  osc.connect(filter).connect(amp).connect(out);
  osc.start(when);
  osc.stop(when + duration + 0.03);
}

function fill(text: string, theme: string) {
  return text.replace(/\{tema\}/g, theme);
}

export async function generateSong(
  ctx: AudioContext,
  options: { genre: LearnGenre; difficulty: TrainerDifficulty; seed?: number },
): Promise<GeneratedSong> {
  const seed = Number.isFinite(options.seed) ? Number(options.seed) >>> 0 : (Math.random() * 0xffffffff) >>> 0;
  const random = makeRandom(seed);
  const profile = PROFILES[options.genre];
  const bpm = profile.bpm + Math.round((random() - 0.5) * 10);
  const keyRoot = Math.floor(random() * 12);
  const intervals = scaleNotes(keyRoot, profile.scale);
  const theme = pick(THEMES, random);
  const genreLabel = LEARN_GENRES.find((item) => item.id === options.genre)!.label;
  const bars = 16;
  const beatsPerBar = 4;
  const beat = 60 / bpm;
  const barDuration = beat * beatsPerBar;
  const duration = bars * barDuration + 0.5;
  const sampleRate = ctx.sampleRate;
  const offline = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate);
  const randomNoise = noiseBuffer(offline, 1.2, random);

  const master = offline.createGain();
  master.gain.value = 0.72;
  const comp = offline.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 3;
  comp.attack.value = 0.004;
  comp.release.value = 0.2;
  master.connect(comp).connect(offline.destination);

  const drumBus = offline.createGain();
  drumBus.gain.value = 0.9;
  drumBus.connect(master);
  const musicBus = offline.createGain();
  musicBus.gain.value = 0.85;
  musicBus.connect(master);

  const events: { time: number; midi: number; kind: 'melody' | 'kick' | 'snare' | 'hat' }[] = [];
  const sectionDefs: { label: string; bars: number }[] = [
    { label: 'Intro', bars: 2 },
    { label: 'Verso', bars: 4 },
    { label: 'Refrão', bars: 4 },
    { label: 'Verso', bars: 4 },
    { label: 'Refrão', bars: 2 },
  ];
  const sections: SectionInfo[] = [];
  let sectionBar = 0;
  for (const def of sectionDefs) {
    sections.push({ start: sectionBar * barDuration, end: (sectionBar + def.bars) * barDuration, label: def.label, energy: def.label === 'Refrão' ? 1 : 0.6 });
    sectionBar += def.bars;
  }

  for (let bar = 0; bar < bars; bar++) {
    const start = bar * barDuration;
    const degree = profile.progression[bar % profile.progression.length];
    const chord = chordFor(keyRoot, intervals, degree, 4);
    const section = sections.find((item) => start >= item.start && start < item.end) ?? sections[0];
    const isChorus = section.label === 'Refrão';
    const isIntro = section.label === 'Intro';
    const intensity = isIntro ? 0.55 : isChorus ? 1 : 0.8;
    // Chords every bar, held.
    padChord(offline, start, barDuration * 0.95, chord, profile.pad * (isChorus ? 1.2 : 1), musicBus);
    // Bass.
    const rootMidi = chord[0] - 24;
    if (profile.bass === '808') {
      bassNote(offline, start, barDuration * 0.8, 440 * Math.pow(2, (rootMidi - 69) / 12), 0.4, musicBus, '808');
      bassNote(offline, start + barDuration * 0.75, barDuration * 0.35, 440 * Math.pow(2, (rootMidi - 69) / 12), 0.32, musicBus, '808');
    } else if (profile.bass === 'walk') {
      for (let step = 0; step < 4; step++) {
        const midi = rootMidi + (step === 3 ? 7 : step === 2 ? 3 : 0);
        bassNote(offline, start + step * beat, beat * 0.9, 440 * Math.pow(2, (midi - 69) / 12), 0.3, musicBus, 'walk');
      }
    } else if (profile.bass === 'sync') {
      for (const offset of [0, 1.5, 2.5, 3]) {
        bassNote(offline, start + offset * beat, beat * 0.5, 440 * Math.pow(2, (rootMidi - 69) / 12), 0.32, musicBus, 'sync');
      }
    } else {
      bassNote(offline, start, barDuration * 0.9, 440 * Math.pow(2, (rootMidi - 69) / 12), 0.34, musicBus, 'long');
    }

    // Drums from 16-step patterns.
    for (let step = 0; step < 16; step++) {
      const t = start + (step / 16) * barDuration + (step % 2 ? profile.swing : 0);
      if (profile.kick[step] === 'x') {
        kick(offline, t, 0.95 * intensity, drumBus);
        events.push({ time: t, midi: 36, kind: 'kick' });
      }
      if (profile.snare[step] === 'x') {
        snare(offline, t, 0.5 * intensity, drumBus, randomNoise);
        events.push({ time: t, midi: 38, kind: 'snare' });
      }
      const hatStep = profile.hatDiv === 8 ? step / 2 : step;
      if (Number.isInteger(hatStep) && profile.hat[hatStep] === 'x') {
        hat(offline, t, 0.16 * intensity, drumBus, randomNoise, step === 14);
        events.push({ time: t, midi: 42, kind: 'hat' });
      }
    }

    // Lead motif: two short phrases per bar, denser in the chorus.
    const motif = [0, 2, 4, 3, 5, 4, 2, 1];
    const count = isIntro ? 2 : isChorus ? 5 : 4;
    for (let i = 0; i < count; i++) {
      const step = i * 2 + (isChorus ? 0 : 1);
      if (step >= 8) break;
      const degreeIndex = motif[(bar * 3 + step) % motif.length];
      const octave = i > 3 ? 1 : 0;
      const midi = 60 + keyRoot + intervals[degreeIndex % intervals.length] + octave * 12;
      const when = start + (step / 8) * barDuration;
      leadNote(offline, when, beat * 0.45, midi, profile.lead * intensity, musicBus, options.genre);
      events.push({ time: when, midi, kind: 'melody' });
    }
  }

  const buffer = await offline.startRendering();

  // Lyrics: hook + verse lines timed to the sections.
  const hook = fill(pick(HOOKS[options.genre], random)[0], theme);
  const hookLines = pick(HOOKS[options.genre], random).map((line) => fill(line, theme));
  const couplet = pick(COUPLETS[options.genre], random).split('|');
  const verseLines = [couplet[0], couplet[1], fill('Sobre {tema} eu sigo compondo', theme), pick(COUPLETS[options.genre], random).split('|')[0]];
  const lyrics: LyricLine[] = [];
  for (const section of sections) {
    const lines = section.label === 'Refrão' ? hookLines : section.label === 'Intro' ? [hook] : verseLines;
    const span = section.end - section.start;
    lines.forEach((text, index) => lyrics.push({ time: section.start + (index / lines.length) * span, text }));
  }

  const melodyEvents = events.filter((event) => event.kind === 'melody');
  const chartEvents = events.filter((event) => event.kind !== 'hat');
  const chart = buildLessonChart({
    title: `${genreLabel} · ${ROOTS[keyRoot]} · ${theme}`,
    subtitle: `${bpm} BPM · semente ${seed} · toque as teclas na ordem`,
    bpm,
    notes: chartEvents.map((event) => ({ time: event.time, midi: event.midi })),
    lyrics,
    difficulty: options.difficulty,
  });
  chart.duration = duration;
  chart.sections = sections;
  chart.source = 'generated';
  chart.subtitle = `${bpm} BPM · ${ROOTS[keyRoot]} · ${genreLabel} · ${options.difficulty}`;
  // Always keep at least a melody line in the chart.
  if (!chart.notes.length && melodyEvents.length) {
    chart.notes = melodyEvents.map((event, index) => ({ time: event.time, lane: index % 5, midi: event.midi, kind: 'melody', strength: 0.8 }));
  }
  return {
    title: `${theme} · ${genreLabel}`,
    genre: options.genre,
    genreLabel,
    bpm,
    keyRoot,
    keyLabel: `${ROOTS[keyRoot]} ${profile.scale}`,
    theme,
    seed,
    buffer,
    chart,
    lyrics,
    sections,
  };
}

export function describeEvents(notes: { time: number; midi: number }[]) {
  return notes.map((note) => `${note.time.toFixed(2)}s ${noteName(note.midi)}`).join(' · ');
}
