import type { RigApp } from '../app';
import { CHORDS, ROOTS, SCALES } from '../core/theory';
import { CATEGORY_LABELS } from '../core/presets';
import type { EngineKind } from '../types';
import { clamp } from '../util';
import { esc, icon, sliderRow } from './kit';
import { pianoHtml } from './piano';
import type { ViewInstance } from './types';

const ENGINE_LABEL: Record<EngineKind, string> = {
  subtractive: 'SINTETIZADOR',
  fm: 'SÍNTESE FM',
  drums: 'BATERIA',
  sampler: 'SAMPLER',
};

function formatMacro(label: string, value: number) {
  if (label === 'CORTE' || label === 'REVERB' || label === 'DELAY' || label === 'ESPAÇO') return `${Math.round(value * 100)}%`;
  return `${Math.round(value * 100)}`;
}

export function createPlayView(app: RigApp): ViewInstance {
  const patch = app.currentPatch;
  const settings = app.settings;
  const isDrums = patch?.config.engine === 'drums';
  const drumPads = patch?.config.engine === 'drums' ? patch.config.pads : [];
  const baseMidi = app.keyBase();

  const macros = (patch?.macros ?? [])
    .map((macro, index) =>
      `<div class="macro">
        <div class="macro-head"><span>${esc(macro.label)}</span><output data-macro-out="${index}">${formatMacro(macro.label, macro.value)}</output></div>
        <input type="range" min="0" max="1" step="0.01" value="${macro.value}" data-macro="${index}" style="--fill:${macro.value * 100}%">
      </div>`,
    )
    .join('');

  const drumGrid = drumPads.length
    ? `<div class="play-drum-grid">${drumPads
        .map(
          (pad) => `<button class="mini-pad" data-midi="${pad.note}" style="--pad:${pad.color}">
            <span class="mp-note">${pad.note}</span>
            <span class="mp-label">${esc(pad.label)}</span>
            <span class="mp-sample">${esc(app.sampleName(pad.sampleId))}</span>
          </button>`,
        )
        .join('')}</div>`
    : pianoHtml(baseMidi, 2, settings.showKeyLabels);

  const link = app.link.status;
  const linkState = link.state;
  const linkClass = link.streaming ? 'live' : link.appConnected ? 'ready' : link.reachable ? 'idle' : 'off';
  const linkText = link.streaming
    ? 'TRANSMITINDO'
    : link.appConnected
      ? 'CONECTADO'
      : link.reachable
        ? 'PONTE OK'
        : 'SEM LINK';

  const rootOptions = ROOTS.map((name, index) => `<option value="${index}" ${settings.keyRoot === index ? 'selected' : ''}>${name}</option>`).join('');
  const scaleOptions = SCALES.map((scale) => `<option value="${scale.id}" ${settings.scale === scale.id ? 'selected' : ''}>${esc(scale.name)}</option>`).join('');
  const chordOptions = CHORDS.map((chord) => `<option value="${chord.id}" ${settings.chord === chord.id ? 'selected' : ''}>${esc(chord.name)}</option>`).join('');
  const arp = settings.arp;
  const arpRates = [4, 8, 16, 32];
  const arpPatterns: Array<[string, string]> = [
    ['up', 'SUBINDO'],
    ['down', 'DESCENDO'],
    ['updown', 'SOBE/DESCE'],
    ['random', 'ALEATÓRIO'],
    ['order', 'ORDEM'],
  ];

  const html = `
  <div class="play-layout">
    <div class="play-main">
      <section class="panel patch-card">
        <div class="patch-head">
          <button class="patch-code-big" data-action="patch-modal" title="Selecionar patch por código (tecla P)">
            <small>PATCH</small>
            <strong>${esc(patch?.code ?? '---')}</strong>
          </button>
          <div class="patch-title">
            <div class="eyebrow">${esc(CATEGORY_LABELS[patch?.category ?? 'keys'])} · ${ENGINE_LABEL[(patch?.config.engine ?? 'subtractive') as EngineKind]}</div>
            <h1>${esc(patch?.name ?? 'RigForge')}</h1>
            <p>${esc(patch?.description ?? 'Escolha um patch no banco para começar.')}</p>
          </div>
          <div class="patch-actions">
            <button class="btn ghost" data-action="patch-random" title="Patch aleatório">${icon('dice', 16)} ALEATÓRIO</button>
            <button class="btn ghost" data-action="patch-save" title="Salvar uma cópia editável">${icon('save', 16)} SALVAR</button>
          </div>
        </div>
        <div class="macro-grid">${macros}</div>
      </section>

      <section class="panel keys-panel">
        <div class="panel-head">
          <div>
            <div class="eyebrow">${isDrums ? 'PADS DO KIT ATUAL' : 'TECLADO DE PERFORMANCE'}</div>
            <h2>${isDrums ? 'TOQUE OS PADS' : 'TOQUE AO VIVO'}</h2>
          </div>
          <div class="keys-tools">
            <div class="stepper" title="Oitava (← →)">
              <button data-action="octave" data-delta="-1" aria-label="Oitava abaixo">−</button>
              <span>OIT ${settings.octave}</span>
              <button data-action="octave" data-delta="1" aria-label="Oitava acima">+</button>
            </div>
            <button class="toggle-pill ${app.performance?.hold ? 'on' : ''}" data-action="hold" title="Segurar notas (Espaço)">HOLD</button>
            <button class="btn danger-ghost" data-action="panic" title="Silenciar tudo (Esc)">PÂNICO</button>
          </div>
        </div>
        <canvas id="spectrum" class="spectrum" aria-hidden="true"></canvas>
        <div class="keyboard-wrap">
          ${drumGrid}
        </div>
        <div class="play-strips">
          <div class="strip pitch-strip" data-strip="pitch">
            <div class="strip-head"><span>PITCH</span><output data-strip-out="pitch">0.0 st</output></div>
            <div class="strip-track"><div class="strip-center"></div><div class="strip-fill" data-strip-fill="pitch"></div><div class="strip-thumb" data-strip-thumb="pitch"></div></div>
            <small>arraste na vertical · solta e volta</small>
          </div>
          <div class="strip mod-strip" data-strip="mod">
            <div class="strip-head"><span>MODULAÇÃO</span><output data-strip-out="mod">0%</output></div>
            <div class="strip-track"><div class="strip-fill" data-strip-fill="mod"></div><div class="strip-thumb" data-strip-thumb="mod"></div></div>
            <small>arraste na horizontal · fica onde soltar</small>
          </div>
          <div class="play-tip">
            ${icon('bolt', 22)}
            <div>
              <strong>${isDrums ? 'Q W E R disparam pads extras' : 'Toque acordes inteiros com uma tecla'}</strong>
              <p>Use ESCALA e ACORDE na lateral. O arpejador transforma a nota segurada em padrão.</p>
            </div>
          </div>
        </div>
      </section>
    </div>

    <aside class="play-side">
      <section class="panel side-section">
        <div class="panel-head tight">
          <div><div class="eyebrow">HARMONIA</div><h2>ESCALA & ACORDE</h2></div>
          <button class="icon-btn" data-action="settings" aria-label="Ajustes">${icon('settings', 17)}</button>
        </div>
        <div class="field-grid three">
          <label class="field"><span>TÔNICA</span><select data-setting="keyRoot">${rootOptions}</select></label>
          <label class="field wide"><span>ESCALA</span><select data-setting="scale">${scaleOptions}</select></label>
          <label class="field wide"><span>ACORDE</span><select data-setting="chord">${chordOptions}</select></label>
        </div>
        <div class="field-grid two">
          <label class="field"><span>OITAVA</span><input type="number" min="0" max="7" step="1" value="${settings.octave}" data-setting="octave"></label>
          <label class="field"><span>VELOCIDADE</span><input type="range" min="0.05" max="1" step="0.01" value="${settings.velocity}" data-setting="velocity" data-format="pct" style="--fill:${settings.velocity * 100}%"></label>
        </div>
        <p class="hint">${settings.scale === 'chromatic' ? 'Cromática: o teclado toca exatamente as notas das teclas.' : 'As teclas são encaixadas na escala escolhida.'}</p>
      </section>

      <section class="panel side-section arp-box ${arp.enabled ? 'is-on' : ''}">
        <div class="panel-head tight">
          <div><div class="eyebrow">MOVIMENTO</div><h2>ARPEJADOR</h2></div>
          <button class="power-toggle ${arp.enabled ? 'on' : ''}" data-action="arp-toggle" aria-label="Ligar arpejador">${icon('power', 18)}</button>
        </div>
        <div class="arp-rates">${arpRates
          .map(
            (rate) => `<button class="chip ${arp.rate === rate ? 'active' : ''}" data-action="arp-rate" data-rate="${rate}">1/${rate}</button>`,
          )
          .join('')}</div>
        <label class="field"><span>PADRÃO</span><select data-arp="pattern">${arpPatterns
          .map(([value, label]) => `<option value="${value}" ${arp.pattern === value ? 'selected' : ''}>${label}</option>`)
          .join('')}</select></label>
        <div class="arp-bottom">
          <div class="stepper small">
            <button data-action="arp-octaves" data-delta="-1" aria-label="Menos oitavas">−</button>
            <span>${arp.octaves} OIT</span>
            <button data-action="arp-octaves" data-delta="1" aria-label="Mais oitavas">+</button>
          </div>
          <button class="toggle-pill ${arp.latch ? 'on' : ''}" data-action="arp-latch">LATCH</button>
        </div>
        ${sliderRow('arp-gate', 'GATE', arp.gate, 0.05, 1, 0.01, `${Math.round(arp.gate * 100)}%`, 'data-arp="gate" data-format="pct"')}
        <p class="hint">${arp.enabled ? 'Segure uma nota ou acorde para disparar o padrão.' : 'Ligue para ouvir a nota repetida no tempo do LoopForge.'}</p>
      </section>

      <section class="panel side-section link-mini">
        <div class="panel-head tight">
          <div><div class="eyebrow">COMPANHEIRO</div><h2>LOOPFORGE</h2></div>
          <span class="status-pill ${linkClass}" data-link-chip><span class="dot"></span><span data-link-label>${linkText}</span></span>
        </div>
        <div class="link-bpm-row">
          <div class="bpm-big"><span>BPM</span><strong data-link-bpm>${Math.round(app.bpm)}</strong></div>
          <button class="btn ghost small" data-action="link-play">${linkState?.playing ? icon('stop', 15) : icon('play', 15)} ${linkState?.playing ? 'PARAR' : 'TOCAR'}</button>
          <button class="btn ghost small" data-action="live-open">ABRIR</button>
        </div>
        <div class="link-meta">
          <span data-link-detail>${link.streaming ? `${Math.round(link.bytesPerSecond / 1024)} KB/s de áudio` : 'Transporte e gravação sincronizados'}</span>
        </div>
        <button class="link-live-btn" data-action="view:live">${icon('live', 16)} IR PARA O PALCO</button>
      </section>
    </aside>
  </div>`;

  return {
    html,
    mount(root) {
      const controller = new AbortController();
      const { signal } = controller;
      const pointers = new Map<number, number>();
      const keyEls = Array.from(root.querySelectorAll<HTMLElement>('.pkey[data-midi], .mini-pad[data-midi]'));
      const lastActive = new Map<HTMLElement, boolean>();
      const canvas = root.querySelector<HTMLCanvasElement>('#spectrum');
      const ctx = canvas?.getContext('2d') ?? null;
      let lastWidth = 0;
      let lastHeight = 0;

      const press = (pointerId: number, midi: number) => {
        const previous = pointers.get(pointerId);
        if (previous === midi) return;
        if (previous != null) app.performance?.noteOff(previous, 'mouse');
        pointers.set(pointerId, midi);
        app.performance?.noteOn(midi, app.settings.velocity, 'mouse');
      };

      const release = (pointerId: number) => {
        const midi = pointers.get(pointerId);
        if (midi == null) return;
        pointers.delete(pointerId);
        app.performance?.noteOff(midi, 'mouse');
      };

      const midiFromPoint = (x: number, y: number) => {
        const target = document.elementFromPoint(x, y);
        if (!(target instanceof HTMLElement)) return null;
        const key = target.closest<HTMLElement>('[data-midi]');
        if (!key || !root.contains(key)) return null;
        return Number(key.dataset.midi);
      };

      root.addEventListener(
        'pointerdown',
        (event) => {
          if ((event.target as HTMLElement).closest('button[data-action], a, input, select')) return;
          const midi = midiFromPoint(event.clientX, event.clientY);
          if (midi == null || !Number.isFinite(midi)) return;
          event.preventDefault();
          press(event.pointerId, midi);
        },
        { signal },
      );
      root.addEventListener(
        'pointermove',
        (event) => {
          if (!pointers.has(event.pointerId)) return;
          const midi = midiFromPoint(event.clientX, event.clientY);
          if (midi == null) return;
          press(event.pointerId, midi);
        },
        { signal },
      );
      window.addEventListener(
        'pointerup',
        (event) => release(event.pointerId),
        { signal },
      );
      window.addEventListener(
        'pointercancel',
        (event) => release(event.pointerId),
        { signal },
      );

      // Pitch and modulation strips.
      const pitchEl = root.querySelector<HTMLElement>('[data-strip="pitch"]');
      const modEl = root.querySelector<HTMLElement>('[data-strip="mod"]');
      const bindStrip = (el: HTMLElement | null, kind: 'pitch' | 'mod') => {
        if (!el) return;
        let active = false;
        const update = (event: PointerEvent) => {
          const rect = el.getBoundingClientRect();
          const x = clamp((event.clientX - rect.left) / rect.width, 0, 1);
          const y = clamp(1 - (event.clientY - rect.top) / rect.height, 0, 1);
          const out = el.querySelector<HTMLElement>(`[data-strip-out="${kind}"]`);
          const thumb = el.querySelector<HTMLElement>(`[data-strip-thumb="${kind}"]`);
          const fill = el.querySelector<HTMLElement>(`[data-strip-fill="${kind}"]`);
          if (kind === 'pitch') {
            const semis = (y * 2 - 1) * 2;
            app.performance?.setPitchBend(semis);
            if (out) out.textContent = `${semis >= 0 ? '+' : ''}${semis.toFixed(1)} st`;
            if (thumb) thumb.style.top = `${(1 - y) * 100}%`;
            if (fill) {
              fill.style.top = `${Math.min(50, (1 - y) * 100)}%`;
              fill.style.height = `${Math.abs(y - 0.5) * 100}%`;
            }
          } else {
            app.performance?.setModWheel(x);
            if (out) out.textContent = `${Math.round(x * 100)}%`;
            if (thumb) thumb.style.left = `${x * 100}%`;
            if (fill) fill.style.width = `${x * 100}%`;
          }
        };
        el.addEventListener(
          'pointerdown',
          (event) => {
            active = true;
            el.setPointerCapture(event.pointerId);
            update(event);
            event.preventDefault();
          },
          { signal },
        );
        el.addEventListener('pointermove', (event) => active && update(event), { signal });
        const stop = (event: PointerEvent) => {
          if (!active) return;
          active = false;
          try {
            el.releasePointerCapture(event.pointerId);
          } catch {
            /* noop */
          }
          if (kind === 'pitch') {
            app.performance?.setPitchBend(0);
            const out = el.querySelector<HTMLElement>('[data-strip-out="pitch"]');
            const thumb = el.querySelector<HTMLElement>('[data-strip-thumb="pitch"]');
            const fill = el.querySelector<HTMLElement>('[data-strip-fill="pitch"]');
            if (out) out.textContent = '0.0 st';
            if (thumb) thumb.style.top = '50%';
            if (fill) {
              fill.style.top = '50%';
              fill.style.height = '0%';
            }
          }
        };
        el.addEventListener('pointerup', stop, { signal });
        el.addEventListener('pointercancel', stop, { signal });
      };
      bindStrip(pitchEl, 'pitch');
      bindStrip(modEl, 'mod');

      this.tick = (viewRoot) => {
        if (!app.performance) return;
        const active = isDrums ? app.performance.soundingNotes() : app.performance.notes();
        for (const key of keyEls) {
          const midi = Number(key.dataset.midi);
          const isOn = active.has(midi) || (isDrums && app.performance.isSounding(midi));
          if (lastActive.get(key) === isOn) continue;
          lastActive.set(key, isOn);
          key.classList.toggle('active', isOn);
        }

        if (!canvas || !ctx) return;
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const width = Math.round(rect.width * dpr);
        const height = Math.round(rect.height * dpr);
        if (width !== lastWidth || height !== lastHeight) {
          canvas.width = width;
          canvas.height = height;
          lastWidth = width;
          lastHeight = height;
        }
        ctx.clearRect(0, 0, width, height);
        ctx.fillStyle = 'rgba(198,255,61,0.06)';
        for (let i = 0; i < 4; i++) ctx.fillRect(0, (height / 4) * i, width, 1);
        const spectrum = app.audio.getSpectrum();
        if (!spectrum.length) return;
        const bars = 64;
        const gap = Math.max(1, Math.floor(width * 0.0025));
        const barWidth = Math.max(1, width / bars - gap);
        const gradient = ctx.createLinearGradient(0, height, 0, 0);
        gradient.addColorStop(0, 'rgba(198,255,61,0.45)');
        gradient.addColorStop(0.65, '#c6ff3d');
        gradient.addColorStop(1, '#ffd23f');
        ctx.fillStyle = gradient;
        const usable = Math.floor(spectrum.length * 0.62);
        for (let i = 0; i < bars; i++) {
          const from = Math.floor((i / bars) * usable);
          const to = Math.max(from + 1, Math.floor(((i + 1) / bars) * usable));
          let sum = 0;
          for (let j = from; j < to; j++) sum += spectrum[j];
          const value = sum / (to - from) / 255;
          const barHeight = Math.max(2, Math.pow(value, 1.35) * height * 0.92);
          ctx.globalAlpha = 0.55 + value * 0.45;
          ctx.fillRect(i * (barWidth + gap), height - barHeight, barWidth, barHeight);
        }
        ctx.globalAlpha = 1;
      };

      this.destroy = () => {
        for (const pointerId of [...pointers.keys()]) release(pointerId);
        controller.abort();
      };

      tickMeters(root, app);
    },
  };
}

