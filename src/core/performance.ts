import type { AppSettings, Patch } from '../types';
import { Arpeggiator } from './arp';
import type { AudioEngine } from './audio';
import { chordNotes, snapToScale } from './theory';
import { clamp } from '../util';

export type NoteSource = 'key' | 'mouse' | 'midi' | 'gamepad' | 'ui';

interface HeldNote {
  sources: Set<NoteSource>;
  targets: number[];
  viaArp: boolean;
}

interface DeferredNote {
  targets: number[];
  viaArp: boolean;
}

/**
 * Turns physical input (keys, mouse, MIDI, gamepad) into musical notes while
 * applying scale snapping, chords, sustain, hold and the arpeggiator.
 */
export class Performance {
  private engine: AudioEngine;
  private arp: Arpeggiator;
  private settings: AppSettings;
  private patch: Patch | null = null;
  private held = new Map<number, HeldNote>();
  private deferred = new Map<number, DeferredNote>();
  private physical = new Set<number>();
  private sounding = new Map<number, number>();
  private holdOn = false;
  private sustainOn = false;
  private bend = 0;
  private mod = 0;
  onChange: (() => void) | null = null;

  constructor(engine: AudioEngine, settings: AppSettings, patch: Patch | null) {
    this.engine = engine;
    this.settings = settings;
    this.patch = patch;
    this.arp = new Arpeggiator(engine.ctx!, {
      noteOn: (midi, velocity, when) => {
        this.engine.noteOn(midi, velocity, when);
        this.addSounding([midi]);
      },
      noteOff: (midi, when) => {
        this.engine.noteOff(midi, when);
        this.removeSounding([midi]);
      },
    });
    this.arp.setConfig(settings.arp);
  }

  configure(settings: AppSettings, patch: Patch | null) {
    const arpChanged = this.arp.config.enabled !== settings.arp.enabled;
    this.settings = settings;
    this.patch = patch;
    this.arp.setConfig(settings.arp);
    if (arpChanged) this.allNotesOff();
  }

  setBpm(bpm: number) {
    this.arp.setBpm(bpm);
  }

  get hold() {
    return this.holdOn;
  }

  setHold(on: boolean) {
    if (this.holdOn === on) return;
    this.holdOn = on;
    if (!on) this.releaseDeferred();
    this.onChange?.();
  }

  toggleHold() {
    this.setHold(!this.holdOn);
  }

  setSustain(on: boolean) {
    if (this.sustainOn === on) return;
    this.sustainOn = on;
    if (!on) this.releaseDeferred();
  }

  private isDrums() {
    return this.patch?.config.engine === 'drums';
  }

  private snap(midi: number) {
    if (this.isDrums() || this.settings.scale === 'chromatic') return midi;
    return snapToScale(midi, this.settings.keyRoot, this.settings.scale);
  }

  private targetsFor(midi: number) {
    if (this.isDrums()) return [midi];
    const base = this.snap(midi);
    return chordNotes(base, this.settings.chord).filter((note) => note >= 0 && note <= 127);
  }

  private viaArp() {
    return this.settings.arp.enabled && !this.isDrums();
  }

  private addSounding(notes: number[]) {
    for (const note of notes) this.sounding.set(note, (this.sounding.get(note) || 0) + 1);
  }

  private removeSounding(notes: number[]) {
    for (const note of notes) {
      const next = (this.sounding.get(note) || 0) - 1;
      if (next <= 0) this.sounding.delete(note);
      else this.sounding.set(note, next);
    }
  }

