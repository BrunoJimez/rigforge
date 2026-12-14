/**
 * Song analysis for the Trainer ("Guitar Hero" mode).
 *
 * Takes a decoded AudioBuffer and extracts the musical skeleton: tempo and
 * beat grid, key, chord progression, sections, a monophonic melody line, drum
 * hits and lyric timing. Everything runs locally with an FFT and simple
 * music-information-retrieval heuristics - no model, no network.
 */

import { clamp } from '../util';
import { ROOTS } from './theory';

export interface LyricLine {
  time: number;
  text: string;
}

export interface SectionInfo {
  start: number;
  end: number;
  label: string;
  energy: number;
}

export interface MelodyNote {
  time: number;
  duration: number;
  midi: number;
  energy: number;
}

export type DrumKind = 'kick' | 'snare' | 'hat' | 'other';

export interface DrumHit {
  time: number;
  kind: DrumKind;
  strength: number;
}

export interface ChordInfo {
  time: number;
  end: number;
  symbol: string;
  root: number;
  quality: 'major' | 'minor' | 'dom7' | 'min7';
  confidence: number;
}

export interface SongAnalysis {
  duration: number;
  sampleRate: number;
  bpm: number;
  beatOffset: number;
  barOffsetBeats: number;
  beatsPerBar: number;
  key: { root: number; mode: 'major' | 'minor'; confidence: number; label: string };
  chords: ChordInfo[];
  sections: SectionInfo[];
  melody: MelodyNote[];
  drums: DrumHit[];
  lyrics: LyricLine[];
  peaks: Float32Array;
  summary: string[];
  frameRate: number;
}

/* --------------------------------------------------------------------- FFT */

class FFT {
  readonly size: number;
  private cos: Float32Array;
  private sin: Float32Array;
  private reverse: Uint32Array;

  constructor(size: number) {
    this.size = size;
    this.cos = new Float32Array(size / 2);
    this.sin = new Float32Array(size / 2);
    for (let i = 0; i < size / 2; i++) {
      this.cos[i] = Math.cos((-2 * Math.PI * i) / size);
      this.sin[i] = Math.sin((-2 * Math.PI * i) / size);
    }
    this.reverse = new Uint32Array(size);
    const bits = Math.round(Math.log2(size));
    for (let i = 0; i < size; i++) {
      let r = 0;
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
      this.reverse[i] = r;
    }
  }

  transform(re: Float32Array, im: Float32Array) {
    const n = this.size;
    for (let i = 0; i < n; i++) {
      const j = this.reverse[i];
      if (j > i) {
        let t = re[i];
        re[i] = re[j];
        re[j] = t;
        t = im[i];
        im[i] = im[j];
        im[j] = t;
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const half = len >> 1;
      const step = n / len;
      for (let i = 0; i < n; i += len) {
        for (let k = 0; k < half; k++) {
          const c = this.cos[k * step];
          const s = this.sin[k * step];
          const a = i + k;
          const b = a + half;
          const tre = re[b] * c - im[b] * s;
          const tim = re[b] * s + im[b] * c;
          re[b] = re[a] - tre;
          im[b] = im[a] - tim;
          re[a] += tre;
          im[a] += tim;
        }
      }
    }
  }
}

/* ----------------------------------------------------------------- helpers */

const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

const CHORD_TEMPLATES: { quality: ChordInfo['quality']; suffix: string; intervals: number[] }[] = [
  { quality: 'major', suffix: '', intervals: [0, 4, 7] },
  { quality: 'minor', suffix: 'm', intervals: [0, 3, 7] },
  { quality: 'dom7', suffix: '7', intervals: [0, 4, 7, 10] },
  { quality: 'min7', suffix: 'm7', intervals: [0, 3, 7, 10] },
];

function correlation(a: number[], b: number[]) {
  const n = Math.min(a.length, b.length);
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= n;
  mb /= n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    const x = a[i] - ma;
    const y = b[i] - mb;
    num += x * y;
    da += x * x;
    db += y * y;
  }
  return da && db ? num / Math.sqrt(da * db) : 0;
}

