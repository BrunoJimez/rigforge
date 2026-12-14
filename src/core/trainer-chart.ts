/**
 * Turns a SongAnalysis (or generated events) into a playable Guitar-Hero-style
 * chart: timed notes on five lanes, one lane per keyboard key.
 */

import type { DrumHit, LyricLine, MelodyNote, SectionInfo, SongAnalysis } from './song-analysis';
import { noteName } from '../util';

export type TrainerMode = 'melody' | 'drums' | 'full';
export type TrainerDifficulty = 'easy' | 'medium' | 'hard';

export interface ChartNote {
  time: number;
  lane: number;
  midi: number;
  kind: 'melody' | 'kick' | 'snare' | 'hat' | 'other' | 'chord';
  strength: number;
  hit?: boolean;
  missed?: boolean;
}

export interface ChartLane {
  label: string;
  key: string;
  code: string;
  hint: string;
}

export interface TrainerChart {
  title: string;
  subtitle: string;
  bpm: number;
  duration: number;
  mode: TrainerMode;
  difficulty: TrainerDifficulty;
  lanes: ChartLane[];
  notes: ChartNote[];
  sections: SectionInfo[];
  lyrics: LyricLine[];
  source: 'import' | 'generated' | 'lesson';
}

export const LANE_CODES = ['KeyD', 'KeyF', 'KeyG', 'KeyJ', 'KeyK'];
export const LANE_KEYS = ['D', 'F', 'G', 'J', 'K'];

const MELODY_LANES: ChartLane[] = [
  { label: 'Grave', key: 'D', code: 'KeyD', hint: 'notas baixas' },
  { label: 'Médio', key: 'F', code: 'KeyF', hint: 'notas médias' },
  { label: 'Centro', key: 'G', code: 'KeyG', hint: 'notas centrais' },
  { label: 'Agudo', key: 'J', code: 'KeyJ', hint: 'notas altas' },
  { label: 'Topo', key: 'K', code: 'KeyK', hint: 'notas muito altas' },
];

const DRUM_LANES: ChartLane[] = [
  { label: 'Bumbo', key: 'D', code: 'KeyD', hint: 'kick' },
  { label: 'Caixa', key: 'F', code: 'KeyF', hint: 'snare' },
  { label: 'Chimbal', key: 'G', code: 'KeyG', hint: 'hi-hat' },
  { label: 'Percussão', key: 'J', code: 'KeyJ', hint: 'claps e tom' },
  { label: 'Virada', key: 'K', code: 'KeyK', hint: 'acentos fortes' },
];

const FULL_LANES: ChartLane[] = [
  { label: 'Baixo', key: 'D', code: 'KeyD', hint: 'melodia grave' },
  { label: 'Médio', key: 'F', code: 'KeyF', hint: 'melodia média' },
  { label: 'Agudo', key: 'G', code: 'KeyG', hint: 'melodia aguda' },
  { label: 'Bateria', key: 'J', code: 'KeyJ', hint: 'bumbo e caixa' },
  { label: 'Acento', key: 'K', code: 'KeyK', hint: 'chimbal e viradas' },
];

const DIFFICULTY_GAP: Record<TrainerDifficulty, number> = { easy: 0.28, medium: 0.16, hard: 0.085 };
const DIFFICULTY_FLOOR: Record<TrainerDifficulty, number> = { easy: 0.42, medium: 0.2, hard: 0 };

export function lanesFor(mode: TrainerMode): ChartLane[] {
  if (mode === 'drums') return DRUM_LANES;
  if (mode === 'full') return FULL_LANES;
  return MELODY_LANES;
}

function quantize(time: number, bpm: number, division = 4) {
  const grid = 60 / bpm / division;
  return Math.round(time / grid) * grid;
}

