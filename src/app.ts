import { AudioEngine } from './core/audio';
import { DEFAULT_GAMEPAD_MAP, GamepadInput } from './core/gamepad';
import { QwertyInput } from './core/keyboard';
import { LinkClient } from './core/link';
import { MidiInput, type MidiDeviceInfo } from './core/midi';
import { Performance } from './core/performance';
import { CATEGORY_LABELS, FACTORY_PATCHES } from './core/presets';
import { SampleBank } from './core/samples';
import { CHORDS, SCALES } from './core/theory';
import { clonePatch, RigStore } from './store';
import type {
  AppSettings,
  LinkStatus,
  Patch,
  PatchCategory,
  SampleInfo,
  SampleZone,
  Scene,
  ViewId,
} from './types';
import {
  clamp,
  downloadBlob,
  escapeHtml,
  formatTime,
  isEditableTarget,
  loadJSON,
  noteName,
  saveJSON,
  todayStamp,
  uid,
} from './util';
import { icon, type IconName } from './ui/kit';
import { createLibraryView } from './ui/library';
import { createLiveView } from './ui/live';
import { createMapView } from './ui/map';
import { helpModalHtml, patchModalHtml, promptModalHtml, settingsModalHtml } from './ui/modals';
import { createPadsView } from './ui/pads';
import { createPlayView } from './ui/play';
import { createTrainerView } from './ui/trainer';
import type { ViewFactory, ViewInstance } from './ui/types';
import './styles.css';

const VIEW_FACTORIES: Record<ViewId, ViewFactory> = {
  play: createPlayView,
  pads: createPadsView,
  map: createMapView,
  library: createLibraryView,
  trainer: createTrainerView,
  live: createLiveView,
};

const VIEW_META: Array<{ id: ViewId; label: string; sub: string; icon: IconName }> = [
  { id: 'play', label: 'TOCAR', sub: 'teclado', icon: 'play' },
  { id: 'pads', label: 'PADS', sub: 'bateria', icon: 'pads' },
  { id: 'map', label: 'MAPA', sub: 'controles', icon: 'map' },
  { id: 'library', label: 'BANCO', sub: 'patches', icon: 'library' },
  { id: 'trainer', label: 'TREINO', sub: 'guitar hero', icon: 'trainer' },
  { id: 'live', label: 'PALCO', sub: 'loopforge', icon: 'live' },
];

const VIEW_ORDER: ViewId[] = VIEW_META.map((view) => view.id);
const GAMEPAD_KEY = 'rigforge.gamepad.v1';

type AssignTarget = { kind: 'pad'; note: number } | { kind: 'zone'; zoneId: string };

type ModalState =
  | { kind: 'patch' }
  | { kind: 'settings' }
  | { kind: 'help' }
  | {
      kind: 'prompt';
      title: string;
      message: string;
      value: string;
      confirmLabel: string;
      danger?: boolean;
      onConfirm: (value: string) => void | Promise<void>;
    }
  | {
      kind: 'confirm';
      title: string;
      message: string;
      confirmLabel: string;
      danger?: boolean;
      onConfirm: () => void | Promise<void>;
    };

function formatValue(format: string | undefined, value: number) {
  switch (format) {
    case 'pct':
      return `${Math.round(value * 100)}%`;
    case 'hz':
      return value >= 1000 ? `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)} kHz` : `${Math.round(value)} Hz`;
    case 'ms':
      return value >= 1 ? `${value.toFixed(2)} s` : `${Math.round(value * 1000)} ms`;
    case 'sec':
      return `${value.toFixed(2)} s`;
    case 'semis':
      return `${value >= 0 ? '+' : ''}${value.toFixed(1)} st`;
    case 'pan':
      if (Math.abs(value) < 0.02) return 'CENTRO';
      return value < 0 ? `E ${Math.round(Math.abs(value) * 100)}` : `D ${Math.round(value * 100)}`;
    case 'x':
      return `${value.toFixed(2)}×`;
    default:
      return String(Math.round(value * 100) / 100);
  }
}

export class RigApp {
  readonly root: HTMLElement;
  readonly store = new RigStore();
  readonly audio = new AudioEngine((ctx) => new SampleBank(ctx));
  readonly link = new LinkClient();
  readonly midi = new MidiInput();
  readonly gamepad = new GamepadInput();

  currentPatch: Patch | null = null;
  performance: Performance | null = null;
  qwerty: QwertyInput | null = null;
  private viewInstance: ViewInstance | null = null;
  private topbar!: HTMLElement;
  private rail!: HTMLElement;
  private views!: HTMLElement;
  private statusbar!: HTMLElement;
  private modalRoot!: HTMLElement;
  private toastRoot!: HTMLElement;
  private started = false;
  private powering = false;
  private frame = 0;
  private lastStatusAt = 0;
  private lastModalFocus: HTMLElement | null = null;
  private lastLinkSignature = '';
  private lastErrorShown = '';

  bpm = 120;
  version = '1.0.0';
  platform = 'navegador';
  midiDevices: MidiDeviceInfo[] = [];
  gamepadName: string | null = null;
  gamepadLearning: string | null = null;
  midiLast = '';
  qwertyDown = new Set<number>();
  private gamepadNotes = new Map<string, number>();

  micRecording = false;
  micStartedAt = 0;

  libraryTab: 'patches' | 'samples' = 'patches';
  libraryCategory: PatchCategory | 'all' = 'all';
  libraryQuery = '';
  sampleQuery = '';
  patchModalSearch = '';
  patchDigits = '';

  pendingAssign: AssignTarget | null = null;
  selectedZoneId: string | null = null;

  modal: ModalState | null = null;
  private lastToastAt = 0;

  constructor() {
    const root = document.getElementById('app');
    if (!root) throw new Error('Elemento #app não encontrado.');
    this.root = root;
    const savedMapping = loadJSON<Record<string, string>>(GAMEPAD_KEY, {});
    this.gamepad.mapping = { ...DEFAULT_GAMEPAD_MAP, ...savedMapping };
  }

  get settings() {
    return this.store.settings;
  }

  mount() {
    this.root.innerHTML = this.bootHtml() + `
      <div class="app-shell">
        <header class="topbar" id="topbar"></header>
        <div class="shell-body">
          <nav class="rail" id="rail"></nav>
          <main class="views" id="views"></main>
        </div>
        <footer class="statusbar" id="statusbar"></footer>
      </div>
      <div id="modal-root"></div>
      <div id="toast-root" class="toast-root" aria-live="polite"></div>
    `;
    this.topbar = this.root.querySelector('#topbar')!;
    this.rail = this.root.querySelector('#rail')!;
    this.views = this.root.querySelector('#views')!;
    this.statusbar = this.root.querySelector('#statusbar')!;
    this.modalRoot = this.root.querySelector('#modal-root')!;
    this.toastRoot = this.root.querySelector('#toast-root')!;

    this.root.addEventListener('click', this.onClick);
    this.root.addEventListener('input', this.onInput);
    this.root.addEventListener('change', this.onChange);
    this.root.addEventListener('submit', this.onSubmit);
    window.addEventListener('keydown', this.onGlobalKey, true);
    window.addEventListener('beforeunload', () => {
      this.store.save();
      this.qwerty?.detach();
      this.link.dispose();
      this.audio.dispose();
    });

    this.renderChrome();
    this.renderShell();
    this.applyUiPreferences();
    if (window.rigforge) {
      window.rigforge
        .getInfo()
        .then((info) => {
          this.version = info.version || '1.0.0';
          this.platform = info.platform || 'desktop';
          this.renderShell();
        })
        .catch(() => {
          /* keep browser defaults */
        });
    }
    this.frame = requestAnimationFrame(this.loop);
  }

  private bootHtml() {
    return `<div class="boot-screen" id="boot-screen">
      <div class="boot-grid-bg"></div>
      <div class="boot-scan"></div>
      <div class="boot-card">
        <div class="boot-tag"><span class="boot-led"></span> FORGE FAMILY · INSTRUMENTO 01</div>
        <div class="boot-logo">RIG<span>FORGE</span></div>
        <p class="boot-kicker">ESTAÇÃO DE INSTRUMENTOS AO VIVO</p>
        <h1>Seu rig inteiro<br><em>numa janela.</em></h1>
        <p class="boot-copy">Teclado, pads, sampler, MIDI e controle PS com link direto ao LoopForge. Tudo local, sem plugins, sem nuvem.</p>
        <button class="power-button" data-action="power">
          ${icon('power', 22)}
          <span>LIGAR RIGFORGE</span>
          <small>clique para liberar o áudio</small>
        </button>
        <ul class="boot-features">
          <li><b>01</b><span>Teclado, MIDI e gamepad</span></li>
          <li><b>02</b><span>16 pads e kits editáveis</span></li>
          <li><b>03</b><span>Sampler com samples próprios</span></li>
          <li><b>04</b><span>Áudio direto para o LoopForge</span></li>
        </ul>
        <div class="boot-foot"><span>FUNCIONA OFFLINE</span><span>v${escapeHtml(this.version)}</span><span>AGPL-3.0</span></div>
      </div>
    </div>`;
  }

