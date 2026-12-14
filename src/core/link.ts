import type { AudioEngine, StreamFrame } from './audio';
import type { LinkState, LinkStatus, LinkTrack } from '../types';

export interface RigBridgeApi {
  openLoopForge: () => Promise<{ ok: boolean; error?: string }>;
  stageMode: () => Promise<{ ok: boolean; error?: string }>;
  setAlwaysOnTop: (value: boolean) => Promise<boolean>;
  toggleFullscreen: () => Promise<boolean>;
  getInfo: () => Promise<{ version: string; platform: string; loopforgeInstalled: boolean }>;
  minimize: () => void;
  maximize: () => void;
  close: () => void;
}

declare global {
  interface Window {
    rigforge?: RigBridgeApi;
  }
}

function mapState(raw: any): LinkState | null {
  if (!raw) return null;
  const tracks: LinkTrack[] = Array.isArray(raw.tracks)
    ? raw.tracks.map((track: any) => ({
        index: Number(track.index) || 0,
        name: String(track.name || `Faixa ${Number(track.index) + 1}`),
        layers: Number(track.layers) || 0,
        hasAudio: Boolean(track.hasAudio),
        muted: Boolean(track.muted),
        soloed: Boolean(track.soloed),
        recording: Boolean(track.recording),
        armed: Boolean(track.armed),
        volume: Number(track.volume) || 0,
        peak: Number(track.peak) || 0,
        instrument: track.instrument,
      }))
    : [];
  return {
    bpm: Number(raw.bpm) || 120,
    playing: Boolean(raw.playing),
    loopBars: Number(raw.loopBars) || 4,
    beatsPerBar: Number(raw.beatsPerBar) || 4,
    metronome: Boolean(raw.metronome),
    quantize: String(raw.quantize || 'bar'),
    position: {
      bar: Number(raw.position?.bar) || 0,
      beat: Number(raw.position?.beat) || 0,
      phase: Number(raw.position?.phase) || 0,
      countIn: raw.position?.countIn ?? null,
    },
    loopDuration: Number(raw.loopDuration) || 0,
    tracks,
    selectedTrack: Number(raw.selectedTrack) || 0,
    master: {
      volume: Number(raw.master?.volume) || 0,
      peak: Number(raw.master?.peak) || 0,
      reduction: Number(raw.master?.reduction) || 0,
    },
  };
}

/**
 * The companion link. A single WebSocket carries MIDI-less PCM audio to
 * LoopForge, receives the live session state, and relays commands.
 */
export class LinkClient {
  status: LinkStatus = {
    reachable: false,
    appConnected: false,
    version: null,
    state: null,
    streaming: false,
    bytesPerSecond: 0,
    lastError: null,
  };
  onStatus: ((status: LinkStatus) => void) | null = null;
  private engine: AudioEngine | null = null;
  private ws: WebSocket | null = null;
  private enabled = false;
  private streamEnabled = true;
  private retryTimer: number | null = null;
  private bytes = 0;
  private bytesTimer: number | null = null;
  private pending = new Map<string, { resolve: (value: any) => void; reject: (error: Error) => void; timer: number }>();
  private nextId = 1;
  private disposed = false;

  attach(engine: AudioEngine) {
    this.engine = engine;
    engine.onStreamFrame = (frame) => this.sendFrame(frame);
  }

  start() {
    if (this.enabled) return;
    this.enabled = true;
    this.connect();
    if (!this.bytesTimer) {
      this.bytesTimer = window.setInterval(() => {
        this.status.bytesPerSecond = this.bytes;
        this.bytes = 0;
        this.emit();
      }, 1000);
    }
  }

  stop() {
    this.enabled = false;
    this.closeSocket();
    this.status.reachable = false;
    this.status.appConnected = false;
    this.syncStreaming();
    this.emit();
  }

  setStreamEnabled(value: boolean) {
    this.streamEnabled = value;
    this.syncStreaming();
    this.emit();
  }

  get streamingEnabled() {
    return this.streamEnabled;
  }