function cosine(a: ArrayLike<number>, b: ArrayLike<number>) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

function smooth(values: Float32Array, radius: number) {
  if (radius <= 0) return values;
  const out = new Float32Array(values.length);
  for (let i = 0; i < values.length; i++) {
    let sum = 0;
    let count = 0;
    for (let d = -radius; d <= radius; d++) {
      const j = i + d;
      if (j < 0 || j >= values.length) continue;
      sum += values[j];
      count++;
    }
    out[i] = count ? sum / count : 0;
  }
  return out;
}

function normalize(values: Float32Array) {
  let max = 0;
  for (let i = 0; i < values.length; i++) max = Math.max(max, Math.abs(values[i]));
  if (max > 0) for (let i = 0; i < values.length; i++) values[i] /= max;
  return values;
}

function medianFilter(values: Int16Array, radius: number) {
  const out = new Int16Array(values.length);
  const window: number[] = [];
  for (let i = 0; i < values.length; i++) {
    window.length = 0;
    for (let d = -radius; d <= radius; d++) {
      const j = i + d;
      if (j >= 0 && j < values.length && values[j] > 0) window.push(values[j]);
    }
    if (!window.length) {
      out[i] = 0;
      continue;
    }
    window.sort((a, b) => a - b);
    out[i] = window[Math.floor(window.length / 2)];
  }
  return out;
}

function yieldToUi() {
  return new Promise<void>((resolve) => setTimeout(resolve, 0));
}

/* ------------------------------------------------------------------ lyrics */

/**
 * Parses LRC (`[mm:ss.xx] line`) or plain text. Plain lines are spread over
 * the song body, skipping a short intro and outro.
 */
export function parseLyrics(text: string, duration: number): LyricLine[] {
  const raw = text.replace(/\r/g, '').split('\n').map((line) => line.trim()).filter(Boolean);
  if (!raw.length) return [];
  const lrc = /\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]/;
  if (raw.some((line) => lrc.test(line))) {
    const lines: LyricLine[] = [];
    for (const entry of raw) {
      const stamps = [...entry.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
      const textPart = entry.replace(/\[[^\]]+\]/g, '').trim();
      if (!textPart) continue;
      for (const stamp of stamps) {
        const minutes = Number(stamp[1]);
        const seconds = Number(stamp[2]);
        const fraction = stamp[3] ? Number(`0.${stamp[3].padEnd(3, '0')}`) : 0;
        lines.push({ time: minutes * 60 + seconds + fraction, text: textPart });
      }
    }
    return lines.sort((a, b) => a.time - b.time);
  }
  const intro = Math.min(12, duration * 0.08);
  const outro = Math.min(14, duration * 0.06);
  const span = Math.max(1, duration - intro - outro);
  return raw.map((line, index) => ({ time: intro + (index / raw.length) * span, text: line }));
}

/* ---------------------------------------------------------------- analysis */

export interface AnalysisOptions {
  lyricsText?: string;
  onProgress?: (stage: string, ratio: number) => void;
}