  private renderShell() {
    const bootFoot = this.root.querySelector('.boot-foot span:nth-child(2)');
    if (bootFoot) bootFoot.textContent = `v${this.version}`;
  }

  /* ------------------------------------------------------------------ chrome */

  private renderChrome() {
    this.renderTopbar();
    this.renderRail();
    this.renderStatusbar();
    this.updateStatus();
  }

  private renderTopbar() {
    const patch = this.currentPatch;
    const scene = this.activeScene();
    const desktop = Boolean(window.rigforge);
    this.topbar.innerHTML = `
      <button class="brand" data-action="view:play" title="RigForge">
        <span class="brand-mark"><i></i><i></i><i></i></span>
        <span class="brand-word">RIG<em>FORGE</em></span>
      </button>
      <div class="topbar-center">
        <button class="patch-chip" data-action="patch-modal" title="Selecionar patch por código (F8)">
          <span class="patch-chip-code">${escapeHtml(patch?.code ?? '---')}</span>
          <span class="patch-chip-info"><small>PATCH</small><strong>${escapeHtml(patch?.name ?? '—')}</strong></span>
        </button>
        <div class="patch-arrows">
          <button class="icon-btn" data-action="patch-step" data-delta="-1" title="Patch anterior (↓)">${icon('prev', 16)}</button>
          <button class="icon-btn" data-action="patch-step" data-delta="1" title="Próximo patch (↑)">${icon('next', 16)}</button>
        </div>
        <span class="topbar-cat">${escapeHtml(patch ? CATEGORY_LABELS[patch.category] : 'RIGFORGE')}</span>
      </div>
      <div class="topbar-right">
        <button class="scene-chip" data-action="view:live" title="Abrir palco">
          <span>CENA</span><strong>${escapeHtml(scene?.name ?? '—')}</strong>
        </button>
        <span class="link-chip off" data-link-chip><i></i><span data-link-label>SEM LINK</span></span>
        <button class="icon-btn" data-action="help" title="Ajuda">${icon('help', 18)}</button>
        <button class="icon-btn" data-action="settings" title="Ajustes (F9)">${icon('settings', 18)}</button>
        ${desktop ? `<div class="window-controls">
          <button class="win-btn" data-action="window-min" aria-label="Minimizar">${icon('minimize', 16)}</button>
          <button class="win-btn" data-action="window-max" aria-label="Maximizar">${icon('maximize', 14)}</button>
          <button class="win-btn close" data-action="window-close" aria-label="Fechar">${icon('close', 16)}</button>
        </div>` : ''}
      </div>`;
  }

  private renderRail() {
    this.rail.innerHTML = `
      <div class="rail-top">${VIEW_META.map(
        (view, index) => `<button class="rail-btn ${this.store.view === view.id ? 'active' : ''}" data-action="view:${view.id}" data-view="${view.id}">
          <span class="rail-icon">${icon(view.icon, 21)}</span>
          <span class="rail-label"><strong>${view.label}</strong><small>${view.sub}</small></span>
          <span class="rail-fkey">F${index + 1}</span>
        </button>`,
      ).join('')}</div>
      <div class="rail-bottom">
        <div class="rail-master"><span>MASTER</span><div class="mini-meter"><i data-meter></i></div></div>
        <div class="rail-panic"><button data-action="panic" title="Silenciar tudo (Esc)">${icon('power', 18)}<span>PÂNICO</span></button></div>
      </div>`;
  }

  private renderStatusbar() {
    this.statusbar.innerHTML = `
      <div class="status-left">
        <span class="status-item" id="status-midi">${icon('usb', 13)} MIDI: —</span>
        <span class="status-item" id="status-gamepad">${icon('gamepad', 13)} GAMEPAD: —</span>
      </div>
      <div class="status-hint">Z–M / Q–U tocam · ←→ oitava · ↑↓ patch · ESPAÇO hold · ESC pânico</div>
      <div class="status-right">
        <span class="status-item" id="status-bpm">120 BPM</span>
        <span class="status-item" id="status-voices">0 VOZES</span>
        <span class="status-item" id="status-rate">— kHz</span>
      </div>`;
  }

  private updateStatus() {
    if (!this.statusbar) return;
    const midi = this.midiDevices.length ? `${this.midiDevices.length} DISPOSITIVO${this.midiDevices.length > 1 ? 'S' : ''}` : 'SEM MIDI';
    const gamepad = this.gamepadName ? this.gamepadName.slice(0, 26) : this.store.settings.gamepadEnabled ? 'PROCURANDO' : 'DESLIGADO';
    const midiEl = this.root.querySelector('#status-midi');
    if (midiEl) midiEl.innerHTML = `${icon('usb', 13)} MIDI: ${escapeHtml(midi)}`;
    const padEl = this.root.querySelector('#status-gamepad');
    if (padEl) padEl.innerHTML = `${icon('gamepad', 13)} GAMEPAD: ${escapeHtml(gamepad)}`;
    const bpmEl = this.root.querySelector('#status-bpm');
    if (bpmEl) bpmEl.textContent = `${Math.round(this.bpm)} BPM`;
    const voicesEl = this.root.querySelector('#status-voices');
    if (voicesEl) voicesEl.textContent = `${this.audio.activeVoices} VOZES`;
    const rateEl = this.root.querySelector('#status-rate');
    if (rateEl) rateEl.textContent = `${(this.audio.sampleRate / 1000).toFixed(1)} kHz`;
    const meter = this.audio.getMeter();
    const level = clamp(meter.peak * 1.2, 0, 1);
    this.root.querySelectorAll<HTMLElement>('[data-meter]').forEach((el) => {
      el.style.setProperty('--level', `${level * 100}%`);
      el.classList.toggle('clip', level > 0.96);
    });
    this.updateLinkChip();
    const bpmTargets = this.root.querySelectorAll<HTMLElement>('[data-link-bpm]');
    bpmTargets.forEach((el) => (el.textContent = String(Math.round(this.bpm))));
  }

  private updateLinkChip() {
    const status = this.link.status;
    const label = status.streaming ? 'TRANSMITINDO' : status.appConnected ? 'CONECTADO' : status.reachable ? 'PONTE OK' : 'SEM LINK';
    this.root.querySelectorAll<HTMLElement>('[data-link-chip]').forEach((chip) => {
      chip.classList.toggle('live', status.streaming);
      chip.classList.toggle('ready', !status.streaming && status.appConnected);
      chip.classList.toggle('idle', !status.appConnected && status.reachable);
      chip.classList.toggle('off', !status.reachable);
      const text = chip.querySelector<HTMLElement>('[data-link-label]');
      if (text) text.textContent = label;
    });
  }

  private newToastKind(kind: 'ok' | 'warn' | 'error' | 'info') {
    if (kind === 'ok') return 'check' as IconName;
    if (kind === 'warn') return 'bolt' as IconName;
    if (kind === 'error') return 'close' as IconName;
    return 'link' as IconName;
  }

  toast(title: string, message = '', kind: 'ok' | 'warn' | 'error' | 'info' = 'info') {
    if (!this.toastRoot) return;
    const now = Date.now();
    if (now - this.lastToastAt < 80) return;
    this.lastToastAt = now;
    while (this.toastRoot.children.length >= 4) this.toastRoot.firstElementChild?.remove();
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.innerHTML = `${icon(this.newToastKind(kind), 19)}<div><strong>${escapeHtml(title)}</strong>${message ? `<span>${escapeHtml(message)}</span>` : ''}</div>`;
    this.toastRoot.append(el);
    window.setTimeout(() => el.classList.add('out'), 3800);
    window.setTimeout(() => el.remove(), 4400);
  }

  /* ------------------------------------------------------------------- views */

  setView(view: ViewId) {
    if (!VIEW_ORDER.includes(view)) return;
    this.store.view = view;
    this.store.save();
    this.closeModal();
    this.renderRail();
    if (!this.started) return;
    this.renderView();
  }

  private renderView() {
    if (!this.started) return;
    this.viewInstance?.destroy?.();
    this.viewInstance = null;
    const factory = VIEW_FACTORIES[this.store.view] ?? createPlayView;
    try {
      const instance = factory(this);
      this.viewInstance = instance;
      this.views.innerHTML = instance.html;
      instance.mount(this.views, this);
      this.views.scrollTop = 0;
    } catch (error: any) {
      console.error('Falha ao montar a tela', error);
      this.views.innerHTML = `<div class="panel"><h2>Não foi possível abrir esta tela</h2><p class="muted">${escapeHtml(
        error?.message || String(error),
      )}</p></div>`;
    }
    this.updateStatus();
  }

  private renderIfView(view: ViewId) {
    if (this.store.view === view && !this.modal) this.renderView();
  }

  /* -------------------------------------------------------------------- boot */

