import { FACTORY_SAMPLES, FACTORY_SAMPLE_LIST } from './factorySamples';
import type { SampleInfo } from '../types';
import { uid } from '../util';

interface StoredSample {
  id: string;
  name: string;
  blob: Blob;
  kind: string;
  createdAt: number;
}

const DB_NAME = 'rigforge';
const DB_VERSION = 1;
const STORE = 'samples';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Falha ao abrir o banco de samples.'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Falha no banco de samples.'));
    tx.onabort = () => reject(tx.error ?? new Error('Transação cancelada.'));
  });
}

/**
 * Owns every audio buffer: synthesized factory one-shots and imported user
 * samples persisted in IndexedDB as original blobs.
 */
export class SampleBank {
  private ctx: AudioContext;
  private buffers = new Map<string, AudioBuffer>();
  private userInfo = new Map<string, SampleInfo>();
  private db: IDBDatabase | null = null;
  private loading = new Map<string, Promise<AudioBuffer | null>>();

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
  }

  async init() {
    try {
      this.db = await openDb();
      const tx = this.db.transaction(STORE, 'readonly');
      const store = tx.objectStore(STORE);
      const all = await new Promise<StoredSample[]>((resolve, reject) => {
        const request = store.getAll();
        request.onsuccess = () => resolve(request.result as StoredSample[]);
        request.onerror = () => reject(request.error);
      });
      await Promise.all(
        all.map(async (record) => {
          try {
            const buffer = await this.ctx.decodeAudioData(await record.blob.arrayBuffer());
            this.buffers.set(record.id, buffer);
            this.userInfo.set(record.id, {
              id: record.id,
              name: record.name,
              duration: buffer.duration,
              source: 'user',
              kind: record.kind,
              createdAt: record.createdAt,
            });
          } catch {
            /* A codec may not be available; keep the metadata out of the list. */
          }
        }),
      );
    } catch {
      this.db = null;
    }
  }

  list(): SampleInfo[] {
    const factory = FACTORY_SAMPLE_LIST.map((item) => ({
      id: item.id,
      name: item.name,
      duration: FACTORY_SAMPLES[item.id] ? 0 : 0,
      source: 'factory' as const,
      kind: item.kind,
    }));
    return [...factory, ...Array.from(this.userInfo.values())].sort((a, b) => {
      if (a.source !== b.source) return a.source === 'user' ? -1 : 1;
      return a.name.localeCompare(b.name, 'pt-BR');
    });
  }

  info(id: string): SampleInfo | null {
    if (this.userInfo.has(id)) return this.userInfo.get(id)!;
    const factory = FACTORY_SAMPLES[id];
    if (!factory) return null;
    return { id, name: factory.name, duration: 0, source: 'factory', kind: factory.kind };
  }

  get(id: string): AudioBuffer | null {
    const cached = this.buffers.get(id);
    if (cached) return cached;
    const factory = FACTORY_SAMPLES[id];
    if (factory) {
      const rendered = factory.render(this.ctx);
      this.buffers.set(id, rendered);
      return rendered;
    }
    return null;
  }

  isReady(id: string) {
    return this.buffers.has(id) || Boolean(FACTORY_SAMPLES[id]);
  }

  async importFile(file: File): Promise<{ id: string; buffer: AudioBuffer }> {
    const arrayBuffer = await file.arrayBuffer();
    const buffer = await this.ctx.decodeAudioData(arrayBuffer.slice(0));
    const id = `u:${uid('smp')}`;
    const name = file.name.replace(/\.[^.]+$/, '') || 'Sample';
    const record: StoredSample = {
      id,
      name,
      blob: file,
      kind: file.type || 'audio',
      createdAt: Date.now(),
    };
    await this.put(record);
    this.buffers.set(id, buffer);
    this.userInfo.set(id, {
      id,
      name,
      duration: buffer.duration,
      source: 'user',
      kind: record.kind,
      createdAt: record.createdAt,
    });
    return { id, buffer };
  }

  async addRecorded(blob: Blob, name: string): Promise<{ id: string; buffer: AudioBuffer }> {
    const arrayBuffer = await blob.arrayBuffer();
    const buffer = await this.ctx.decodeAudioData(arrayBuffer);
    const id = `u:${uid('rec')}`;
    const record: StoredSample = {
      id,
      name,
      blob,
      kind: blob.type || 'audio/webm',
      createdAt: Date.now(),
    };
    await this.put(record);
    this.buffers.set(id, buffer);
    this.userInfo.set(id, {
      id,
      name,
      duration: buffer.duration,
      source: 'user',
      kind: record.kind,
      createdAt: record.createdAt,
    });
    return { id, buffer };
  }

  private async put(record: StoredSample) {
    if (!this.db) {
      this.db = await openDb();
    }
    const tx = this.db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(record);
    await txDone(tx);
  }

  async remove(id: string) {
    if (!id.startsWith('u:')) return;
    this.buffers.delete(id);
    this.userInfo.delete(id);
    if (!this.db) return;
    const tx = this.db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(id);
    await txDone(tx);
  }

  async rename(id: string, name: string) {
    const info = this.userInfo.get(id);
    if (!info) return;
    info.name = name.slice(0, 64) || info.name;
    if (!this.db) return;
    const tx = this.db.transaction(STORE, 'readwrite');
    const store = tx.objectStore(STORE);
    const record = await new Promise<StoredSample | undefined>((resolve, reject) => {
      const request = store.get(id);
      request.onsuccess = () => resolve(request.result as StoredSample | undefined);
      request.onerror = () => reject(request.error);
    });
    if (record) {
      record.name = info.name;
      store.put(record);
    }
    await txDone(tx);
  }
}
