import { FACTORY_PATCHES } from './core/presets';
import type { AppSettings, Patch, Scene, ViewId } from './types';
import { loadJSON, saveJSON, uid } from './util';

const STATE_KEY = 'rigforge.state.v1';
const PATCH_KEY = 'rigforge.patches.v1';

export const DEFAULT_SETTINGS: AppSettings = {
  masterVolume: 0.85,
  octave: 3,
  velocity: 0.82,
  reverb: 1,
  delay: 1,
  alwaysOnTop: false,
  highContrast: false,
  showKeyLabels: true,
  clickToPlay: true,
  linkEnabled: true,
  linkStream: true,
  linkMonitor: true,
  midiChannel: 0,
  keyRoot: 0,
  scale: 'chromatic',
  chord: 'off',
  arp: {
    enabled: false,
    rate: 16,
    pattern: 'up',
    octaves: 1,
    gate: 0.55,
    latch: false,
  },
  gamepadEnabled: true,
};

interface PersistedState {
  settings: AppSettings;
  scenes: Scene[];
  activeSceneId: string | null;
  lastPatchId: string;
  view: ViewId;
}

const SCENE_SEEDS: Array<{
  name: string;
  patchId: string;
  octave: number;
  root: number;
  scale: string;
  chord: Scene['chord'];
  arp?: Partial<Scene['arp']>;
  bpm?: number;
}> = [
  { name: 'RUA 808', patchId: 'p101', octave: 2, root: 0, scale: 'chromatic', chord: 'off', bpm: 92 },
  { name: 'CHUVA', patchId: 'p201', octave: 3, root: 9, scale: 'minor', chord: 'min7', bpm: 84 },
  { name: 'TERREMOTO', patchId: 'p301', octave: 1, root: 2, scale: 'chromatic', chord: 'off', bpm: 92 },
  { name: 'NEON', patchId: 'p401', octave: 4, root: 4, scale: 'minor', chord: 'off', arp: { enabled: true, rate: 16, pattern: 'updown', octaves: 2 }, bpm: 118 },
  { name: 'VIDRO', patchId: 'p501', octave: 3, root: 2, scale: 'dorian', chord: 'maj7', bpm: 76 },
  { name: 'MARIMBA', patchId: 'p601', octave: 4, root: 0, scale: 'pentMajor', chord: 'off', bpm: 100 },
  { name: 'BRASIL', patchId: 'p104', octave: 2, root: 0, scale: 'chromatic', chord: 'off', bpm: 104 },
  { name: 'LIVRE', patchId: 'p801', octave: 3, root: 0, scale: 'chromatic', chord: 'off', bpm: 120 },
];

function seedScenes(): Scene[] {
  const now = Date.now();
  return SCENE_SEEDS.map((seed, index) => {
    const patch = FACTORY_PATCHES.find((item) => item.id === seed.patchId) ?? FACTORY_PATCHES[0];
    return {
      id: uid('scn'),
      name: seed.name,
      patchId: patch.id,
      octave: seed.octave,
      root: seed.root,
      scale: seed.scale,
      chord: seed.chord,
      arp: {
        enabled: false,
        rate: 16,
        pattern: 'up',
        octaves: 1,
        gate: 0.55,
        latch: false,
        ...seed.arp,
      },
      volume: 0.9,
      bpm: seed.bpm ?? 120,
      createdAt: now + index,
    };
  });
}

function normaliseSettings(raw: Partial<AppSettings> | null | undefined): AppSettings {
  const settings: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...(raw ?? {}),
    arp: { ...DEFAULT_SETTINGS.arp, ...(raw?.arp ?? {}) },
  };
  settings.masterVolume = Math.min(1, Math.max(0, Number(settings.masterVolume) || DEFAULT_SETTINGS.masterVolume));
  settings.octave = Math.min(7, Math.max(0, Math.round(Number(settings.octave))));
  settings.velocity = Math.min(1, Math.max(0.05, Number(settings.velocity) || DEFAULT_SETTINGS.velocity));
  settings.midiChannel = Math.min(16, Math.max(0, Math.round(Number(settings.midiChannel))));
  return settings;
}