  private async powerOn() {
    if (this.started || this.powering) return;
    this.powering = true;
    const button = this.root.querySelector<HTMLButtonElement>('[data-action="power"]');
    if (button) {
      button.disabled = true;
      button.classList.add('loading');
      const span = button.querySelector('span');
      if (span) span.textContent = 'LIGANDO…';
    }
    try {
      await this.audio.init();
      this.performance = new Performance(this.audio, this.store.settings, null);
      this.performance.onChange = () => {};
      this.setupQwerty();
      this.setupGamepad();
      const initial = this.store.patch(this.store.lastPatchId) ?? FACTORY_PATCHES[0];
      this.currentPatch = initial;
      this.audio.setPatch(initial);
      this.applyPatchSettings(initial);
      this.audio.setMasterVolume(this.effectiveMasterVolume());
      this.syncBpm(this.activeScene()?.bpm ?? 120);
      this.link.attach(this.audio);
      this.link.onStatus = (status) => this.handleLinkStatus(status);
      this.link.setStreamEnabled(this.store.settings.linkStream);
      if (this.store.settings.linkEnabled) this.link.start();
      this.started = true;
      this.powering = false;
      document.body.classList.add('is-on');
      this.applyUiPreferences();
      this.renderChrome();
      this.renderView();
      this.initMidi().catch(() => {
        /* optional */
      });
      this.toast('RigForge ligado', 'Teclado, mouse, gamepad e MIDI prontos.', 'ok');
    } catch (error: any) {
      this.powering = false;
      if (button) {
        button.disabled = false;
        button.classList.remove('loading');
        const span = button.querySelector('span');
        if (span) span.textContent = 'LIGAR RIGFORGE';
      }
      this.toast('Não foi possível ligar o áudio', error?.message || String(error), 'error');
      console.error(error);
    }
  }

  keyBase() {
    if (this.currentPatch?.config.engine === 'drums') return 36;
    return (this.store.settings.octave + 1) * 12;
  }

  private applyQwertyBase() {
    this.qwerty?.setBase(this.keyBase());
    this.qwerty?.setVelocity(this.store.settings.velocity);
  }

  private setupQwerty() {
    if (this.qwerty) this.qwerty.detach();
    this.qwerty = new QwertyInput({
      noteOn: (midi, velocity) => {
        this.qwertyDown.add(midi);
        this.performance?.noteOn(midi, velocity, 'key');
      },
      noteOff: (midi) => {
        this.qwertyDown.delete(midi);
        this.performance?.noteOff(midi, 'key');
      },
      octave: (delta) => this.changeOctave(delta),
      patch: (delta) => this.stepPatch(delta),
      hold: () => this.toggleHold(),
      panic: () => this.panic(),
      view: (index) => this.setView(VIEW_ORDER[index] ?? 'play'),
      settings: () => this.openSettings(),
    });
    this.qwerty.setBase(this.keyBase());
    this.qwerty.setVelocity(this.store.settings.velocity);
    this.qwerty.attach();
  }

  private setupGamepad() {
    this.gamepad.setHandlers({
      onAction: (action, pressed) => this.handleGamepadAction(action, pressed),
      onAxis: (action, value) => {
        if (action === 'pitch') this.performance?.setPitchBend(value * 2);
        else if (action === 'mod') this.performance?.setModWheel(value);
        else if (action === 'macro1') this.setMacro(0, value);
        else if (action === 'macro2') this.setMacro(2, value);
      },
      onDevices: (name) => {
        const changed = this.gamepadName !== name;
        this.gamepadName = name;
        this.updateStatus();
        if (changed && this.store.view === 'map') this.renderIfView('map');
      },
    });
    this.gamepad.mapping = {
      ...DEFAULT_GAMEPAD_MAP,
      ...loadJSON<Record<string, string>>(GAMEPAD_KEY, {}),
    };
    if (this.store.settings.gamepadEnabled) this.gamepad.start();
    else this.gamepad.stop();
  }

  private handleGamepadAction(action: string, pressed: boolean) {
    if (action.startsWith('learned:')) return;
    if (['pad1', 'pad2', 'pad3', 'pad4'].includes(action)) {
      if (pressed) {
        const index = Number(action.slice(3)) - 1;
        const note = this.performance?.degreeNote(index) ?? 60;
        this.gamepadNotes.set(action, note);
        this.performance?.noteOn(note, this.store.settings.velocity, 'gamepad');
      } else {
        const note = this.gamepadNotes.get(action);
        if (note != null) this.performance?.noteOff(note, 'gamepad');
        this.gamepadNotes.delete(action);
      }
      return;
    }
    if (!pressed) return;
    if (action === 'octaveDown') this.changeOctave(-1);
    else if (action === 'octaveUp') this.changeOctave(1);
    else if (action === 'scenePrev') this.stepScene(-1);
    else if (action === 'sceneNext') this.stepScene(1);
    else if (action === 'panic') this.panic();
    else if (action === 'linkPlay') this.linkPlay();
  }

  private async initMidi(notify = false) {
    try {
      this.midi.setHandlers({
        onNoteOn: (midi, velocity) => {
          this.performance?.noteOn(midi, velocity, 'midi');
          this.midiLast = `NOTE ON ${noteName(midi)} · VEL ${Math.round(velocity * 127)}`;
        },
        onNoteOff: (midi) => {
          this.performance?.noteOff(midi, 'midi');
          this.midiLast = `NOTE OFF ${noteName(midi)}`;
        },
        onPitchBend: (semitones) => {
          this.performance?.setPitchBend(semitones);
          this.midiLast = `PITCH ${semitones >= 0 ? '+' : ''}${semitones.toFixed(2)} st`;
        },
        onModWheel: (value) => {
          this.performance?.setModWheel(value);
          this.midiLast = `MOD ${Math.round(value * 127)}`;
        },
        onSustain: (down) => {
          this.performance?.setSustain(down);
          this.midiLast = `SUSTAIN ${down ? 'ON' : 'OFF'}`;
        },
        onProgram: (program) => {
          const list = this.store.allPatches();
          if (!list.length) return;
          const patch = list[program % list.length];
          this.midiLast = `PROGRAM ${program} · ${patch.name}`;
          this.loadPatch(patch);
        },
        onControl: (cc, value) => {
          this.midiLast = `CC ${cc} · ${value}`;
        },
        onDevices: (devices) => {
          this.midiDevices = devices;
          this.updateStatus();
          if (this.store.view === 'map') this.renderIfView('map');
        },
      });
      const devices = await this.midi.init();
      this.midiDevices = devices;
      this.midi.setChannel(this.store.settings.midiChannel);
      this.updateStatus();
      if (notify) {
        this.toast(
          devices.length ? 'MIDI conectado' : 'MIDI sem dispositivos',
          devices.length ? devices.map((device) => device.name).join(', ') : 'Conecte o controlador e tente de novo.',
          devices.length ? 'ok' : 'warn',
        );
      }
    } catch (error: any) {
      if (notify) this.toast('MIDI indisponível', error?.message || 'Este navegador não liberou o Web MIDI.', 'warn');
    }
  }

  /* ------------------------------------------------------------------ patches */

  private applyPatchSettings(patch: Patch) {
    patch.macros.forEach((macro, index) => this.audio.setMacro(index, macro.value));
    this.audio.setSends(this.store.settings.reverb, this.store.settings.delay);
    this.audio.setInstrumentVolume(this.effectiveInstrumentVolume(patch));
    this.audio.setTempo(this.bpm);
    this.performance?.configure(this.store.settings, patch);
    this.applyQwertyBase();
  }

  private effectiveInstrumentVolume(patch: Patch) {
    const scene = this.activeScene();
    const factor = scene && scene.patchId === patch.id ? scene.volume : 1;
    return clamp(patch.config.volume * factor, 0, 1.5);
  }

  private effectiveMasterVolume() {
    return this.store.settings.linkMonitor ? this.store.settings.masterVolume : 0;
  }

  loadPatch(patch: Patch, options: { silent?: boolean; render?: boolean } = {}) {
    if (!patch) return;
    this.performance?.allNotesOff();
    this.currentPatch = patch;
    this.store.lastPatchId = patch.id;
    this.store.save();
    if (this.started) {
      this.audio.setPatch(patch);
      this.applyPatchSettings(patch);
    }
    this.applyQwertyBase();
    if (options.render !== false) {
      this.renderChrome();
      this.renderView();
    }
    if (!options.silent) this.toast(`Patch ${patch.code}`, patch.name, 'ok');
  }

  private patchList() {
    return [...this.store.allPatches()].sort((a, b) => a.code.localeCompare(b.code));
  }

  stepPatch(delta: number) {
    const list = this.patchList();
    if (!list.length) return;
    const index = list.findIndex((patch) => patch.id === this.currentPatch?.id);
    const next = list[((index < 0 ? 0 : index) + delta + list.length) % list.length];
    this.loadPatch(next);
  }

  randomPatch() {
    const list = this.store.allPatches();
    if (!list.length) return;
    let patch = list[Math.floor(Math.random() * list.length)];
    if (patch.id === this.currentPatch?.id && list.length > 1) {
      patch = list[(list.indexOf(patch) + 1) % list.length];
    }
    this.loadPatch(patch);
  }

  private savePatchAs() {
    const patch = this.currentPatch;
    if (!patch) return;
    this.prompt('Salvar patch', 'Uma cópia editável é criada no banco. O patch de fábrica não muda.', `${patch.name} REMIX`, 'SALVAR', (name) => {
      const copy = clonePatch(patch, this.store.nextPatchCode(), name || `${patch.name} REMIX`);
      this.store.addUserPatch(copy);
      this.loadPatch(copy, { silent: true });
      this.toast('Patch salvo', `${copy.code} · ${copy.name}`, 'ok');
    });
  }