export async function analyzeSong(buffer: AudioBuffer, options: AnalysisOptions = {}): Promise<SongAnalysis> {
  const { onProgress } = options;
  const sampleRate = buffer.sampleRate;
  const duration = buffer.duration;
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
  const mono = new Float32Array(left.length);
  for (let i = 0; i < mono.length; i++) mono[i] = (left[i] + right[i]) * 0.5;

  const fftSize = 2048;
  const hop = 1024;
  const frameRate = sampleRate / hop;
  const frameCount = Math.max(1, Math.floor((mono.length - fftSize) / hop) + 1);
  const fft = new FFT(fftSize);
  const window = new Float32Array(fftSize);
  for (let i = 0; i < fftSize; i++) window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (fftSize - 1));
  const re = new Float32Array(fftSize);
  const im = new Float32Array(fftSize);
  const previous = new Float32Array(fftSize / 2);
  const mags = new Float32Array(fftSize / 2);
  const onset = new Float32Array(frameCount);
  const chromaFrames = new Float32Array(frameCount * 12);
  const bassFrames = new Float32Array(frameCount * 12);
  const centroid = new Float32Array(frameCount);
  const bands = new Float32Array(frameCount * 4);
  const ping = new Float32Array(frameCount);
  const binHz = sampleRate / fftSize;
  const binPcA = new Int8Array(fftSize / 2);
  const binPcB = new Int8Array(fftSize / 2);
  const binMix = new Float32Array(fftSize / 2);
  for (let bin = 1; bin < fftSize / 2; bin++) {
    const freq = bin * binHz;
    if (freq < 40) continue;
    const midi = 69 + 12 * Math.log2(freq / 440);
    const pc = ((midi % 12) + 12) % 12;
    const low = Math.floor(pc) % 12;
    binPcA[bin] = low;
    binPcB[bin] = (low + 1) % 12;
    binMix[bin] = pc - Math.floor(pc);
  }

  onProgress?.('Lendo o espectro da música…', 0.18);
  for (let frame = 0; frame < frameCount; frame++) {
    const start = frame * hop;
    for (let i = 0; i < fftSize; i++) {
      re[i] = (mono[start + i] || 0) * window[i];
      im[i] = 0;
    }
    fft.transform(re, im);
    let flux = 0;
    let magSum = 0;
    let weighted = 0;
    let frameMax = 0;
    const chroma = new Float32Array(12);
    const bass = new Float32Array(12);
    for (let bin = 1; bin < fftSize / 2; bin++) {
      const mag = Math.sqrt(re[bin] * re[bin] + im[bin] * im[bin]);
      mags[bin] = mag;
      const freq = bin * binHz;
      magSum += mag;
      weighted += mag * freq;
      const value = Math.log1p(mag * 24);
      const diff = value - previous[bin];
      if (diff > 0) flux += diff;
      previous[bin] = value;
      if (freq >= 55 && freq <= 2400 && mag > frameMax) frameMax = mag;
      if (freq >= 30 && freq < 140) bands[frame * 4] += mag;
      else if (freq >= 140 && freq < 2400) bands[frame * 4 + 1] += mag;
      else if (freq >= 2400 && freq < 6000) bands[frame * 4 + 2] += mag;
      else if (freq >= 6000 && freq < 14000) bands[frame * 4 + 3] += mag;
    }
    // Chroma from spectral peaks only: leakage from a loud fundamental
    // otherwise smears the neighbouring pitch classes.
    const floor = frameMax * 0.02;
    for (let bin = 2; bin < fftSize / 2 - 1; bin++) {
      const mag = mags[bin];
      if (mag < floor || mag < mags[bin - 1] || mag < mags[bin + 1]) continue;
      const freq = bin * binHz;
      if (freq < 55 || freq > 2400) continue;
      const pcA = binPcA[bin];
      const pcB = binPcB[bin];
      const mix = binMix[bin];
      chroma[pcA] += mag * (1 - mix);
      chroma[pcB] += mag * mix;
      if (freq <= 220) {
        bass[pcA] += mag * (1 - mix);
        bass[pcB] += mag * mix;
      }
    }
    onset[frame] = flux;
    centroid[frame] = magSum ? weighted / magSum : 0;
    let norm = 0;
    for (let pc = 0; pc < 12; pc++) norm += chroma[pc];
    if (norm > 0) for (let pc = 0; pc < 12; pc++) chromaFrames[frame * 12 + pc] = chroma[pc] / norm;
    let bassNorm = 0;
    for (let pc = 0; pc < 12; pc++) bassNorm += bass[pc];
    if (bassNorm > 0) for (let pc = 0; pc < 12; pc++) bassFrames[frame * 12 + pc] = bass[pc] / bassNorm;
    // Harmonic-ish "ping" for melody tracing: strongest bin above 150 Hz.
    let bestBin = 0;
    let bestMag = 0;
    for (let bin = Math.floor(150 / binHz); bin < Math.min(fftSize / 2, Math.floor(1800 / binHz)); bin++) {
      const mag = Math.sqrt(re[bin] * re[bin] + im[bin] * im[bin]);
      if (mag > bestMag) {
        bestMag = mag;
        bestBin = bin;
      }
    }
    ping[frame] = bestMag > 0.002 ? 69 + 12 * Math.log2((bestBin * binHz) / 440) : 0;
    if (frame % 700 === 0) {
      onProgress?.('Lendo o espectro da música…', 0.18 + 0.44 * (frame / frameCount));
      await yieldToUi();
    }
  }

  for (let f = 0; f < frameCount; f++) {
    bands[f * 4] = Math.sqrt(bands[f * 4]);
    bands[f * 4 + 1] = Math.sqrt(bands[f * 4 + 1]);
    bands[f * 4 + 2] = Math.sqrt(bands[f * 4 + 2]);
    bands[f * 4 + 3] = Math.sqrt(bands[f * 4 + 3]);
  }

  onProgress?.('Encontrando o pulso…', 0.66);
  const tempo = detectTempo(onset, frameRate);
  const bpm = tempo.bpm;
  const beatPeriod = (60 / bpm) * frameRate;
  const beatOffsetFrames = detectBeatPhase(onset, beatPeriod);
  const beatOffset = beatOffsetFrames / frameRate;
  const barOffsetBeats = detectBarPhase(bands, beatOffsetFrames, beatPeriod, frameCount);
  await yieldToUi();

  onProgress?.('Reconhecendo tonalidade e acordes…', 0.72);
  const globalChroma = new Float32Array(12);
  for (let f = 0; f < frameCount; f++) for (let pc = 0; pc < 12; pc++) globalChroma[pc] += chromaFrames[f * 12 + pc];
  const key = detectKey(globalChroma);
  const chords = detectChords(chromaFrames, bassFrames, frameCount, frameRate, bpm, beatOffset, barOffsetBeats, globalChroma);
  await yieldToUi();

  onProgress?.('Mapeando as seções…', 0.8);
  const sections = detectSections(bands, centroid, chromaFrames, frameCount, frameRate, duration, bpm);
  await yieldToUi();

  onProgress?.('Extraindo melodia e bateria…', 0.86);
  const melody = extractMelody(ping, onset, frameRate, duration);
  const drums = extractDrums(bands, frameRate, duration);
  await yieldToUi();

  onProgress?.('Montando o resumo…', 0.94);
  const peaks = buildPeaks(mono, 2400);
  const lyrics = options.lyricsText ? parseLyrics(options.lyricsText, duration) : [];
  const summary = [
    `${Math.round(bpm)} BPM · ${key.label}`,
    `${chords.length} acorde${chords.length === 1 ? '' : 's'} · ${sections.length} seção${sections.length === 1 ? '' : 'ões'}`,
    `${melody.length} notas de melodia · ${drums.length} golpes de bateria`,
    lyrics.length ? `${lyrics.length} linhas de letra alinhadas` : 'Sem letra importada',
  ];
  onProgress?.('Análise pronta.', 1);
  return {
    duration,
    sampleRate,
    bpm,
    beatOffset,
    barOffsetBeats,
    beatsPerBar: 4,
    key,
    chords,
    sections,
    melody,
    drums,
    lyrics,
    peaks,
    summary,
    frameRate,
  };
}