/**
 * Everything that must survive a reload: settings, scenes, patch collection and
 * the last screen. Audio buffers live in IndexedDB (see SampleBank).
 */
export class RigStore {
  settings: AppSettings = { ...DEFAULT_SETTINGS, arp: { ...DEFAULT_SETTINGS.arp } };
  scenes: Scene[] = [];
  userPatches: Patch[] = [];
  activeSceneId: string | null = null;
  lastPatchId = FACTORY_PATCHES[0].id;
  view: ViewId = 'play';
  selectedPad = 36;

  constructor() {
    const persisted = loadJSON<Partial<PersistedState> | null>(STATE_KEY, null);
    if (persisted) {
      this.settings = normaliseSettings(persisted.settings);
      this.scenes = Array.isArray(persisted.scenes) && persisted.scenes.length ? persisted.scenes : seedScenes();
      this.activeSceneId = persisted.activeSceneId ?? this.scenes[0]?.id ?? null;
      this.lastPatchId = persisted.lastPatchId || FACTORY_PATCHES[0].id;
      this.view = persisted.view || 'play';
    } else {
      this.scenes = seedScenes();
      this.activeSceneId = this.scenes[0]?.id ?? null;
    }
    const storedPatches = loadJSON<Patch[]>(PATCH_KEY, []);
    this.userPatches = Array.isArray(storedPatches) ? storedPatches.filter((patch) => patch && patch.config) : [];
  }

  allPatches(): Patch[] {
    return [...FACTORY_PATCHES, ...this.userPatches];
  }

  patch(idOrCode: string | null | undefined): Patch | null {
    if (!idOrCode) return null;
    return this.allPatches().find((item) => item.id === idOrCode || item.code === idOrCode) ?? null;
  }

  scene(id: string | null | undefined): Scene | null {
    if (!id) return null;
    return this.scenes.find((item) => item.id === id) ?? null;
  }

  nextPatchCode(): string {
    let max = 899;
    for (const patch of this.allPatches()) {
      const value = Number(patch.code);
      if (Number.isFinite(value) && value > max) max = value;
    }
    return String(Math.min(999, max + 1)).padStart(3, '0');
  }

  addUserPatch(patch: Patch) {
    this.userPatches.unshift(patch);
    this.savePatches();
  }

  removeUserPatch(id: string) {
    this.userPatches = this.userPatches.filter((item) => item.id !== id);
    this.savePatches();
  }

  savePatches() {
    saveJSON(PATCH_KEY, this.userPatches);
  }

  save() {
    const state: PersistedState = {
      settings: this.settings,
      scenes: this.scenes,
      activeSceneId: this.activeSceneId,
      lastPatchId: this.lastPatchId,
      view: this.view,
    };
    saveJSON(STATE_KEY, state);
  }

  reset() {
    this.settings = { ...DEFAULT_SETTINGS, arp: { ...DEFAULT_SETTINGS.arp } };
    this.scenes = seedScenes();
    this.activeSceneId = this.scenes[0]?.id ?? null;
    this.userPatches = [];
    this.lastPatchId = FACTORY_PATCHES[0].id;
    this.view = 'play';
    this.selectedPad = 36;
    saveJSON(PATCH_KEY, []);
    this.save();
  }
}

export function clonePatch(patch: Patch, code: string, name?: string): Patch {
  const clone: Patch =
    typeof structuredClone === 'function'
      ? structuredClone(patch)
      : JSON.parse(JSON.stringify(patch));
  clone.id = uid('up');
  clone.code = code;
  clone.name = name || patch.name;
  clone.factory = false;
  clone.description = patch.description;
  clone.macros = clone.macros.map((macro) => ({ ...macro }));
  return clone;
}
