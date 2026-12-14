import type { Instrument } from './instrument';
import { makeImpulse } from './instrument';
import { FMInstrument, SubtractiveInstrument } from './synth';
import { DrumInstrument, SamplerInstrument } from './sample';
import type { Patch } from '../types';
import { clamp } from '../util';
import type { SampleBank } from './samples';

export interface StreamFrame {
  buffer: ArrayBuffer;
  frames: number;
  sampleRate: number;
}

class InstrumentHost {
  private ctx: AudioContext;
  private bank: SampleBank;
  private input: GainNode;
  private reverbSend: GainNode;
  private delaySend: GainNode;
  private instrument: Instrument | null = null;
  private patch: Patch | null = null;

  constructor(ctx: AudioContext, bank: SampleBank, destination: AudioNode, reverbDestination: AudioNode, delayDestination: AudioNode) {
    this.ctx = ctx;
    this.bank = bank;
    this.input = ctx.createGain();
    this.input.gain.value = 1;
    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0;
    this.delaySend = ctx.createGain();
    this.delaySend.gain.value = 0;
    this.input.connect(destination);
    this.input.connect(this.reverbSend).connect(reverbDestination);
    this.input.connect(this.delaySend).connect(delayDestination);
  }

  get currentPatch() {
    return this.patch;
  }

  get currentInstrument() {
    return this.instrument;
  }

  setPatch(patch: Patch) {
    const old = this.instrument;
    if (old) {
      old.output.gain.setTargetAtTime(0, this.ctx.currentTime, 0.015);
      window.setTimeout(() => {
        try {
          old.dispose();
        } catch {
          /* noop */
        }
      }, 140);
    }
    this.patch = patch;
    let next: Instrument;
    if (patch.config.engine === 'subtractive') next = new SubtractiveInstrument(this.ctx, patch.config);
    else if (patch.config.engine === 'fm') next = new FMInstrument(this.ctx, patch.config);
    else if (patch.config.engine === 'drums') next = new DrumInstrument(this.ctx, patch.config, this.bank);
    else next = new SamplerInstrument(this.ctx, patch.config, this.bank);
    this.instrument = next;
    next.output.connect(this.input);
    next.output.gain.value = 0;
    next.setVolume(patch.config.volume);
    this.setReverbSend(patch.reverb);
    this.setDelaySend(patch.delay);
  }

  setReverbSend(value: number) {
    this.reverbSend.gain.setTargetAtTime(clamp(value, 0, 1.2) * 0.9, this.ctx.currentTime, 0.05);
  }

  setDelaySend(value: number) {
    this.delaySend.gain.setTargetAtTime(clamp(value, 0, 1.2) * 0.8, this.ctx.currentTime, 0.05);
  }

  setSends(reverbScale: number, delayScale: number) {
    if (!this.patch) return;
    this.setReverbSend(this.patch.reverb * clamp(reverbScale, 0, 2));
    this.setDelaySend(this.patch.delay * clamp(delayScale, 0, 2));
  }

  updatePad(pad: import('../types').PadConfig) {
    this.instrument?.updatePad?.(pad);
  }

  updateZone(zone: import('../types').SampleZone) {
    this.instrument?.updateZone?.(zone);
  }

  noteOn(midi: number, velocity: number, when?: number) {
    this.instrument?.noteOn(midi, velocity, when);
  }

  noteOff(midi: number, when?: number) {
    this.instrument?.noteOff(midi, when);
  }

  allNotesOff(when?: number) {
    this.instrument?.allNotesOff(when);
  }

  setPitchBend(semitones: number) {
    this.instrument?.setPitchBend(semitones);
  }

  setModWheel(value: number) {
    this.instrument?.setModWheel(value);
  }

  setVolume(value: number) {
    this.instrument?.setVolume(value);
  }

  setMacro(index: number, value: number) {
    if (!this.patch) return;
    const macro = this.patch.macros[index];
    if (!macro) return;
    if (macro.label === 'ESPAÇO' || macro.label === 'REVERB') {
      this.setReverbSend(value);
      return;
    }
    if (macro.label === 'DELAY') {
      this.setDelaySend(value);
      return;
    }
    this.instrument?.setMacro(index, value);
  }

  activeVoices() {
    return this.instrument?.activeVoices() ?? 0;
  }

  dispose() {
    this.instrument?.dispose();
    this.instrument = null;
    this.input.disconnect();
    this.reverbSend.disconnect();
    this.delaySend.disconnect();
  }
}