function dedupe(notes: ChartNote[]) {
  const seen = new Set<string>();
  const out: ChartNote[] = [];
  for (const note of notes.sort((a, b) => a.time - b.time || a.lane - b.lane)) {
    const key = `${Math.round(note.time * 40)}:${note.lane}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(note);
  }
  return out;
}

function thin(notes: ChartNote[], difficulty: TrainerDifficulty) {
  const gap = DIFFICULTY_GAP[difficulty];
  const floor = DIFFICULTY_FLOOR[difficulty];
  const out: ChartNote[] = [];
  let last = -10;
  for (const note of notes) {
    if (note.strength < floor) continue;
    if (note.time - last < gap) continue;
    out.push(note);
    last = note.time;
  }
  return out;
}

function melodyLane(midi: number, low: number, high: number) {
  if (high <= low) return 2;
  const ratio = (midi - low) / (high - low);
  return Math.max(0, Math.min(4, Math.floor(ratio * 5)));
}

function melodyNotes(notes: MelodyNote[], bpm: number, low: number, high: number): ChartNote[] {
  return notes.map((note) => ({
    time: quantize(note.time, bpm),
    lane: melodyLane(note.midi, low, high),
    midi: note.midi,
    kind: 'melody' as const,
    strength: note.energy,
  }));
}

function drumNotes(hits: DrumHit[], bpm: number): ChartNote[] {
  const notes: ChartNote[] = [];
  for (const hit of hits) {
    const lane = hit.kind === 'kick' ? 0 : hit.kind === 'snare' ? 1 : hit.kind === 'hat' ? 2 : hit.strength > 0.7 ? 4 : 3;
    const midi = hit.kind === 'kick' ? 36 : hit.kind === 'snare' ? 38 : hit.kind === 'hat' ? 42 : 39;
    notes.push({ time: quantize(hit.time, bpm), lane, midi, kind: hit.kind, strength: hit.strength });
  }
  return notes;
}

function fullNotes(analysis: SongAnalysis, low: number, high: number) {
  const melody = melodyNotes(analysis.melody, analysis.bpm, low, high).map((note) => ({ ...note, lane: Math.min(2, Math.round(note.lane * 0.5)) }));
  const drums = drumNotes(analysis.drums, analysis.bpm).map((note) => ({
    ...note,
    lane: note.lane <= 1 ? 3 : 4,
  }));
  const merged = [...melody];
  for (const drum of drums) {
    const clash = merged.some((note) => Math.abs(note.time - drum.time) < 0.05);
    if (!clash || drum.strength > 0.8) merged.push(drum);
  }
  return merged;
}

export function buildChart(analysis: SongAnalysis, options: { title: string; mode: TrainerMode; difficulty: TrainerDifficulty }): TrainerChart {
  const low = analysis.melody.length ? Math.min(...analysis.melody.map((n) => n.midi)) : 48;
  const high = analysis.melody.length ? Math.max(...analysis.melody.map((n) => n.midi)) : 72;
  // No melody detected (a drum-only track, for example): fall back to drums.
  const mode: TrainerMode = options.mode === 'melody' && !analysis.melody.length ? 'drums' : options.mode;
  let notes: ChartNote[];
  if (mode === 'drums') notes = drumNotes(analysis.drums, analysis.bpm);
  else if (mode === 'full') notes = fullNotes(analysis, low, high);
  else notes = melodyNotes(analysis.melody, analysis.bpm, low, high);
  notes = thin(dedupe(notes), options.difficulty);
  return {
    title: options.title,
    subtitle: `${Math.round(analysis.bpm)} BPM · ${analysis.key.label}`,
    bpm: analysis.bpm,
    duration: analysis.duration,
    mode,
    difficulty: options.difficulty,
    lanes: lanesFor(mode),
    notes,
    sections: analysis.sections,
    lyrics: analysis.lyrics,
    source: 'import',
  };
}

/** A short drill (scale, chord, arpeggio) built from known notes. */
export function buildLessonChart(options: {
  title: string;
  subtitle: string;
  bpm: number;
  notes: { time: number; midi: number }[];
  lyrics?: LyricLine[];
  difficulty?: TrainerDifficulty;
}): TrainerChart {
  const chartNotes: ChartNote[] = options.notes.map((note) => ({
    time: note.time,
    lane: melodyLane(note.midi, 48, 84),
    midi: note.midi,
    kind: 'melody',
    strength: 0.8,
  }));
  const duration = Math.max(4, (chartNotes[chartNotes.length - 1]?.time ?? 4) + 2);
  const difficulty = options.difficulty ?? 'easy';
  return {
    title: options.title,
    subtitle: options.subtitle,
    bpm: options.bpm,
    duration,
    mode: 'melody',
    difficulty,
    lanes: MELODY_LANES,
    notes: thin(dedupe(chartNotes), difficulty),
    sections: [{ start: 0, end: duration, label: 'Lição', energy: 1 }],
    lyrics: options.lyrics ?? [],
    source: 'lesson',
  };
}

/** Lane label with the note name, used by the falling highway. */
export function noteTag(note: ChartNote) {
  if (note.kind === 'melody' || note.kind === 'chord') return noteName(note.midi);
  return note.kind === 'kick' ? 'BD' : note.kind === 'snare' ? 'SD' : note.kind === 'hat' ? 'HH' : 'PC';
}