  private ensureEditablePatch(): Patch | null {
    let patch = this.currentPatch;
    if (!patch) return null;
    if (patch.factory) {
      const copy = clonePatch(patch, this.store.nextPatchCode(), patch.name);
      this.store.addUserPatch(copy);
      this.currentPatch = copy;
      this.store.lastPatchId = copy.id;
      this.audio.setPatch(copy);
      this.applyPatchSettings(copy);
      this.store.save();
      patch = copy;
    }
    return patch;
  }

  setMacro(index: number, value: number) {
    const macro = this.currentPatch?.macros[index];
    if (!macro) return;
    macro.value = clamp(value, 0, 1);
    this.audio.setMacro(index, macro.value);
    const out = this.root.querySelector<HTMLElement>(`[data-macro-out="${index}"]`);
    if (out) out.textContent = `${Math.round(macro.value * 100)}`;
    if (this.currentPatch && !this.currentPatch.factory) {
      this.store.savePatches();
    }
  }

  /* --------------------------------------------------------------- performance */

  private changeOctave(delta: number) {
    const next = clamp(this.store.settings.octave + delta, 0, 7);
    if (next === this.store.settings.octave) return;
    this.store.settings.octave = next;
    this.store.save();
    this.performance?.configure(this.store.settings, this.currentPatch);
    this.applyQwertyBase();
    this.renderView();
  }

  private toggleHold() {
    this.performance?.toggleHold();
    this.renderView();
  }

  panic() {
    if (this.modal) {
      this.closeModal();
      return;
    }
    this.performance?.panic();
    this.qwertyDown.clear();
    this.toast('Silêncio', 'Todas as notas foram cortadas.', 'warn');
  }

  private updateSetting(key: keyof AppSettings, raw: string | number | boolean) {
    const settings = this.store.settings;
    switch (key) {
      case 'masterVolume':
      case 'velocity':
      case 'reverb':
      case 'delay':
        (settings[key] as number) = clamp(Number(raw), 0, key === 'velocity' ? 1 : 2);
        break;
      case 'octave':
        settings.octave = clamp(Math.round(Number(raw)), 0, 7);
        break;
      case 'midiChannel':
        settings.midiChannel = clamp(Math.round(Number(raw)), 0, 16);
        break;
      case 'keyRoot':
        settings.keyRoot = clamp(Math.round(Number(raw)), 0, 11);
        break;
      case 'scale':
        settings.scale = String(raw);
        break;
      case 'chord':
        settings.chord = String(raw) as AppSettings['chord'];
        break;
      default:
        if (typeof raw === 'boolean') (settings as any)[key] = raw;
        break;
    }
    this.store.save();
    this.applySettingEffects(key);
  }

  private applySettingEffects(key: keyof AppSettings) {
    const settings = this.store.settings;
    if (key === 'masterVolume' || key === 'linkMonitor') {
      this.audio.setMasterVolume(this.effectiveMasterVolume());
    } else if (key === 'velocity') {
      this.qwerty?.setVelocity(settings.velocity);
    } else if (key === 'reverb' || key === 'delay') {
      this.audio.setSends(settings.reverb, settings.delay);
    } else if (key === 'octave' || key === 'keyRoot' || key === 'scale' || key === 'chord') {
      this.performance?.configure(settings, this.currentPatch);
      this.applyQwertyBase();
    } else if (key === 'midiChannel') {
      this.midi.setChannel(settings.midiChannel);
    } else if (key === 'highContrast') {
      this.applyUiPreferences();
    } else if (key === 'alwaysOnTop') {
      window.rigforge?.setAlwaysOnTop(settings.alwaysOnTop).catch(() => {
        /* browser mode */
      });
    } else if (key === 'linkEnabled') {
      if (settings.linkEnabled) this.link.start();
      else this.link.stop();
    } else if (key === 'linkStream') {
      this.link.setStreamEnabled(settings.linkStream);
    } else if (key === 'gamepadEnabled') {
      if (settings.gamepadEnabled) this.gamepad.start();
      else {
        this.gamepad.stop();
        this.gamepadName = null;
      }
      this.updateStatus();
    }
  }

  private toggleSetting(key: keyof AppSettings) {
    const settings = this.store.settings;
    if (typeof settings[key] === 'boolean') {
      (settings as any)[key] = !(settings as any)[key];
      this.store.save();
      this.applySettingEffects(key);
      if (this.modal?.kind === 'settings') this.renderModal();
      this.updateStatus();
    }
  }

  private applyUiPreferences() {
    document.body.classList.toggle('contrast', this.store.settings.highContrast);
  }

  private setArp(partial: Partial<AppSettings['arp']>, rerender = false) {
    Object.assign(this.store.settings.arp, partial);
    this.store.save();
    this.performance?.configure(this.store.settings, this.currentPatch);
    if (rerender) this.renderView();
  }

  /* -------------------------------------------------------------------- link */

  private handleLinkStatus(status: LinkStatus) {
    if (status.state) {
      this.syncBpm(status.state.bpm);
      const signature = [
        status.state.playing,
        status.state.bpm,
        status.state.metronome,
        status.state.loopBars,
        status.state.selectedTrack,
        status.state.tracks
          .map((track) => `${track.name}:${track.layers}:${track.muted}:${track.recording}:${track.armed}:${track.soloed}`)
          .join(','),
      ].join('|');
      if (signature !== this.lastLinkSignature) {
        this.lastLinkSignature = signature;
        this.renderIfView('live');
      }
    }
    this.updateLinkChip();
    if (status.lastError && status.lastError !== this.lastErrorShown) {
      this.lastErrorShown = status.lastError;
      this.toast('Link do LoopForge', status.lastError, 'warn');
    }
  }

  private syncBpm(bpm: number) {
    if (!Number.isFinite(bpm)) return;
    this.bpm = clamp(bpm, 40, 300);
    this.performance?.setBpm(this.bpm);
    this.audio.setTempo(this.bpm);
  }

  private async linkPlay() {
    if (!this.link.status.appConnected) {
      this.toast('LoopForge fechado', 'Abra o LoopForge para usar o transporte.', 'warn');
      await this.openLoopForge();
      return;
    }
    try {
      await this.link.toggleTransport();
      window.setTimeout(() => this.renderIfView('live'), 160);
    } catch (error: any) {
      this.toast('Transporte', error?.message || String(error), 'error');
    }
  }

  private async setLinkBpm(delta: number) {
    const target = clamp(Math.round(this.bpm + delta), 40, 300);
    if (this.link.status.appConnected) {
      try {
        await this.link.setBpm(target);
        this.syncBpm(target);
        this.renderIfView('live');
        return;
      } catch (error: any) {
        this.toast('BPM', error?.message || String(error), 'error');
        return;
      }
    }
    this.syncBpm(target);
    this.renderIfView('live');
  }

  private async tapTempo() {
    if (this.link.status.appConnected) {
      try {
        const result = await this.link.tapTempo();
        const bpm = Number((result as any)?.bpm);
        if (Number.isFinite(bpm)) this.syncBpm(bpm);
        this.renderIfView('live');
        return;
      } catch {
        /* fall back to local taps */
      }
    }
    const taps = (this as any)._taps as number[] | undefined;
    const now = performance.now();
    const list = taps?.filter((time) => now - time < 2200) ?? [];
    list.push(now);
    (this as any)._taps = list.slice(-6);
    if (list.length >= 2) {
      const gaps: number[] = [];
      for (let i = 1; i < list.length; i++) gaps.push(list[i] - list[i - 1]);
      const average = gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
      if (average > 200) this.syncBpm(60000 / average);
      this.renderIfView('live');
    }
  }

  private async linkRecord(index: number) {
    if (!this.link.status.appConnected) {
      this.toast('LoopForge fechado', 'Abra o LoopForge e tente de novo.', 'warn');
      await this.openLoopForge();
      return;
    }
    try {
      const result: any = await this.link.recordTrack(index);
      this.toast(`Faixa ${index + 1}`, result?.message ?? 'Gravação agendada.', 'ok');
      window.setTimeout(() => this.renderIfView('live'), 400);
    } catch (error: any) {
      this.toast('Gravação', error?.message || String(error), 'error');
    }
  }

  private async toggleTrackMute(index: number) {
    const track = this.link.status.state?.tracks.find((item) => item.index === index);
    if (!track || !this.link.status.appConnected) return;
    try {
      await this.link.command('track.set', { index, param: 'mute', value: !track.muted });
      window.setTimeout(() => this.renderIfView('live'), 140);
    } catch (error: any) {
      this.toast('Faixa', error?.message || String(error), 'error');
    }
  }

  private async toggleMetronome() {
    const state = this.link.status.state;
    if (!this.link.status.appConnected || !state) return;
    try {
      await this.link.command('transport.setMetronome', { on: !state.metronome });
      window.setTimeout(() => this.renderIfView('live'), 140);
    } catch (error: any) {
      this.toast('Metrônomo', error?.message || String(error), 'error');
    }
  }

