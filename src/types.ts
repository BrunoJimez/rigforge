export type EngineKind = 'subtractive' | 'fm' | 'drums' | 'sampler';

export type PatchCategory =
  | 'drums'
  | 'keys'
  | 'bass'
  | 'lead'
  | 'pad'
  | 'pluck'
  | 'fx'
  | 'sampler';

export interface Envelope {
  attack: number;
  decay: number;
  sustain: number;
  release: number;
}

export interface OscLayer {
  wave: OscillatorType;
  octave: number;
  detune: number;
  level: number;
  pan: number;
}

export interface SynthConfig {
  engine: 'subtractive';
  oscillators: OscLayer[];
  subLevel: number;
  subOctave: number;
  noiseLevel: number;
  filterType: BiquadFilterType;
  cutoff: number;
  resonance: number;
  filterEnvAmount: number;
  keytrack: number;
  drive: number;
  filterEnv: Envelope;
  ampEnv: Envelope;
  lfoRate: number;
  lfoShape: OscillatorType;
  lfoPitch: number;
  lfoFilter: number;
  lfoAmp: number;
  glide: number;
  unison: number;
  spread: number;
  mono: boolean;
  legato: boolean;
  chorus: number;
  volume: number;
}

export interface FMConfig {
  engine: 'fm';
  ratio: number;
  modRatio: number;
  index: number;
  detune: number;
  indexEnv: Envelope;
  ampEnv: Envelope;
  tremolo: number;
  tremoloRate: number;
  chorus: number;
  cutoff: number;
  resonance: number;
  volume: number;
}

export interface PadConfig {
  note: number;
  label: string;
  sampleId: string;
  gain: number;
  pan: number;
  tune: number;
  start: number;
  end: number;
  reverse: boolean;
  loop: boolean;
  cutoff: number;
  resonance: number;
  attack: number;
  decay: number;
  release: number;
  choke: number;
  color: string;
}

export interface DrumConfig {
  engine: 'drums';
  pads: PadConfig[];
  volume: number;
}

export interface SampleZone {
  id: string;
  sampleId: string;
  low: number;
  high: number;
  root: number;
  gain: number;
  pan: number;
  tune: number;
  start: number;
  end: number;
  reverse: boolean;
  loop: boolean;
  attack: number;
  release: number;
  cutoff: number;
}

export interface SamplerConfig {
  engine: 'sampler';
  zones: SampleZone[];
  volume: number;
  glide: number;
}

export type PatchConfig = SynthConfig | FMConfig | DrumConfig | SamplerConfig;

export interface Macro {
  label: string;
  value: number;
}

export interface Patch {
  id: string;
  code: string;
  name: string;
  category: PatchCategory;
  description?: string;
  config: PatchConfig;
  reverb: number;
  delay: number;
  macros: Macro[];
  factory?: boolean;
}

export interface SampleInfo {
  id: string;
  name: string;
  duration: number;
  source: 'factory' | 'user';
  kind: string;
  createdAt?: number;
}

export interface SampleData {
  id: string;
  name: string;
  blob?: Blob;
  buffer?: AudioBuffer;
  source: 'factory' | 'user';
  kind: string;
  createdAt: number;
}

export interface ArpConfig {
  enabled: boolean;
  rate: number;
  pattern: 'up' | 'down' | 'updown' | 'random' | 'order';
  octaves: number;
  gate: number;
  latch: boolean;
}

export type ChordName =
  | 'off'
  | 'power'
  | 'major'
  | 'minor'
  | 'maj7'
  | 'min7'
  | 'dom7'
  | 'sus2'
  | 'sus4'
  | 'add9'
  | 'octave';

export interface KeyState {
  root: number;
  scale: string;
  chord: ChordName;
}

export interface Scene {
  id: string;
  name: string;
  patchId: string;
  octave: number;
  root: number;
  scale: string;
  chord: ChordName;
  arp: ArpConfig;
  volume: number;
  bpm?: number;
  createdAt: number;
}

export interface LinkTrack {
  index: number;
  name: string;
  layers: number;
  hasAudio: boolean;
  muted: boolean;
  soloed: boolean;
  recording: boolean;
  armed: boolean;
  volume: number;
  peak: number;
  instrument?: string;
}

export interface LinkState {
  bpm: number;
  playing: boolean;
  loopBars: number;
  beatsPerBar: number;
  metronome: boolean;
  quantize: string;
  position: { bar: number; beat: number; phase: number; countIn: number | null };
  loopDuration: number;
  tracks: LinkTrack[];
  selectedTrack: number;
  master: { volume: number; peak: number; reduction: number };
}

export interface LinkStatus {
  reachable: boolean;
  appConnected: boolean;
  version: string | null;
  state: LinkState | null;
  streaming: boolean;
  bytesPerSecond: number;
  lastError: string | null;
}

export type ViewId = 'play' | 'pads' | 'map' | 'library' | 'trainer' | 'live';

export interface GamepadBinding {
  action: string;
  input: string;
}

export interface AppSettings {
  masterVolume: number;
  octave: number;
  velocity: number;
  reverb: number;
  delay: number;
  alwaysOnTop: boolean;
  highContrast: boolean;
  showKeyLabels: boolean;
  clickToPlay: boolean;
  linkEnabled: boolean;
  linkStream: boolean;
  linkMonitor: boolean;
  midiChannel: number;
  keyRoot: number;
  scale: string;
  chord: ChordName;
  arp: ArpConfig;
  gamepadEnabled: boolean;
}