  noteOn(midi: number, velocity = this.settings.velocity, source: NoteSource = 'key') {
    const note = clamp(Math.round(midi), 0, 127);
    const existing = this.held.get(note);
    if (existing) {
      existing.sources.add(source);
      return;
    }
    if (this.holdOn && this.deferred.has(note)) {
      // Toggle a held note off when the same key is pressed again.
      this.physical.delete(note);
      this.releaseEntry(note);
      this.onChange?.();
      return;
    }
    this.physical.add(note);
    const targets = this.targetsFor(note);
    const viaArp = this.viaArp();
    this.held.set(note, { sources: new Set([source]), targets, viaArp });
    const vel = clamp(velocity, 0.02, 1);
    if (viaArp) {
      for (const target of targets) this.arp.press(target, vel);
    } else {
      for (const target of targets) this.engine.noteOn(target, vel);
      this.addSounding(targets);
    }
    this.onChange?.();
  }

  noteOff(midi: number, source: NoteSource = 'key') {
    const note = clamp(Math.round(midi), 0, 127);
    const entry = this.held.get(note);
    if (!entry) return;
    entry.sources.delete(source);
    if (entry.sources.size > 0) return;
    this.held.delete(note);
    this.physical.delete(note);
    if (!entry.viaArp && (this.holdOn || this.sustainOn)) {
      this.deferred.set(note, { targets: entry.targets, viaArp: entry.viaArp });
      this.onChange?.();
      return;
    }
    this.releaseTargets(entry.targets, entry.viaArp);
    this.onChange?.();
  }

  private releaseTargets(targets: number[], viaArp: boolean, when?: number) {
    if (viaArp) {
      for (const target of targets) this.arp.release(target);
    } else {
      for (const target of targets) this.engine.noteOff(target, when);
      this.removeSounding(targets);
    }
  }

  private releaseEntry(note: number) {
    const held = this.held.get(note);
    if (held) {
      this.held.delete(note);
      this.releaseTargets(held.targets, held.viaArp);
      return;
    }
    const deferred = this.deferred.get(note);
    if (deferred) {
      this.deferred.delete(note);
      this.releaseTargets(deferred.targets, deferred.viaArp);
    }
  }

  private releaseDeferred() {
    for (const note of [...this.deferred.keys()]) {
      if (this.physical.has(note)) continue;
      const entry = this.deferred.get(note);
      this.deferred.delete(note);
      if (entry) this.releaseTargets(entry.targets, entry.viaArp);
    }
    this.onChange?.();
  }

  allNotesOff() {
    this.engine.allNotesOff();
    this.arp.releaseAll();
    this.held.clear();
    this.deferred.clear();
    this.physical.clear();
    this.sounding.clear();
    this.onChange?.();
  }

  panic() {
    this.allNotesOff();
    this.engine.setPitchBend(0);
    this.bend = 0;
  }

  setPitchBend(semitones: number) {
    this.bend = clamp(semitones, -12, 12);
    this.engine.setPitchBend(this.bend);
  }

  setModWheel(value: number) {
    this.mod = clamp(value, 0, 1);
    this.engine.setModWheel(this.mod);
  }

  /** Original keys that are down or held (for keyboard highlight). */
  notes(): Set<number> {
    return new Set([...this.held.keys(), ...this.deferred.keys()]);
  }

  /** Notes currently sounding or scheduled by the arpeggiator. */
  soundingNotes(): Set<number> {
    const notes = new Set<number>();
    for (const [note, count] of this.sounding) if (count > 0) notes.add(note);
    for (const note of this.arp.activeNotes()) notes.add(note);
    return notes;
  }

  arpActiveNotes(): number[] {
    return this.arp.activeNotes();
  }

  isSounding(midi: number) {
    return (this.sounding.get(midi) || 0) > 0;
  }

  /** Play a chord degree from the gamepad, snapped to the current scale. */
  degreeNote(degree: number, octaveOffset = 0) {
    const base = (this.settings.octave + 1 + octaveOffset) * 12;
    const raw = base + [0, 2, 4, 7][degree % 4] + (degree >= 4 ? 12 : 0);
    return this.isDrums() ? clamp(36 + (degree % 16), 0, 127) : this.snap(raw);
  }

  get currentBend() {
    return this.bend;
  }

  get currentMod() {
    return this.mod;
  }
}