  async openLoopForge() {
    try {
      await this.link.openLoopForge();
    } catch (error: any) {
      this.toast('LoopForge', error?.message || String(error), 'error');
    }
  }

  async stageMode() {
    this.setView('live');
    try {
      await this.link.stageMode();
      this.toast('Modo palco', 'RigForge e LoopForge lado a lado.', 'ok');
    } catch (error: any) {
      this.toast('Modo palco', error?.message || String(error), 'error');
    }
  }

  /* ------------------------------------------------------------------ scenes */

  activeScene(): Scene | null {
    return this.store.scene(this.store.activeSceneId);
  }

  private scenePatch(scene: Scene) {
    return this.store.patch(scene.patchId);
  }

  private activateScene(id: string) {
    const scene = this.store.scene(id);
    if (!scene) return;
    const patch = this.scenePatch(scene);
    if (!patch) {
      this.toast('Cena sem patch', 'O patch desta cena foi excluído.', 'warn');
      return;
    }
    this.store.activeSceneId = scene.id;
    const settings = this.store.settings;
    settings.octave = scene.octave;
    settings.keyRoot = scene.root;
    settings.scale = scene.scale;
    settings.chord = scene.chord;
    settings.arp = { ...scene.arp };
    this.store.save();
    this.loadPatch(patch, { silent: true });
    this.syncBpm(scene.bpm ?? this.bpm);
    if (this.link.status.appConnected && scene.bpm && !this.link.status.state?.playing) {
      this.link.setBpm(scene.bpm).catch(() => {
        /* local bpm is already applied */
      });
    }
    this.renderChrome();
    this.renderView();
  }

  private stepScene(delta: number) {
    const scenes = this.store.scenes;
    if (!scenes.length) return;
    const index = scenes.findIndex((scene) => scene.id === this.store.activeSceneId);
    const next = scenes[((index < 0 ? 0 : index) + delta + scenes.length) % scenes.length];
    this.activateScene(next.id);
  }

  private createScene(name: string) {
    const patch = this.currentPatch;
    if (!patch) return;
    const scene: Scene = {
      id: uid('scn'),
      name: name || `Cena ${this.store.scenes.length + 1}`,
      patchId: patch.id,
      octave: this.store.settings.octave,
      root: this.store.settings.keyRoot,
      scale: this.store.settings.scale,
      chord: this.store.settings.chord,
      arp: { ...this.store.settings.arp },
      volume: this.activeScene()?.volume ?? 0.9,
      bpm: this.bpm,
      createdAt: Date.now(),
    };
    this.store.scenes.push(scene);
    this.store.activeSceneId = scene.id;
    this.store.save();
    this.renderChrome();
    this.renderView();
    this.toast('Cena criada', scene.name, 'ok');
  }

  private saveActiveScene() {
    const scene = this.activeScene();
    if (!scene) {
      this.prompt('Nova cena', 'Dê um nome à cena com o patch e os ajustes atuais.', `Cena ${this.store.scenes.length + 1}`, 'CRIAR', (name) => {
        this.createScene(name);
      });
      return;
    }
    const patch = this.currentPatch;
    if (!patch) return;
    scene.patchId = patch.id;
    scene.octave = this.store.settings.octave;
    scene.root = this.store.settings.keyRoot;
    scene.scale = this.store.settings.scale;
    scene.chord = this.store.settings.chord;
    scene.arp = { ...this.store.settings.arp };
    scene.bpm = this.bpm;
    this.store.save();
    this.renderView();
    this.toast('Cena salva', scene.name, 'ok');
  }

  private renameScene(id: string) {
    const scene = this.store.scene(id);
    if (!scene) return;
    this.prompt('Renomear cena', 'O nome aparece no palco e nos controles.', scene.name, 'SALVAR', (name) => {
      scene.name = name || scene.name;
      this.store.save();
      this.renderChrome();
      this.renderView();
    });
  }

  private deleteScene(id: string) {
    const scene = this.store.scene(id);
    if (!scene) return;
    this.confirm('Excluir cena', `“${scene.name}” será removida da lista.`, 'EXCLUIR', () => {
      this.store.scenes = this.store.scenes.filter((item) => item.id !== id);
      if (this.store.activeSceneId === id) this.store.activeSceneId = this.store.scenes[0]?.id ?? null;
      this.store.save();
      this.renderChrome();
      this.renderView();
    });
  }

  /* ----------------------------------------------------------------- samples */

  sampleList(): SampleInfo[] {
    return this.audio.bank?.list() ?? [];
  }

  sampleCount() {
    return this.audio.bank?.list().length ?? 0;
  }

  sampleCountLabel() {
    const list = this.sampleList();
    const mine = list.filter((item) => item.source === 'user').length;
    return `${list.length} samples · ${mine} meus`;
  }

  sampleInfo(id: string) {
    return this.audio.bank?.info(id) ?? null;
  }

  sampleName(id: string) {
    if (!id) return 'Sem sample';
    return this.audio.bank?.info(id)?.name ?? 'Sample ausente';
  }

  sampleKind(id: string) {
    if (!id) return 'atribua uma amostra';
    const info = this.audio.bank?.info(id);
    return info ? `${info.kind || 'áudio'}${info.duration ? ` · ${formatTime(info.duration)}` : ''}` : 'sample ausente';
  }

  isSampleAssigned(id: string) {
    const patch = this.currentPatch;
    if (!patch) return false;
    if (patch.config.engine === 'drums') return patch.config.pads.some((pad) => pad.sampleId === id);
    if (patch.config.engine === 'sampler') return patch.config.zones.some((zone) => zone.sampleId === id);
    return false;
  }

  micElapsedLabel() {
    if (!this.micRecording) return '0:00';
    return formatTime((Date.now() - this.micStartedAt) / 1000);
  }

  private selectedPad() {
    const patch = this.currentPatch;
    if (!patch || patch.config.engine !== 'drums') return null;
    return patch.config.pads.find((pad) => pad.note === this.store.selectedPad) ?? patch.config.pads[0] ?? null;
  }

  private selectedZone() {
    const patch = this.currentPatch;
    if (!patch || patch.config.engine !== 'sampler') return null;
    return patch.config.zones.find((zone) => zone.id === this.selectedZoneId) ?? patch.config.zones[0] ?? null;
  }

  pendingAssignLabel() {
    const target = this.pendingAssign;
    if (!target) return '';
    if (target.kind === 'pad') {
      const pad = this.selectedPad();
      const label = pad?.label ?? `PAD ${target.note}`;
      return `Destino: pad ${String(target.note).padStart(2, '0')} · ${label}`;
    }
    const zone = this.currentPatch?.config.engine === 'sampler'
      ? this.currentPatch.config.zones.find((item) => item.id === target.zoneId)
      : null;
    return zone ? `Destino: zona ${zone.low}–${zone.high}` : 'Destino: zona do sampler';
  }

  setPendingAssign(target: AssignTarget | null) {
    this.pendingAssign = target;
    this.renderView();
  }

  assignSampleFromLibrary(sampleId: string) {
    if (this.pendingAssign) {
      const target = this.pendingAssign;
      this.pendingAssign = null;
      this.assignSampleToTarget(sampleId, target);
      return;
    }
    const patch = this.currentPatch;
    if (patch?.config.engine === 'drums') {
      this.assignSampleToTarget(sampleId, { kind: 'pad', note: this.store.selectedPad });
      return;
    }
    if (patch?.config.engine === 'sampler' && this.selectedZoneId) {
      this.assignSampleToTarget(sampleId, { kind: 'zone', zoneId: this.selectedZoneId });
      return;
    }
    this.toast('Escolha um destino', 'Abra um kit, selecione um pad ou zona e use “Trocar”.', 'warn');
  }

  private assignSampleToTarget(sampleId: string, target: AssignTarget) {
    const patch = this.ensureEditablePatch();
    if (!patch) return;
    if (target.kind === 'pad' && patch.config.engine === 'drums') {
      const pad = patch.config.pads.find((item) => item.note === target.note);
      if (!pad) return;
      pad.sampleId = sampleId;
      this.audio.updatePad(pad);
      this.store.savePatches();
      this.toast('Sample atribuído', `${this.sampleName(sampleId)} → pad ${String(target.note).padStart(2, '0')}`, 'ok');
    } else if (target.kind === 'zone' && patch.config.engine === 'sampler') {
      const zone = patch.config.zones.find((item) => item.id === target.zoneId);
      if (!zone) return;
      zone.sampleId = sampleId;
      this.audio.updateZone(zone);
      this.store.savePatches();
      this.store.save();
      this.toast('Sample atribuído', `${this.sampleName(sampleId)} → zona ${zone.low}–${zone.high}`, 'ok');
    }
    this.libraryTab = 'samples';
    this.renderChrome();
    this.renderView();
  }

  private updatePadField(note: number, field: string, value: string | number) {
    const patch = this.currentPatch;
    if (!patch || patch.config.engine !== 'drums') return;
    const before = patch.config.pads.find((item) => item.note === note);
    if (!before) return;
    const editable = this.ensureEditablePatch();
    if (!editable || editable.config.engine !== 'drums') return;
    const pad = editable.config.pads.find((item) => item.note === note);
    if (!pad) return;
    if (field === 'color') {
      pad.color = String(value);
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      (pad as any)[field] = value;
    }
    if (field === 'start' && pad.start > pad.end - 0.02) pad.end = Math.min(1, pad.start + 0.02);
    if (field === 'end' && pad.end < pad.start + 0.02) pad.start = Math.max(0, pad.end - 0.02);
    this.audio.updatePad(pad);
    this.store.savePatches();
  }