export class AudioEngine {
  ctx: AudioContext | null = null;
  bank: SampleBank | null = null;
  host: InstrumentHost | null = null;
  masterIn: GainNode | null = null;  private compressor: DynamicsCompressorNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private masterVolume: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private streamTap: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private reverbReturn: GainNode | null = null;
  private delay: DelayNode | null = null;
  private delayFeedback: GainNode | null = null;
  private delayReturn: GainNode | null = null;
  private streamNode: AudioWorkletNode | null = null;
  private streamSink: GainNode | null = null;
  private streamEnabled = false;
  private meterData: Float32Array<ArrayBuffer> | null = null;
  private frequencyData: Uint8Array<ArrayBuffer> | null = null;
  private micStream: MediaStream | null = null;
  private micRecorder: MediaRecorder | null = null;
  private micChunks: BlobPart[] = [];
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private previewSource: AudioBufferSourceNode | null = null;
  onStreamFrame: ((frame: StreamFrame) => void) | null = null;

  constructor(private sampleBankFactory: (ctx: AudioContext) => SampleBank) {}

  async init() {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.setup();
    return this.initPromise;
  }

  private async setup() {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;
    const bank = this.sampleBankFactory(ctx);
    await bank.init();
    this.bank = bank;

    try {
      await ctx.audioWorklet.addModule(new URL('worklets/rig-stream.js', document.baseURI).href);
    } catch (error) {
      console.error('Falha ao carregar AudioWorklet', error);
    }

    this.masterIn = ctx.createGain();
    this.masterIn.gain.value = 1;
    this.compressor = ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -15;
    this.compressor.knee.value = 22;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.18;
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -1.5;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.001;
    this.limiter.release.value = 0.08;
    this.streamTap = ctx.createGain();
    this.streamTap.gain.value = 1;
    this.masterVolume = ctx.createGain();
    this.masterVolume.gain.value = 0.85;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.72;
    this.meterData = new Float32Array(this.analyser.fftSize);
    this.frequencyData = new Uint8Array(this.analyser.frequencyBinCount);

    this.masterIn.connect(this.compressor).connect(this.limiter).connect(this.streamTap);
    this.streamTap.connect(this.masterVolume).connect(this.analyser).connect(ctx.destination);

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = makeImpulse(ctx);
    this.reverbReturn = ctx.createGain();
    this.reverbReturn.gain.value = 0.88;
    const reverbIn = ctx.createGain();
    reverbIn.connect(this.reverb).connect(this.reverbReturn).connect(this.masterIn);

    this.delay = ctx.createDelay(2);
    this.delay.delayTime.value = 0.34;
    this.delayFeedback = ctx.createGain();
    this.delayFeedback.gain.value = 0.34;
    this.delayReturn = ctx.createGain();
    this.delayReturn.gain.value = 0.62;
    const delayFilter = ctx.createBiquadFilter();
    delayFilter.type = 'lowpass';
    delayFilter.frequency.value = 4200;
    const delayIn = ctx.createGain();
    delayIn.connect(this.delay).connect(delayFilter).connect(this.delayReturn).connect(this.masterIn);
    delayFilter.connect(this.delayFeedback).connect(this.delay);
    this.delayFeedback.gain.value = 0.28;

    this.host = new InstrumentHost(ctx, bank, this.masterIn, reverbIn, delayIn);
    this.initialized = true;
    if (ctx.state === 'suspended') await ctx.resume();
  }

  get ready() {
    return this.initialized;
  }

  get sampleRate() {
    return this.ctx?.sampleRate ?? 48000;
  }

  get activeVoices() {
    return this.host?.activeVoices() ?? 0;
  }

  setPatch(patch: Patch) {
    this.host?.setPatch(patch);
  }

  noteOn(midi: number, velocity: number, when?: number) {
    this.host?.noteOn(midi, velocity, when);
  }

  noteOff(midi: number, when?: number) {
    this.host?.noteOff(midi, when);
  }

  allNotesOff() {
    this.host?.allNotesOff();
  }

  setPitchBend(semitones: number) {
    this.host?.setPitchBend(semitones);
  }

  setModWheel(value: number) {
    this.host?.setModWheel(value);
  }

  setMacro(index: number, value: number) {
    this.host?.setMacro(index, value);
  }

  updatePad(pad: import('../types').PadConfig) {
    this.host?.updatePad(pad);
  }

  updateZone(zone: import('../types').SampleZone) {
    this.host?.updateZone(zone);
  }

  setSends(reverbScale: number, delayScale: number) {
    this.host?.setSends(reverbScale, delayScale);
  }

