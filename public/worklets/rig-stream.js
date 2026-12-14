/**
 * RigForge stream tap.
 *
 * Captures the master bus (post limiter, pre monitor volume) and posts
 * interleaved stereo Int16 frames to the main thread. The main thread forwards
 * the binary frames to LoopForge, where a matching worklet ring-buffers and
 * resamples them.
 */
class RigStreamProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.chunk = 1024;
    this.pending = new Int16Array(this.chunk * 2);
    this.offset = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const left = input[0];
    const right = input.length > 1 ? input[1] : input[0];
    if (!left) return true;
    for (let i = 0; i < left.length; i++) {
      const l = Math.max(-1, Math.min(1, left[i] || 0));
      const r = Math.max(-1, Math.min(1, (right && right[i]) || l));
      this.pending[this.offset++] = l < 0 ? l * 0x8000 : l * 0x7fff;
      this.pending[this.offset++] = r < 0 ? r * 0x8000 : r * 0x7fff;
      if (this.offset >= this.pending.length) {
        const buffer = this.pending.buffer.slice(0);
        this.port.postMessage(
          {
            type: 'pcm',
            buffer,
            frames: this.chunk,
            sampleRate: sampleRate,
          },
          [buffer],
        );
        this.offset = 0;
      }
    }
    return true;
  }
}

registerProcessor('rig-stream', RigStreamProcessor);