  private connect() {
    if (!this.enabled || this.disposed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket('ws://127.0.0.1:4700/ws/rig');
    } catch (error: any) {
      this.fail(`Não foi possível abrir o link: ${error?.message || error}`);
      this.scheduleRetry();
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => {
      this.status.reachable = true;
      this.status.lastError = null;
      ws.send(
        JSON.stringify({
          type: 'register',
          role: 'instrument',
          name: 'RigForge',
          version: '1.0.0',
          sampleRate: this.engine?.sampleRate ?? 48000,
          channels: 2,
        }),
      );
      this.emit();
    };
    ws.onmessage = (event) => {
      if (typeof event.data === 'string') {
        try {
          this.handle(JSON.parse(event.data));
        } catch {
          /* ignore malformed bridge messages */
        }
      }
    };
    ws.onclose = () => {
      if (this.ws === ws) this.ws = null;
      this.status.reachable = false;
      this.status.appConnected = false;
      this.status.streaming = false;
      this.syncStreaming();
      this.emit();
      this.scheduleRetry();
    };
    ws.onerror = () => {
      /* onclose schedules the retry */
    };
  }

  private handle(message: any) {
    if (!message || typeof message.type !== 'string') return;
    if (message.type === 'rig-ready') {
      this.status.reachable = true;
      this.status.appConnected = Boolean(message.appConnected);
      this.status.version = message.version ?? null;
      if (message.state) this.status.state = mapState(message.state);
      this.status.lastError = null;
      this.syncStreaming();
      this.emit();
    } else if (message.type === 'rig-app') {
      this.status.appConnected = Boolean(message.connected);
      if (message.state) this.status.state = mapState(message.state);
      this.syncStreaming();
      this.emit();
    } else if (message.type === 'rig-state') {
      this.status.state = mapState(message.state);
      this.status.appConnected = true;
      if (this.status.state) {
        this.engine?.setTempo(this.status.state.bpm);
      }
      this.syncStreaming();
      this.emit();
    } else if (message.type === 'rig-result') {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      this.pending.delete(message.id);
      window.clearTimeout(pending.timer);
      if (message.ok) pending.resolve(message.data);
      else pending.reject(new Error(message.error || 'O comando falhou no LoopForge.'));
    } else if (message.type === 'pong') {
      /* keep-alive */
    }
  }

  private syncStreaming() {
    const shouldStream = this.enabled && this.streamEnabled && this.status.reachable && this.status.appConnected && Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
    if (shouldStream && !this.status.streaming) {
      this.engine?.enableStream();
      this.status.streaming = true;
    } else if (!shouldStream && this.status.streaming) {
      this.engine?.disableStream();
      this.status.streaming = false;
    }
  }

  private sendFrame(frame: StreamFrame) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.status.appConnected || !this.streamEnabled) return;
    if (this.ws.bufferedAmount > 900_000) return;
    try {
      this.ws.send(frame.buffer);
      this.bytes += frame.buffer.byteLength;
      if (!this.status.streaming) {
        this.status.streaming = true;
        this.emit();
      }
    } catch {
      /* dropped frame; the next one will catch up */
    }
  }

  private fail(message: string) {
    this.status.lastError = message;
    this.emit();
  }

  private scheduleRetry() {
    if (!this.enabled || this.disposed || this.retryTimer) return;
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      this.connect();
    }, 1700);
  }

  private closeSocket() {
    if (!this.ws) return;
    const ws = this.ws;
    this.ws = null;
    try {
      ws.close();
    } catch {
      /* noop */
    }
  }

  async command<T = unknown>(name: string, payload: Record<string, unknown> = {}): Promise<T> {
    if (!this.status.appConnected) {
      throw new Error('O LoopForge não está conectado. Abra o LoopForge e tente novamente.');
    }
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) throw new Error('O link com o LoopForge está fechando. Tente novamente.');
    const id = `rg${this.nextId++}`;
    return new Promise<T>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`O LoopForge não respondeu ao comando "${name}".`));
      }, 9000);
      this.pending.set(id, { resolve, reject, timer });
      try {
        ws.send(JSON.stringify({ type: 'command', id, name, payload }));
      } catch (error: any) {
        window.clearTimeout(timer);
        this.pending.delete(id);
        reject(new Error(error?.message || 'Falha ao enviar o comando.'));
      }
    });
  }

  async toggleTransport() {
    return this.command('transport.toggle');
  }

  async setBpm(bpm: number) {
    return this.command('transport.setBpm', { bpm });
  }

  async recordTrack(index: number) {
    return this.command('track.record', { index });
  }

  async cancelRecord(index: number) {
    return this.command('track.record', { index, action: 'cancel' });
  }

  async tapTempo() {
    return this.command('transport.tapTempo');
  }

  async openLoopForge() {
    if (window.rigforge) {
      const result = await window.rigforge.openLoopForge();
      if (!result.ok) throw new Error(result.error || 'Não foi possível abrir o LoopForge.');
      return;
    }
    window.open('http://127.0.0.1:4700/', 'loopforge', 'width=1400,height=900');
  }

  async stageMode() {
    if (window.rigforge) {
      const result = await window.rigforge.stageMode();
      if (!result.ok) throw new Error(result.error || 'Não foi possível montar o palco.');
      return;
    }
    await this.openLoopForge();
  }

  private emit() {
    this.onStatus?.(this.status);
  }

  dispose() {
    this.disposed = true;
    this.stop();
    if (this.retryTimer) window.clearTimeout(this.retryTimer);
    if (this.bytesTimer) window.clearInterval(this.bytesTimer);
    for (const pending of this.pending.values()) {
      window.clearTimeout(pending.timer);
      pending.reject(new Error('Link encerrado.'));
    }
    this.pending.clear();
  }
}