  private togglePadField(field: 'reverse' | 'loop') {
    const patch = this.currentPatch;
    if (!patch || patch.config.engine !== 'drums') return;
    const pad = patch.config.pads.find((item) => item.note === this.store.selectedPad);
    if (!pad) return;
    const editable = this.ensureEditablePatch();
    if (!editable || editable.config.engine !== 'drums') return;
    const target = editable.config.pads.find((item) => item.note === pad.note);
    if (!target) return;
    target[field] = !target[field];
    this.audio.updatePad(target);
    this.store.savePatches();
    this.renderView();
  }

  private updateZoneField(zoneId: string, field: string, value: string | number) {
    const patch = this.currentPatch;
    if (!patch || patch.config.engine !== 'sampler') return;
    const zone = patch.config.zones.find((item) => item.id === zoneId);
    if (!zone) return;
    const editable = this.ensureEditablePatch();
    if (!editable || editable.config.engine !== 'sampler') return;
    const target = editable.config.zones.find((item) => item.id === zoneId);
    if (!target) return;
    if (typeof value === 'number' && Number.isFinite(value)) (target as any)[field] = value;
    if (target.low > target.high) target.high = target.low;
    if (target.high < target.low) target.low = target.high;
    this.audio.updateZone(target);
    this.store.savePatches();
  }

  private toggleZoneField(field: 'reverse' | 'loop') {
    const zone = this.selectedZone();
    if (!zone) return;
    const editable = this.ensureEditablePatch();
    if (!editable || editable.config.engine !== 'sampler') return;
    const target = editable.config.zones.find((item) => item.id === zone.id);
    if (!target) return;
    target[field] = !target[field];
    this.audio.updateZone(target);
    this.store.savePatches();
    this.renderView();
  }

  private addZone() {
    const editable = this.ensureEditablePatch();
    if (!editable || editable.config.engine !== 'sampler') return;
    const last = editable.config.zones[editable.config.zones.length - 1];
    const low = last ? Math.min(127, last.high + 1) : 48;
    const high = Math.min(127, low + 11);
    const zone: SampleZone = {
      id: uid('zone'),
      sampleId: last?.sampleId || 'f:marimbaC',
      low,
      high,
      root: low,
      gain: 0.9,
      pan: 0,
      tune: 0,
      start: 0,
      end: 1,
      reverse: false,
      loop: false,
      attack: 0.001,
      release: 0.3,
      cutoff: 12000,
    };
    editable.config.zones.push(zone);
    this.audio.updateZone(zone);
    this.selectedZoneId = zone.id;
    this.store.savePatches();
    this.store.save();
    this.renderView();
    this.toast('Zona criada', `${zone.low}–${zone.high}`, 'ok');
  }

  private deleteZone() {
    const patch = this.currentPatch;
    const zone = this.selectedZone();
    if (!patch || !zone || patch.config.engine !== 'sampler') return;
    this.confirm('Remover zona', `A zona ${zone.low}–${zone.high} será removida do sampler.`, 'REMOVER', () => {
      const editable = this.ensureEditablePatch();
      if (!editable || editable.config.engine !== 'sampler') return;
      editable.config.zones = editable.config.zones.filter((item) => item.id !== zone.id);
      this.selectedZoneId = editable.config.zones[0]?.id ?? null;
      this.audio.setPatch(editable);
      this.applyPatchSettings(editable);
      this.store.savePatches();
      this.renderView();
    });
  }

  private async previewSample(id: string) {
    if (!this.started) {
      this.toast('Ligue o áudio', 'Clique em LIGAR RIGFORGE primeiro.', 'warn');
      return;
    }
    if (!id) {
      this.toast('Pad sem sample', 'Use “Trocar” para escolher uma amostra.', 'warn');
      return;
    }
    const duration = this.audio.previewSample(id);
    if (!duration) this.toast('Sample indisponível', 'O arquivo não pôde ser reproduzido.', 'warn');
  }

