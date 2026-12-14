export interface MidiDeviceInfo {
  id: string;
  name: string;
  manufacturer: string;
}

export interface MidiHandlers {
  onNoteOn?: (midi: number, velocity: number) => void;
  onNoteOff?: (midi: number) => void;
  onPitchBend?: (semitones: number) => void;
  onModWheel?: (value: number) => void;
  onSustain?: (down: boolean) => void;
  onProgram?: (program: number) => void;
  onControl?: (cc: number, value: number) => void;
  onDevices?: (devices: MidiDeviceInfo[]) => void;
}

export class MidiInput {
  access: MIDIAccess | null = null;
  devices: MidiDeviceInfo[] = [];
  channel = 0; // 0 = omnia
  private handlers: MidiHandlers = {};
  private learn: ((cc: number, value: number) => void) | null = null;
  private bound = new Set<string>();

  setHandlers(handlers: MidiHandlers) {
    this.handlers = { ...this.handlers, ...handlers };
  }

  setChannel(channel: number) {
    this.channel = channel;
  }

  async init(): Promise<MidiDeviceInfo[]> {
    if (!navigator.requestMIDIAccess) throw new Error('Web MIDI não está disponível neste ambiente.');
    if (!this.access) {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      this.access.onstatechange = () => this.refresh();
    }
    this.refresh();
    return this.devices;
  }

  refresh() {
    if (!this.access) return;
    this.devices = [];
    for (const input of this.access.inputs.values()) {
      this.devices.push({ id: input.id, name: input.name || 'Controlador MIDI', manufacturer: input.manufacturer || '' });
      if (!this.bound.has(input.id)) {
        input.onmidimessage = (event) => this.handleMessage(event);
        this.bound.add(input.id);
      }
    }
    this.handlers.onDevices?.(this.devices);
  }

  get connected() {
    return this.devices.length > 0;
  }

  private channelMatches(status: number) {
    if (this.channel === 0) return true;
    return (status & 0x0f) === this.channel - 1;
  }

  private handleMessage(event: MIDIMessageEvent) {
    const data = event.data;
    if (!data || data.length < 2) return;
    const status = data[0];
    const type = status & 0xf0;
    if (!this.channelMatches(status)) return;
    if (type === 0x90) {
      const midi = data[1];
      const velocity = data[2] / 127;
      if (velocity > 0) this.handlers.onNoteOn?.(midi, velocity);
      else this.handlers.onNoteOff?.(midi);
    } else if (type === 0x80) {
      this.handlers.onNoteOff?.(data[1]);
    } else if (type === 0xe0) {
      const value = ((data[2] << 7) | data[1]) - 8192;
      this.handlers.onPitchBend?.((value / 8192) * 2);
    } else if (type === 0xb0) {
      const cc = data[1];
      const value = data[2];
      if (this.learn) {
        const callback = this.learn;
        this.learn = null;
        callback(cc, value);
        return;
      }
      if (cc === 1) this.handlers.onModWheel?.(value / 127);
      else if (cc === 64) this.handlers.onSustain?.(value >= 64);
      else this.handlers.onControl?.(cc, value);
    } else if (type === 0xc0) {
      this.handlers.onProgram?.(data[1]);
    }
  }

  learnNext(callback: (cc: number, value: number) => void) {
    this.learn = callback;
  }

  cancelLearn() {
    this.learn = null;
  }
}