function detectTempo(onset: Float32Array, frameRate: number) {
  const minBpm = 60;
  const maxBpm = 200;
  const minLag = Math.max(1, Math.round((60 / maxBpm) * frameRate));
  const maxLag = Math.round((60 / minBpm) * frameRate);
  let bestLag = minLag;
  let bestScore = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    for (let i = lag; i < onset.length; i++) sum += onset[i] * onset[i - lag];
    const bpm = (60 * frameRate) / lag;
    // Tempo prior around 120 BPM keeps half/double-time errors away.
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.7, 2));
    const score = (sum / Math.max(1, onset.length - lag)) * prior;
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }
  let bpm = (60 * frameRate) / bestLag;
  while (bpm < 70) bpm *= 2;
  while (bpm > 180) bpm /= 2;
  return { bpm: Math.round(bpm * 10) / 10, lag: bestLag };
}

function detectBeatPhase(onset: Float32Array, period: number) {
  let best = 0;
  let bestScore = -1;
  const steps = Math.max(1, Math.round(period));
  for (let phase = 0; phase < steps; phase++) {
    let score = 0;
    for (let k = 0; ; k++) {
      const index = Math.round(phase + k * period);
      if (index >= onset.length) break;
      score += onset[index];
    }
    if (score > bestScore) {
      bestScore = score;
      best = phase;
    }
  }
  return best;
}