  previewSample(sampleId: string) {
    if (!this.ctx || !this.bank || !this.masterIn) return 0;
    const buffer = this.bank.get(sampleId);
    if (!buffer) return 0;
    this.stopPreview();
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.8;
    source.connect(gain).connect(this.masterIn);
    source.onended = () => {
      try {
        source.disconnect();
        gain.disconnect();
      } catch {
        /* noop */
      }
      if (this.previewSource === source) this.previewSource = null;
    };
    this.previewSource = source;
    source.start();
    return buffer.duration;
  }

  stopPreview() {
    if (!this.previewSource) return;
    try {
      this.previewSource.stop();
    } catch {
      /* noop */
    }
    this.previewSource = null;
  }

  setVolume(value: number) {
    this.setMasterVolume(value);
  }

  setInstrumentVolume(value: number) {
    this.host?.setVolume(value);
  }

  setMasterVolume(value: number) {
    if (!this.masterVolume) return;
    this.masterVolume.gain.setTargetAtTime(clamp(value, 0, 1.2), this.ctx!.currentTime, 0.03);
  }

  setTempo(bpm: number) {
    if (!this.delay) return;
    const time = clamp((60 / Math.max(40, bpm)) * 0.75, 0.05, 1.5);
    this.delay.delayTime.setTargetAtTime(time, this.ctx!.currentTime, 0.08);
  }

  async resume() {
    if (this.ctx?.state === 'suspended') await this.ctx.resume();
  }

  getMeter() {
    if (!this.analyser || !this.meterData) return { rms: 0, peak: 0 };
    this.analyser.getFloatTimeDomainData(this.meterData);
    let sum = 0;
    let peak = 0;
    for (let i = 0; i < this.meterData.length; i++) {
      const value = this.meterData[i];
      sum += value * value;
      peak = Math.max(peak, Math.abs(value));
    }
    return { rms: Math.sqrt(sum / this.meterData.length), peak };
  }

  getSpectrum() {
    if (!this.analyser || !this.frequencyData) return new Uint8Array(0);
    this.analyser.getByteFrequencyData(this.frequencyData);
    return this.frequencyData;
  }

  async enableStream() {
    if (!this.ctx || !this.streamTap || this.streamEnabled) return;
    if (!this.ctx.audioWorklet) return;
    if (!this.streamNode) {
      try {
        this.streamNode = new AudioWorkletNode(this.ctx, 'rig-stream', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [1],
        });
        this.streamNode.port.onmessage = (event) => {
          const data = event.data;
          if (data?.type === 'pcm' && this.streamEnabled) {
            this.onStreamFrame?.({
              buffer: data.buffer,
              frames: data.frames,
              sampleRate: data.sampleRate,
            });
          }
        };
        this.streamSink = this.ctx.createGain();
        this.streamSink.gain.value = 0;
        this.streamNode.connect(this.streamSink).connect(this.ctx.destination);
      } catch (error) {
        console.warn('Stream worklet indisponível', error);
        return;
      }
    }
    this.streamTap.connect(this.streamNode);
    this.streamEnabled = true;
  }

  disableStream() {
    if (!this.streamEnabled) return;
    try {
      this.streamTap?.disconnect(this.streamNode!);
    } catch {
      /* noop */
    }
    this.streamEnabled = false;
  }

  get streaming() {
    return this.streamEnabled;
  }

  async startMicRecording() {
    if (this.micRecorder) throw new Error('Já existe uma gravação em andamento.');
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    this.micStream = stream;
    this.micChunks = [];
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : '';
    this.micRecorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    this.micRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) this.micChunks.push(event.data);
    };
    this.micRecorder.start(100);
  }

  async stopMicRecording(): Promise<Blob> {
    const recorder = this.micRecorder;
    if (!recorder) throw new Error('Nenhuma gravação em andamento.');
    return new Promise((resolve, reject) => {
      recorder.onstop = () => {
        const blob = new Blob(this.micChunks, { type: recorder.mimeType || 'audio/webm' });
        this.micChunks = [];
        this.micRecorder = null;
        this.micStream?.getTracks().forEach((track) => track.stop());
        this.micStream = null;
        resolve(blob);
      };
      recorder.onerror = () => reject(new Error('Falha ao gravar o microfone.'));
      recorder.stop();
    });
  }

  cancelMicRecording() {
    try {
      this.micRecorder?.stop();
    } catch {
      /* noop */
    }
    this.micRecorder = null;
    this.micChunks = [];
    this.micStream?.getTracks().forEach((track) => track.stop());
    this.micStream = null;
  }

  get recordingMic() {
    return Boolean(this.micRecorder);
  }

  dispose() {
    this.disableStream();
    this.cancelMicRecording();
    this.stopPreview();
    this.host?.dispose();
    try {
      this.ctx?.close();
    } catch {
      /* noop */
    }
  }
}
