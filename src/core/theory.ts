export interface ScaleDef {
  id: string;
  name: string;
  intervals: number[];
}

export const SCALES: ScaleDef[] = [
  { id: 'major', name: 'Maior', intervals: [0, 2, 4, 5, 7, 9, 11] },
  { id: 'minor', name: 'Menor natural', intervals: [0, 2, 3, 5, 7, 8, 10] },
  { id: 'dorian', name: 'Dórico', intervals: [0, 2, 3, 5, 7, 9, 10] },
  { id: 'phrygian', name: 'Frígio', intervals: [0, 1, 3, 5, 7, 8, 10] },
  { id: 'lydian', name: 'Lídio', intervals: [0, 2, 4, 6, 7, 9, 11] },
  { id: 'mixolydian', name: 'Mixolídio', intervals: [0, 2, 4, 5, 7, 9, 10] },
  { id: 'harmonic', name: 'Menor harmônica', intervals: [0, 2, 3, 5, 7, 8, 11] },
  { id: 'pentMajor', name: 'Pentatônica maior', intervals: [0, 2, 4, 7, 9] },
  { id: 'pentMinor', name: 'Pentatônica menor', intervals: [0, 3, 5, 7, 10] },
  { id: 'blues', name: 'Blues', intervals: [0, 3, 5, 6, 7, 10] },
  { id: 'chromatic', name: 'Cromática', intervals: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
];

export const ROOTS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const ROOT_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

export const CHORDS: { id: string; name: string; intervals: number[] }[] = [
  { id: 'off', name: 'Desligado', intervals: [0] },
  { id: 'power', name: 'Power (5)', intervals: [0, 7] },
  { id: 'major', name: 'Maior', intervals: [0, 4, 7] },
  { id: 'minor', name: 'Menor', intervals: [0, 3, 7] },
  { id: 'maj7', name: 'Maj7', intervals: [0, 4, 7, 11] },
  { id: 'min7', name: 'Min7', intervals: [0, 3, 7, 10] },
  { id: 'dom7', name: 'Dom7', intervals: [0, 4, 7, 10] },
  { id: 'sus2', name: 'Sus2', intervals: [0, 2, 7] },
  { id: 'sus4', name: 'Sus4', intervals: [0, 5, 7] },
  { id: 'add9', name: 'Add9', intervals: [0, 4, 7, 14] },
  { id: 'octave', name: 'Oitava', intervals: [0, 12] },
];

export function scaleNotes(root: number, scaleId: string, low = 0, high = 127): number[] {
  const scale = SCALES.find((s) => s.id === scaleId) ?? SCALES[0];
  const notes: number[] = [];
  for (let midi = low; midi <= high; midi++) {
    const pc = (((midi - root) % 12) + 12) % 12;
    if (scale.intervals.includes(pc)) notes.push(midi);
  }
  return notes;
}

export function snapToScale(midi: number, root: number, scaleId: string): number {
  const scale = SCALES.find((s) => s.id === scaleId) ?? SCALES[0];
  if (scaleId === 'chromatic') return midi;
  const pc = (((midi - root) % 12) + 12) % 12;
  if (scale.intervals.includes(pc)) return midi;
  for (let distance = 1; distance <= 6; distance++) {
    const up = midi + distance;
    const upPc = (((up - root) % 12) + 12) % 12;
    if (scale.intervals.includes(upPc)) return up;
    const down = midi - distance;
    const downPc = (((down - root) % 12) + 12) % 12;
    if (scale.intervals.includes(downPc)) return down;
  }
  return midi;
}

export function chordNotes(midi: number, chordId: string): number[] {
  const chord = CHORDS.find((c) => c.id === chordId) ?? CHORDS[0];
  if (chordId === 'off') return [midi];
  return chord.intervals.map((interval) => midi + interval);
}