function detectBarPhase(bands: Float32Array, offset: number, period: number, frames: number) {
  let best = 0;
  let bestScore = -1;
  for (let beat = 0; beat < 4; beat++) {
    let score = 0;
    for (let k = beat; ; k += 4) {
      const index = Math.round(offset + k * period);
      if (index >= frames) break;
      score += bands[index * 4];
    }
    if (score > bestScore) {
      bestScore = score;
      best = beat;
    }
  }
  return best;
}

function detectKey(chroma: Float32Array): SongAnalysis['key'] {
  const values = Array.from(chroma);
  let best = { root: 0, mode: 'major' as 'major' | 'minor', score: -2 };
  let second = -2;
  for (let root = 0; root < 12; root++) {
    const rotated = values.slice(root).concat(values.slice(0, root));
    for (const mode of ['major', 'minor'] as const) {
      const profile = mode === 'major' ? MAJOR_PROFILE : MINOR_PROFILE;
      const score = correlation(rotated, profile);
      if (score > best.score) {
        second = best.score;
        best = { root, mode, score };
      } else if (score > second) second = score;
    }
  }
  const confidence = clamp((best.score - second) * 3 + 0.2, 0, 1);
  const label = `${ROOTS[best.root]} ${best.mode === 'major' ? 'maior' : 'menor'}`;
  return { root: best.root, mode: best.mode, confidence, label };
}

function detectChords(
  chromaFrames: Float32Array,
  bassFrames: Float32Array,
  frameCount: number,
  frameRate: number,
  bpm: number,
  beatOffset: number,
  barOffsetBeats: number,
  globalChroma: Float32Array,
): ChordInfo[] {
  const beatFrames = (60 / bpm) * frameRate;
  const barFrames = beatFrames * 4;
  const windowFrames = Math.max(1, barFrames / 2);
  const firstBar = Math.max(0, Math.round(beatOffset * frameRate + barOffsetBeats * beatFrames));
  const chords: ChordInfo[] = [];
  const global = Array.from(globalChroma);
  const total = Math.max(1, Math.round(global.reduce((a, b) => a + b, 0)));
  const globalNorm = global.map((v) => v / total);
  let lastSymbol = '';
  for (let start = firstBar; start < frameCount; start += windowFrames) {
    const end = Math.min(frameCount, Math.round(start + windowFrames));
    if (end - start < windowFrames * 0.4) break;
    const chroma = new Float32Array(12);
    const bass = new Float32Array(12);
    for (let f = Math.round(start); f < end; f++) {
      for (let pc = 0; pc < 12; pc++) {
        chroma[pc] += chromaFrames[f * 12 + pc];
        bass[pc] += bassFrames[f * 12 + pc];
      }
    }
    let sum = 0;
    for (let pc = 0; pc < 12; pc++) sum += chroma[pc];
    if (sum <= 0) continue;
    for (let pc = 0; pc < 12; pc++) chroma[pc] /= sum;
    // Mix with the global profile a little to stabilise thin mixes.
    for (let pc = 0; pc < 12; pc++) chroma[pc] = chroma[pc] * 0.9 + globalNorm[pc] * 0.1;
    const bassTotal = bass.reduce((a, b) => a + b, 0);
    if (bassTotal > 0) for (let pc = 0; pc < 12; pc++) bass[pc] /= bassTotal;
    let best = { root: 0, quality: 'major' as ChordInfo['quality'], score: -1 };
    for (let root = 0; root < 12; root++) {
      for (const template of CHORD_TEMPLATES) {
        const ref = new Float32Array(12);
        for (const interval of template.intervals) ref[(root + interval) % 12] = 1;
        // Root gets a little extra weight in the template.
        ref[root] = 1.25;
        const score = cosine(chroma, ref) * 0.74 + bass[root] * 0.26;
        if (score > best.score) best = { root, quality: template.quality, score };
      }
    }
    const suffix = CHORD_TEMPLATES.find((t) => t.quality === best.quality)!.suffix;
    const symbol = `${ROOTS[best.root]}${suffix}`;
    const time = start / frameRate;
    const endTime = end / frameRate;
    if (symbol === lastSymbol && chords.length) {
      chords[chords.length - 1].end = endTime;
    } else {
      chords.push({ time, end: endTime, symbol, root: best.root, quality: best.quality, confidence: best.score });
      lastSymbol = symbol;
    }
  }
  return chords;
}