  private pickFiles() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'audio/*,.wav,.mp3,.ogg,.flac,.m4a,.aif,.aiff';
    input.multiple = true;
    input.onchange = () => {
      const files = Array.from(input.files ?? []);
      if (files.length) this.importFiles(files, this.pendingAssign ?? undefined);
    };
    input.click();
  }

  async importFiles(files: File[], target?: AssignTarget) {
    if (!this.started || !this.audio.bank) {
      this.toast('Ligue o áudio', 'O banco de samples abre junto com o RigForge.', 'warn');
      return;
    }
    const audioFiles = files.filter((file) => file.type.startsWith('audio') || /\.(wav|mp3|ogg|flac|m4a|aiff?)$/i.test(file.name));
    if (!audioFiles.length) {
      this.toast('Nada para importar', 'Escolha arquivos de áudio.', 'warn');
      return;
    }
    const imported: string[] = [];
    for (const file of audioFiles.slice(0, 12)) {
      try {
        const result = await this.audio.bank.importFile(file);
        imported.push(result.id);
      } catch (error: any) {
        this.toast(`Falha em ${file.name}`, 'Formato de áudio não suportado neste navegador.', 'error');
      }
    }
    if (!imported.length) return;
    const destination = target ?? this.pendingAssign ?? undefined;
    if (destination) {
      this.pendingAssign = null;
      this.assignSampleToTarget(imported[0], destination);
    }
    this.libraryTab = 'samples';
    this.renderView();
    this.toast(
      `${imported.length} sample${imported.length > 1 ? 's' : ''} importado${imported.length > 1 ? 's' : ''}`,
      destination ? 'O primeiro já foi atribuído ao destino.' : 'Escolha um pad ou zona para usar.',
      'ok',
    );
  }

  private async startMicRecording() {
    if (!this.started) {
      this.toast('Ligue o áudio', 'Clique em LIGAR RIGFORGE primeiro.', 'warn');
      return;
    }
    try {
      await this.audio.startMicRecording();
      this.micRecording = true;
      this.micStartedAt = Date.now();
      this.renderView();
      this.toast('Gravando microfone', 'Cante, toque ou capture o ambiente. Clique em parar quando terminar.', 'ok');
    } catch (error: any) {
      this.toast('Microfone', error?.message || 'Permissão de microfone negada.', 'error');
    }
  }

  private async stopMicRecording() {
    try {
      const blob = await this.audio.stopMicRecording();
      this.micRecording = false;
      if (!this.audio.bank) return;
      const result = await this.audio.bank.addRecorded(blob, `Microfone ${todayStamp()}`);
      const target = this.pendingAssign;
      if (target) {
        this.pendingAssign = null;
        this.assignSampleToTarget(result.id, target);
      } else if (this.currentPatch?.config.engine === 'drums') {
        this.assignSampleToTarget(result.id, { kind: 'pad', note: this.store.selectedPad });
      } else if (this.currentPatch?.config.engine === 'sampler' && this.selectedZoneId) {
        this.assignSampleToTarget(result.id, { kind: 'zone', zoneId: this.selectedZoneId });
      }
      this.libraryTab = 'samples';
      this.renderView();
      this.toast('Sample gravado', `Duração ${result.buffer.duration.toFixed(1)} s.`, 'ok');
    } catch (error: any) {
      this.micRecording = false;
      this.renderView();
      this.toast('Gravação', error?.message || 'Não foi possível concluir a gravação.', 'error');
    }
  }

  private deleteSample(id: string) {
    const info = this.sampleInfo(id);
    if (!info || info.source !== 'user') return;
    this.confirm('Excluir sample', `“${info.name}” será apagado do banco. Os pads que usam este sample ficarão mudos.`, 'EXCLUIR', async () => {
      await this.audio.bank?.remove(id);
      for (const patch of this.store.userPatches) {
        if (patch.config.engine === 'drums') {
          for (const pad of patch.config.pads) if (pad.sampleId === id) pad.sampleId = '';
        } else if (patch.config.engine === 'sampler') {
          for (const zone of patch.config.zones) if (zone.sampleId === id) zone.sampleId = '';
        }
      }
      this.store.savePatches();
      if (this.currentPatch?.config.engine === 'drums') {
        for (const pad of this.currentPatch.config.pads) if (pad.sampleId === id) pad.sampleId = '';
      } else if (this.currentPatch?.config.engine === 'sampler') {
        for (const zone of this.currentPatch.config.zones) if (zone.sampleId === id) zone.sampleId = '';
      }
      if (this.currentPatch && !this.currentPatch.factory) this.audio.setPatch(this.currentPatch);
      this.renderView();
      this.toast('Sample excluído', info.name, 'warn');
    });
  }

  private renameSample(id: string) {
    const info = this.sampleInfo(id);
    if (!info) return;
    this.prompt('Renomear sample', 'Use um nome curto para achar rápido no palco.', info.name, 'SALVAR', async (name) => {
      await this.audio.bank?.rename(id, name);
      this.renderView();
    });
  }

  /* ------------------------------------------------------------------ modal */

  openPatchModal() {
    this.patchDigits = '';
    this.patchModalSearch = '';
    this.openModal({ kind: 'patch' });
  }

  openSettings() {
    this.openModal({ kind: 'settings' });
  }

  private openHelp() {
    this.openModal({ kind: 'help' });
  }

  private openModal(state: ModalState) {
    this.modal = state;
    this.lastModalFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.renderModal();
    document.body.classList.add('modal-open');
    window.setTimeout(() => {
      const focusTarget = this.modalRoot.querySelector<HTMLElement>('[data-prompt-input], [data-patch-modal-search]');
      focusTarget?.focus();
      if (focusTarget instanceof HTMLInputElement) focusTarget.select();
    }, 30);
  }

  private renderModal() {
    if (!this.modal) {
      this.modalRoot.innerHTML = '';
      document.body.classList.remove('modal-open');
      return;
    }
    if (this.modal.kind === 'patch') this.modalRoot.innerHTML = patchModalHtml(this);
    else if (this.modal.kind === 'settings') this.modalRoot.innerHTML = settingsModalHtml(this);
    else if (this.modal.kind === 'help') this.modalRoot.innerHTML = helpModalHtml(this);
    else if (this.modal.kind === 'prompt') {
      const state = this.modal;
      this.modalRoot.innerHTML = promptModalHtml(state.title, state.message, state.value, state.confirmLabel, state.danger);
    } else if (this.modal.kind === 'confirm') {
      const state = this.modal;
      this.modalRoot.innerHTML = `<div class="modal-backdrop" data-modal-backdrop>
        <div class="modal prompt-modal" role="dialog">
          <div class="modal-head">
            <div><div class="eyebrow">CONFIRMAR</div><h2>${escapeHtml(state.title)}</h2></div>
            <button class="icon-btn" data-action="modal-close" aria-label="Fechar">${icon('close', 18)}</button>
          </div>
          <p class="prompt-message">${escapeHtml(state.message)}</p>
          <div class="prompt-actions">
            <button class="btn ghost" data-action="modal-close">CANCELAR</button>
            <button class="btn ${state.danger === false ? 'primary' : 'danger'}" data-action="confirm-ok">${escapeHtml(state.confirmLabel)}</button>
          </div>
        </div>
      </div>`;
    }
    this.bindModalSearch();
  }

  private bindModalSearch() {
    const input = this.modalRoot.querySelector<HTMLInputElement>('[data-patch-modal-search]');
    if (!input) return;
    input.addEventListener('input', () => {
      const query = input.value.trim().toLowerCase();
      this.patchModalSearch = input.value;
      this.modalRoot.querySelectorAll<HTMLElement>('.patch-modal-row').forEach((row) => {
        row.hidden = Boolean(query) && !(row.textContent ?? '').toLowerCase().includes(query);
      });
    });
  }

  closeModal() {
    if (!this.modal) return;
    this.modal = null;
    this.modalRoot.innerHTML = '';
    document.body.classList.remove('modal-open');
    this.lastModalFocus?.focus();
    this.lastModalFocus = null;
  }

  prompt(title: string, message: string, value: string, confirmLabel: string, onConfirm: (value: string) => void | Promise<void>) {
    this.openModal({ kind: 'prompt', title, message, value, confirmLabel, onConfirm });
  }

  confirm(title: string, message: string, confirmLabel: string, onConfirm: () => void | Promise<void>) {
    this.openModal({ kind: 'confirm', title, message, confirmLabel, danger: true, onConfirm });
  }

  /* ------------------------------------------------------------------ events */

  private onClick = (event: MouseEvent) => {
    const target = event.target as HTMLElement;
    const backdrop = target.closest<HTMLElement>('[data-modal-backdrop]');
    if (backdrop && target === backdrop) {
      this.closeModal();
      return;
    }
    const el = target.closest<HTMLElement>('[data-action]');
    if (!el) return;
    const action = el.dataset.action || '';
    if (!action) return;
    event.preventDefault();
    this.handleAction(action, el, event).catch((error: any) => {
      console.error('Ação falhou', action, error);
      this.toast('Algo deu errado', error?.message || String(error), 'error');
    });
  };

  private async handleAction(action: string, el: HTMLElement, _event: Event) {
    const data = el.dataset;
    if (action === 'power') return this.powerOn();
    if (action === 'modal-close') return this.closeModal();
    if (action === 'confirm-ok') {
      if (this.modal?.kind === 'confirm') {
        const confirm = this.modal;
        this.closeModal();
        await confirm.onConfirm();
      }
      return;
    }
    if (action.startsWith('view:')) return this.setView(action.slice(5) as ViewId);
    if (action === 'patch-modal') return this.openPatchModal();
    if (action === 'help') return this.openHelp();
    if (action === 'settings') return this.openSettings();
    if (action === 'patch-step' || action === 'patch-prev' || action === 'patch-next') {
      const delta = action === 'patch-prev' ? -1 : action === 'patch-next' ? 1 : Number(data.delta || 0);
      return this.stepPatch(delta);
    }
    if (action === 'patch-random') return this.randomPatch();
    if (action === 'patch-save') return this.savePatchAs();
    if (action === 'patch-load') {
      const patch = this.store.patch(data.id || '');
      if (patch) {
        this.loadPatch(patch);
        this.closeModal();
      }
      return;
    }
    if (action === 'patch-delete') {
      const patch = this.store.patch(data.id || '');
      if (!patch || patch.factory) return;
      this.confirm('Excluir patch', `“${patch.name}” será removido do banco. Samples não são apagados.`, 'EXCLUIR', () => {
        this.store.removeUserPatch(patch.id);
        if (this.currentPatch?.id === patch.id) {
          const fallback = this.store.allPatches()[0] ?? FACTORY_PATCHES[0];
          this.loadPatch(fallback, { silent: true });
        }
        this.renderView();
      });
      return;
    }
    if (action === 'octave') return this.changeOctave(Number(data.delta || 0));
    if (action === 'hold') return this.toggleHold();
    if (action === 'panic') return this.panic();
    if (action === 'arp-toggle') {
      this.setArp({ enabled: !this.store.settings.arp.enabled }, true);
      return;
    }
    if (action === 'arp-rate') {
      this.setArp({ rate: Number(data.rate) || 16 }, true);
      return;
    }
    if (action === 'arp-octaves') {
      this.setArp({ octaves: clamp(this.store.settings.arp.octaves + Number(data.delta || 0), 1, 4) }, true);
      return;
    }
    if (action === 'arp-latch') {
      this.setArp({ latch: !this.store.settings.arp.latch }, true);
      return;
    }
    if (action === 'link-play') return this.linkPlay();
    if (action === 'link-bpm') return this.setLinkBpm(Number(data.delta || 0));
    if (action === 'link-tap') return this.tapTempo();
    if (action === 'link-record') return this.linkRecord(Number(data.index || 0));
    if (action === 'link-track-mute') return this.toggleTrackMute(Number(data.index || 0));
    if (action === 'link-metronome') return this.toggleMetronome();
    if (action === 'live-open') return this.openLoopForge();
    if (action === 'stage-mode') return this.stageMode();
    if (action === 'midi-detect') return this.initMidi(true);
    if (action === 'gamepad-refresh') {
      this.setupGamepad();
      this.toast('Controle', 'Procurando gamepad…', 'info');
      return;
    }
    if (action === 'gamepad-learn') {
      const key = data.key || '';
      if (this.gamepadLearning === key) {
        this.gamepad.cancelLearn();
        this.gamepadLearning = null;
        this.renderView();
        return;
      }
      this.gamepadLearning = key;
      this.gamepad.learn(key, (binding) => {
        this.gamepad.mapping[key] = binding;
        saveJSON(GAMEPAD_KEY, this.gamepad.mapping);
        this.gamepadLearning = null;
        this.renderView();
        this.toast('Mapeado', `${key} → ${binding}`, 'ok');
      });
      this.renderView();
      return;
    }
    if (action === 'kit-step') {
      const kits = this.store.allPatches().filter((patch) => patch.category === 'drums');
      if (!kits.length) return;
      const index = kits.findIndex((kit) => kit.id === this.currentPatch?.id);
      const next = kits[(index + Number(data.delta || 0) + kits.length) % kits.length];
      return this.loadPatch(next);
    }
    if (action === 'pad-select') {
      this.store.selectedPad = Number(data.note);
      this.renderView();
      return;
    }
    if (action === 'pad-play') {
      const pad = this.selectedPad();
      if (pad) this.performance?.noteOn(pad.note, this.store.settings.velocity, 'ui');
      return;
    }
    if (action === 'pad-preview') {
      const pad = this.selectedPad();
      if (pad) await this.previewSample(pad.sampleId);
      return;
    }
    if (action === 'pad-assign') {
      const pad = this.selectedPad();
      if (!pad) return;
      this.libraryTab = 'samples';
      this.pendingAssign = { kind: 'pad', note: pad.note };
      this.setView('library');
      return;
    }
    if (action === 'pad-toggle') {
      this.togglePadField(data.field === 'reverse' ? 'reverse' : 'loop');
      return;
    }
    if (action === 'zone-select') {
      this.selectedZoneId = data.zone || null;
      this.renderView();
      return;
    }
    if (action === 'zone-preview') {
      const zone = this.selectedZone();
      if (zone) await this.previewSample(zone.sampleId);
      return;
    }
    if (action === 'zone-assign') {
      const zone = this.selectedZone();
      if (!zone) return;
      this.libraryTab = 'samples';
      this.pendingAssign = { kind: 'zone', zoneId: zone.id };
      this.setView('library');
      return;
    }
    if (action === 'zone-toggle') {
      this.toggleZoneField(data.field === 'reverse' ? 'reverse' : 'loop');
      return;
    }
    if (action === 'zone-add') return this.addZone();
    if (action === 'zone-delete') return this.deleteZone();
    if (action === 'library-tab') {
      this.libraryTab = data.tab === 'samples' ? 'samples' : 'patches';
      this.renderView();
      return;
    }
    if (action === 'library-category') {
      this.libraryCategory = (data.category as PatchCategory | 'all') || 'all';
      this.renderView();
      return;
    }
    if (action === 'sample-import') {
      this.pickFiles();
      return;
    }
    if (action === 'sample-record') return this.startMicRecording();
    if (action === 'sample-record-stop') return this.stopMicRecording();
    if (action === 'sample-play') return this.previewSample(data.id || '');
    if (action === 'sample-assign') return this.assignSampleFromLibrary(data.id || '');
    if (action === 'sample-delete') return this.deleteSample(data.id || '');
    if (action === 'sample-rename') return this.renameSample(data.id || '');
    if (action === 'assign-cancel') {
      this.pendingAssign = null;
      this.renderView();
      return;
    }
    if (action === 'scene-activate') return this.activateScene(data.id || '');
    if (action === 'scene-prev') return this.stepScene(-1);
    if (action === 'scene-next') return this.stepScene(1);
    if (action === 'scene-save') return this.saveActiveScene();
    if (action === 'scene-new') {
      this.prompt('Nova cena', 'A cena captura o patch, a oitava, a escala e o arpejador atuais.', `Cena ${this.store.scenes.length + 1}`, 'CRIAR', (name) => {
        this.createScene(name);
      });
      return;
    }
    if (action === 'scene-rename') return this.renameScene(data.id || '');
    if (action === 'scene-delete') return this.deleteScene(data.id || '');
    if (action === 'link-stream') {
      this.toggleSetting('linkStream');
      this.renderView();
      return;
    }
    if (action === 'toggle-gamepad') {
      this.toggleSetting('gamepadEnabled');
      this.renderView();
      return;
    }
    if (action === 'setting-toggle') {
      const key = data.key as keyof AppSettings;
      this.toggleSetting(key);
      return;
    }
    if (action === 'keypad') {
      const digit = (data.digit || '').slice(-1);
      if (!digit) return;
      this.patchDigits = (this.patchDigits.length >= 3 ? '' : this.patchDigits) + digit;
      this.renderModal();
      return;
    }
    if (action === 'keypad-clear') {
      this.patchDigits = '';
      this.renderModal();
      return;
    }
    if (action === 'keypad-enter') {
      if (this.patchDigits.length !== 3) return;
      const patch = this.store.patch(this.patchDigits);
      if (!patch) {
        this.toast('Código inexistente', `Não há patch ${this.patchDigits}.`, 'warn');
        return;
      }
      this.loadPatch(patch);
      this.closeModal();
      return;
    }
    if (action === 'export-config') {
      const blob = new Blob(
        [
          JSON.stringify(
            {
              app: 'RigForge',
              version: this.version,
              exportedAt: new Date().toISOString(),
              settings: this.store.settings,
              scenes: this.store.scenes,
              patches: this.store.userPatches,
            },
            null,
            2,
          ),
        ],
        { type: 'application/json' },
      );
      downloadBlob(blob, `rigforge_ajustes_${todayStamp()}.json`);
      this.toast('Ajustes exportados', 'Um arquivo JSON foi baixado.', 'ok');
      return;
    }
    if (action === 'reset-all') {
      this.confirm('Restaurar padrões', 'Ajustes, cenas e patches salvos serão apagados. Samples importados continuam no banco.', 'RESTAURAR', () => {
        this.store.reset();
        location.reload();
      });
      return;
    }
    if (action === 'window-min') {
      window.rigforge?.minimize();
      return;
    }
    if (action === 'window-max') {
      window.rigforge?.maximize();
      return;
    }
    if (action === 'window-close') {
      window.rigforge?.close();
      return;
    }
  }

  private onInput = (event: Event) => {
    const el = event.target;
    if (!(el instanceof HTMLInputElement)) return;
    if (el.type !== 'range') return;
    this.applyField(el, Number(el.value), true);
  };

  private onChange = (event: Event) => {
    const el = event.target;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement)) return;
    if (el instanceof HTMLInputElement && el.type === 'range') return;
    const value = el instanceof HTMLInputElement && el.type === 'number' ? Number(el.value) : el.value;
    this.applyField(el, value, false);
  };

  private applyField(el: HTMLInputElement | HTMLSelectElement, value: string | number, live: boolean) {
    if (el instanceof HTMLInputElement) {
      const min = Number(el.min) || 0;
      const max = Number(el.max) || 100;
      el.style.setProperty('--fill', `${clamp(((Number(value) - min) / (max - min || 1)) * 100, 0, 100)}%`);
    }
    const label = el.closest('label');
    const output = label?.querySelector('output');
    if (output && typeof value === 'number') {
      output.textContent = formatValue(el.dataset.format, value);
    }
    if (el.dataset.setting) {
      this.updateSetting(el.dataset.setting as keyof AppSettings, value);
      if (el.dataset.setting === 'showKeyLabels') this.renderView();
      return;
    }
    if (el.dataset.macro != null) {
      this.setMacro(Number(el.dataset.macro), Number(value));
      return;
    }
    if (el.dataset.arp) {
      const key = el.dataset.arp as keyof AppSettings['arp'];
      if (key === 'pattern') this.setArp({ pattern: String(value) as AppSettings['arp']['pattern'] });
      else if (key === 'gate') this.setArp({ gate: Number(value) });
      else if (key === 'rate') this.setArp({ rate: Number(value) });
      else if (key === 'octaves') this.setArp({ octaves: Number(value) });
      else if (key === 'latch') this.setArp({ latch: Boolean(value) });
      else if (key === 'enabled') this.setArp({ enabled: Boolean(value) });
      return;
    }
    if (el.dataset.padField) {
      this.updatePadField(this.store.selectedPad, el.dataset.padField, value);
      return;
    }
    if (el.dataset.zoneField) {
      const zoneEl = el.closest<HTMLElement>('[data-zone-editor]');
      const zoneId = zoneEl?.dataset.zoneEditor ?? this.selectedZoneId;
      if (zoneId) this.updateZoneField(zoneId, el.dataset.zoneField, value);
      return;
    }
    if (el.matches('[data-library-search]')) {
      this.libraryQuery = String(value);
      this.filterRows('.patch-row', String(value));
      return;
    }
    if (el.matches('[data-sample-search]')) {
      this.sampleQuery = String(value);
      this.filterRows('.sample-row', String(value));
      return;
    }
    if (el.matches('[data-patch-modal-search]')) {
      this.patchModalSearch = String(value);
      this.filterRows('.patch-modal-row', String(value));
      return;
    }
    if (el.matches('[data-prompt-input]')) {
      if (this.modal?.kind === 'prompt') this.modal.value = String(value);
      return;
    }
    if (live) return;
  }

  private filterRows(selector: string, query: string) {
    const q = query.trim().toLowerCase();
    this.root.querySelectorAll<HTMLElement>(selector).forEach((row) => {
      row.hidden = Boolean(q) && !(row.textContent ?? '').toLowerCase().includes(q);
    });
  }

  private onSubmit = (event: Event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !form.matches('[data-prompt-form]')) return;
    event.preventDefault();
    if (this.modal?.kind !== 'prompt') return;
    const input = form.querySelector<HTMLInputElement>('[data-prompt-input]');
    const value = (input?.value ?? this.modal.value).trim();
    if (!value) {
      input?.focus();
      return;
    }
    const state = this.modal;
    this.closeModal();
    Promise.resolve(state.onConfirm(value)).catch((error: any) => {
      this.toast('Não foi possível salvar', error?.message || String(error), 'error');
    });
  };

  private onGlobalKey = (event: KeyboardEvent) => {
    if (event.code === 'F8') {
      event.preventDefault();
      this.openPatchModal();
      return;
    }
    if (event.code === 'Escape' && this.modal) {
      event.preventDefault();
      this.closeModal();
      return;
    }
    if (isEditableTarget(event.target) && event.code === 'Space') return;
  };

  /* -------------------------------------------------------------------- loop */

  private loop = () => {
    this.frame = requestAnimationFrame(this.loop);
    if (!this.started) return;
    this.viewInstance?.tick?.(this.views, this);
    const now = performance.now();
    if (now - this.lastStatusAt > 110) {
      this.lastStatusAt = now;
      this.updateStatus();
    }
  };
}