export function tickMeters(root: HTMLElement, app: RigApp) {
  const meter = app.audio.getMeter();
  const meterBars = root.querySelectorAll<HTMLElement>('[data-meter]');
  for (const bar of meterBars) {
    const value = clamp(meter.peak * 1.25, 0, 1);
    bar.style.setProperty('--level', `${value * 100}%`);
    bar.classList.toggle('clip', value > 0.96);
  }
  const bpm = root.querySelector<HTMLElement>('[data-link-bpm]');
  if (bpm) bpm.textContent = String(Math.round(app.bpm));
  const detail = root.querySelector<HTMLElement>('[data-link-detail]');
  if (detail) {
    detail.textContent = app.link.status.streaming
      ? `${Math.round(app.link.status.bytesPerSecond / 1024)} KB/s de áudio`
      : 'Transporte e gravação sincronizados';
  }
  const chip = root.querySelector<HTMLElement>('[data-link-chip]');
  if (chip) {
    const status = app.link.status;
    chip.classList.toggle('live', status.streaming);
    chip.classList.toggle('ready', !status.streaming && status.appConnected);
    chip.classList.toggle('idle', !status.appConnected && status.reachable);
    chip.classList.toggle('off', !status.reachable);
    const label = chip.querySelector<HTMLElement>('[data-link-label]');
    if (label) label.textContent = status.streaming ? 'TRANSMITINDO' : status.appConnected ? 'CONECTADO' : status.reachable ? 'PONTE OK' : 'SEM LINK';
  }
}