function detectSections(
  bands: Float32Array,
  centroid: Float32Array,
  chromaFrames: Float32Array,
  frameCount: number,
  frameRate: number,
  duration: number,
  bpm: number,
): SectionInfo[] {
  const barFrames = Math.max(1, Math.round((60 / bpm) * 4 * frameRate));
  const bars = Math.max(1, Math.floor(frameCount / barFrames));
  const features: Float32Array[] = [];
  for (let bar = 0; bar < bars; bar++) {
    const start = bar * barFrames;
    const end = Math.min(frameCount, start + barFrames);
    const vector = new Float32Array(17);
    let count = 0;
    for (let f = Math.round(start); f < end; f++) {
      vector[0] += bands[f * 4];
      vector[1] += bands[f * 4 + 1];
      vector[2] += bands[f * 4 + 2];
      vector[3] += bands[f * 4 + 3];
      vector[4] += centroid[f] / 4000;
      for (let pc = 0; pc < 12; pc++) vector[5 + pc] += chromaFrames[f * 12 + pc];
      count++;
    }
    if (count) for (let i = 0; i < vector.length; i++) vector[i] /= count;
    features.push(vector);
  }
  const novelty = new Float32Array(bars);
  const window = 4;
  for (let bar = window; bar < bars - window; bar++) {
    const a = new Float32Array(17);
    const b = new Float32Array(17);
    for (let k = 1; k <= window; k++) {
      const prev = features[bar - k];
      const next = features[bar + k - 1];
      for (let i = 0; i < 17; i++) {
        a[i] += prev[i];
        b[i] += next[i];
      }
    }
    novelty[bar] = 1 - cosine(a, b);
  }
  const smoothed = smooth(novelty, 2);
  const boundaries = new Set<number>([0, bars]);
  const minGap = 8;
  let last = -minGap;
  for (let bar = 1; bar < bars - 1; bar++) {
    if (smoothed[bar] < 0.12) continue;
    if (smoothed[bar] < smoothed[bar - 1] || smoothed[bar] < smoothed[bar + 1]) continue;
    if (bar - last < minGap) continue;
    boundaries.add(bar);
    last = bar;
  }
  // Merge short trailing segments into the previous one.
  const sorted = [...boundaries].sort((a, b) => a - b);
  const kept: number[] = [];
  for (const bar of sorted) {
    if (kept.length && bar - kept[kept.length - 1] < 6 && bar !== bars) continue;
    kept.push(bar);
  }
  if (kept[kept.length - 1] !== bars) kept.push(bars);
  const sections: SectionInfo[] = [];
  const energies: number[] = [];
  for (let i = 0; i < kept.length - 1; i++) {
    const startBar = kept[i];
    const endBar = kept[i + 1];
    let energy = 0;
    for (let bar = startBar; bar < endBar; bar++) {
      const f = features[bar];
      energy += f[0] + f[1] + f[2] + f[3];
    }
    energy /= Math.max(1, endBar - startBar);
    energies.push(energy);
    sections.push({
      start: (startBar * barFrames) / frameRate,
      end: Math.min(duration, (endBar * barFrames) / frameRate),
      label: '',
      energy,
    });
  }
  const ranked = [...sections].sort((a, b) => b.energy - a.energy);
  const mean = energies.reduce((a, b) => a + b, 0) / Math.max(1, energies.length);
  for (const section of sections) {
    const index = sections.indexOf(section);
    const rank = ranked.indexOf(section);
    if (index === 0 && section.end - section.start >= 4) section.label = 'Intro';
    else if (index === sections.length - 1) section.label = 'Final';
    else if (rank === 0) section.label = 'Refrão';
    else if (rank === 1 && sections.length > 3) section.label = 'Refrão';
    else if (section.energy > mean * 1.05) section.label = 'Pré-refrão';
    else section.label = 'Verso';
    if (sections.length > 4 && index === Math.floor(sections.length / 2) && section.energy < mean) section.label = 'Ponte';
  }
  return sections.map((section, index) => ({ ...section, label: `${section.label} ${index + 1}` }));
}

function extractMelody(ping: Float32Array, onset: Float32Array, frameRate: number, duration: number): MelodyNote[] {
  const rounded = new Int16Array(ping.length);
  for (let i = 0; i < ping.length; i++) rounded[i] = ping[i] ? Math.round(ping[i]) : 0;
  const filtered = medianFilter(rounded, 3);
  const notes: MelodyNote[] = [];
  let current = 0;
  let start = 0;
  let energy = 0;
  let frames = 0;
  const flush = (end: number) => {
    if (!current || frames < 4) return;
    const time = start / frameRate;
    const length = (end - start) / frameRate;
    if (length < 0.07 || time > duration) return;
    notes.push({ time, duration: length, midi: current, energy: energy / frames });
  };
  for (let i = 0; i < filtered.length; i++) {
    const value = filtered[i];
    if (value !== current) {
      flush(i);
      current = value;
      start = i;
      energy = 0;
      frames = 0;
    }
    if (current) {
      energy += onset[i];
      frames++;
    }
  }
  flush(filtered.length);
  const maxEnergy = notes.reduce((max, note) => Math.max(max, note.energy), 0) || 1;
  return notes.filter((note) => note.energy > maxEnergy * 0.04).map((note) => ({ ...note, energy: note.energy / maxEnergy }));
}

function extractDrums(bands: Float32Array, frameRate: number, duration: number): DrumHit[] {
  const hits: DrumHit[] = [];
  const last: Record<string, number> = { kick: -1, snare: -1, hat: -1, other: -1 };
  const gaps: Record<string, number> = { kick: 0.09, snare: 0.09, hat: 0.055, other: 0.11 };
  const lanes: { kind: DrumKind; index: number }[] = [
    { kind: 'kick', index: 0 },
    { kind: 'snare', index: 1 },
    { kind: 'hat', index: 3 },
    { kind: 'other', index: 2 },
  ];
  for (const lane of lanes) {
    const series = new Float32Array(bands.length / 4);
    for (let f = 0; f < series.length; f++) series[f] = bands[f * 4 + lane.index];
    const flux = new Float32Array(series.length);
    for (let f = 1; f < series.length; f++) flux[f] = Math.max(0, series[f] - series[f - 1]);
    const local = smooth(flux, Math.round(frameRate * 0.35));
    for (let f = 1; f < flux.length; f++) {
      const threshold = Math.max(0.004, local[f] * 1.7);
      if (flux[f] < threshold) continue;
      const time = f / frameRate;
      if (time > duration) break;
      if (time - last[lane.kind] < gaps[lane.kind]) continue;
      last[lane.kind] = time;
      hits.push({ time, kind: lane.kind, strength: clamp(flux[f] / (threshold + 0.0001) / 3, 0.15, 1) });
    }
  }
  return hits.sort((a, b) => a.time - b.time);
}

function buildPeaks(samples: Float32Array, buckets: number) {
  const out = new Float32Array(buckets);
  const size = Math.max(1, Math.floor(samples.length / buckets));
  for (let b = 0; b < buckets; b++) {
    let peak = 0;
    const start = b * size;
    const end = Math.min(samples.length, start + size);
    for (let i = start; i < end; i++) {
      const value = Math.abs(samples[i]);
      if (value > peak) peak = value;
    }
    out[b] = peak;
  }
  return out;
}
