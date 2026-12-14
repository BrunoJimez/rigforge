import type { RigApp } from '../app';
import type { PadConfig, SampleZone } from '../types';
import { dbToGain, formatBytes } from '../util';
import { esc, icon, sliderRow } from './kit';
import type { ViewInstance } from './types';

function hz(value: number) {
  return value >= 1000 ? `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)} kHz` : `${Math.round(value)} Hz`;
}

function ms(value: number) {
  return value >= 1 ? `${value.toFixed(2)} s` : `${Math.round(value * 1000)} ms`;
}

function pan(value: number) {
  if (Math.abs(value) < 0.02) return 'CENTRO';
  return value < 0 ? `E ${Math.round(Math.abs(value) * 100)}` : `D ${Math.round(value * 100)}`;
}

function kitChoices(app: RigApp) {
  return app.store.allPatches().filter((patch) => patch.category === 'drums');
}

export function createPadsView(app: RigApp): ViewInstance {
  const patch = app.currentPatch;
  if (!patch) return { html: '<div class="panel"></div>', mount() {} };

  if (patch.config.engine === 'sampler') {
    return createSamplerEditor(app);
  }

  if (patch.config.engine !== 'drums') {
    const kits = kitChoices(app);
    const html = `<div class="panel kits-empty">
      <div class="panel-head">
        <div><div class="eyebrow">BATERIAS</div><h2>ESCOLHA UM KIT</h2></div>
        <span class="muted">o patch atual é ${esc(patch.name)}</span>
      </div>
      <p class="lead">A tela de pads mostra as 16 peças do kit. Carregue uma bateria para tocar, trocar samples e moldar cada pad.</p>
      <div class="kit-list">${kits
        .map(
          (kit) => `<button class="kit-card ${kit.id === patch.id ? 'current' : ''}" data-action="load-patch" data-id="${esc(kit.id)}">
            <span class="kit-code">${esc(kit.code)}</span>
            <strong>${esc(kit.name)}</strong>
            <small>${esc(kit.description ?? '')}</small>
            <span class="kit-pads">${kit.config.engine === 'drums' ? kit.config.pads.length : 0} PADS</span>
          </button>`,
        )
        .join('')}</div>
      <button class="btn primary" data-action="view:play">${icon('play', 15)} VOLTAR AO TECLADO</button>
    </div>`;
    return { html, mount() {} };
  }

  const config = patch.config;
  const pads = [...config.pads].sort((a, b) => a.note - b.note);
  const selected = pads.find((pad) => pad.note === app.store.selectedPad) ?? pads[0];
  if (selected) app.store.selectedPad = selected.note;
  const kitIndex = kitChoices(app).findIndex((kit) => kit.id === patch.id);

  const editor = selected
    ? `<div class="pad-editor-body" data-editor-note="${selected.note}">
        <div class="sample-slot">
          <div class="sample-slot-main">
            <span class="eyebrow">AMOSTRA DO PAD</span>
            <strong>${esc(app.sampleName(selected.sampleId))}</strong>
            <small>${esc(app.sampleKind(selected.sampleId))}</small>
          </div>
          <div class="sample-slot-actions">
            <button class="icon-btn" data-action="pad-preview" title="Ouvir sample">${icon('play', 16)}</button>
            <button class="btn ghost small" data-action="pad-assign">TROCAR</button>
          </div>
        </div>
        <div class="pad-editor-grid">
          ${sliderRow('pad-gain', 'VOLUME', selected.gain, 0, 1.5, 0.01, `${Math.round(selected.gain * 100)}%`, `data-pad-field="gain" data-format="pct"`)}
          ${sliderRow('pad-pan', 'PANORAMA', selected.pan, -1, 1, 0.01, pan(selected.pan), `data-pad-field="pan" data-format="pan"`)}
          ${sliderRow('pad-tune', 'TUNO', selected.tune, -24, 24, 0.1, `${selected.tune.toFixed(1)} st`, `data-pad-field="tune" data-format="semis"`)}
          ${sliderRow('pad-cutoff', 'FILTRO', selected.cutoff, 80, 18000, 10, hz(selected.cutoff), `data-pad-field="cutoff" data-format="hz"`)}
          ${sliderRow('pad-attack', 'ATAQUE', selected.attack, 0.001, 0.6, 0.001, ms(selected.attack), `data-pad-field="attack" data-format="ms"`)}
          ${sliderRow('pad-decay', 'DECAIMENTO', selected.decay, 0.02, 3, 0.01, `${selected.decay.toFixed(2)} s`, `data-pad-field="decay" data-format="sec"`)}
          ${sliderRow('pad-release', 'RELEASE', selected.release, 0.01, 1.5, 0.01, `${selected.release.toFixed(2)} s`, `data-pad-field="release" data-format="sec"`)}
          ${sliderRow('pad-start', 'INÍCIO', selected.start, 0, 0.95, 0.005, `${Math.round(selected.start * 100)}%`, `data-pad-field="start" data-format="pct"`)}
          ${sliderRow('pad-end', 'FIM', selected.end, 0.05, 1, 0.005, `${Math.round(selected.end * 100)}%`, `data-pad-field="end" data-format="pct"`)}
        </div>
        <div class="pad-toggles">
          <button class="toggle-pill ${selected.reverse ? 'on' : ''}" data-action="pad-toggle" data-field="reverse">REVERSO</button>
          <button class="toggle-pill ${selected.loop ? 'on' : ''}" data-action="pad-toggle" data-field="loop">LOOP</button>
          <label class="field compact"><span>CHOKE</span><input type="number" min="0" max="4" step="1" value="${selected.choke}" data-pad-field="choke"></label>
          <label class="field color-field"><span>COR</span><input type="color" value="${esc(selected.color)}" data-pad-field="color"></label>
        </div>
        <p class="hint">Arraste um arquivo de áudio direto sobre um pad para importar e atribuir. Samples ficam salvos no navegador.</p>
      </div>`
    : '<p class="muted">Este kit não tem pads.</p>';

  const html = `<div class="pads-layout">
    <section class="panel pads-main">
      <div class="panel-head">
        <div>
          <div class="eyebrow">KIT DE BATERIA · PATCH ${esc(patch.code)}</div>
          <h2>${esc(patch.name)}</h2>
        </div>
        <div class="kit-nav">
          <button class="icon-btn" data-action="kit-step" data-delta="-1" title="Kit anterior">${icon('prev', 17)}</button>
          <span>${kitIndex + 1} / ${kitChoices(app).length}</span>
          <button class="icon-btn" data-action="kit-step" data-delta="1" title="Próximo kit">${icon('next', 17)}</button>
          <button class="btn ghost small" data-action="view:library">TROCAR KIT</button>
        </div>
      </div>
      <div class="pad-grid" data-drop-zone="pads">
        ${pads
          .map(
            (pad) => `<button class="pad ${pad.note === selected?.note ? 'selected' : ''}" data-midi="${pad.note}" data-note="${pad.note}" data-action="pad-select" style="--pad:${pad.color}">
              <span class="pad-top"><b>${String(pad.note).padStart(2, '0')}</b><i>${esc(pad.label)}</i></span>
              <span class="pad-sample">${esc(app.sampleName(pad.sampleId))}</span>
              <span class="pad-led"></span>
            </button>`,
          )
          .join('')}
      </div>
      <div class="pad-footer">
        <span>${pads.length} pads · clique para tocar e editar</span>
        <span>${app.sampleCountLabel()}</span>
      </div>
    </section>
    <aside class="panel pad-editor">
      <div class="panel-head tight">
        <div>
          <div class="eyebrow">${selected ? `PAD ${String(selected.note).padStart(2, '0')}` : 'PAD'}</div>
          <h2>${esc(selected?.label ?? '—')}</h2>
        </div>
        ${selected ? `<button class="icon-btn" data-action="pad-play" title="Tocar agora">${icon('play', 17)}</button>` : ''}
      </div>
      ${editor}
    </aside>
  </div>`;

  return {
    html,
    mount(root) {
      const controller = new AbortController();
      const { signal } = controller;
      const padEls = Array.from(root.querySelectorAll<HTMLElement>('.pad[data-midi]'));
      const last = new Map<HTMLElement, boolean>();

      root.addEventListener(
        'pointerdown',
        (event) => {
          const pad = (event.target as HTMLElement).closest<HTMLElement>('.pad[data-midi]');
          if (!pad) return;
          event.preventDefault();
          app.performance?.noteOn(Number(pad.dataset.midi), app.settings.velocity, 'mouse');
        },
        { signal },
      );

      root.addEventListener(
        'dragover',
        (event) => {
          const pad = (event.target as HTMLElement).closest<HTMLElement>('.pad[data-midi]');
          if (!pad) return;
          event.preventDefault();
          pad.classList.add('drop');
          if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
        },
        { signal },
      );
      root.addEventListener(
        'dragleave',
        (event) => (event.target as HTMLElement).closest<HTMLElement>('.pad')?.classList.remove('drop'),
        { signal },
      );
      root.addEventListener(
        'drop',
        (event) => {
          const pad = (event.target as HTMLElement).closest<HTMLElement>('.pad[data-midi]');
          if (!pad) return;
          event.preventDefault();
          pad.classList.remove('drop');
          const files = Array.from(event.dataTransfer?.files ?? []).filter((file) => file.type.startsWith('audio') || /\.(wav|mp3|ogg|flac|m4a|aiff?)$/i.test(file.name));
          if (!files.length) {
            app.toast('Arquivo não reconhecido', 'Solte um WAV, MP3, OGG, FLAC ou M4A.', 'warn');
            return;
          }
          app.importFiles(files, { kind: 'pad', note: Number(pad.dataset.midi) });
        },
        { signal },
      );

      this.tick = () => {
        if (!app.performance) return;
        for (const pad of padEls) {
          const note = Number(pad.dataset.midi);
          const on = app.performance.isSounding(note);
          if (last.get(pad) === on) continue;
          last.set(pad, on);
          pad.classList.toggle('hit', on);
        }
      };

      this.destroy = () => controller.abort();
    },
  };
}

function createSamplerEditor(app: RigApp): ViewInstance {
  const patch = app.currentPatch!;
  const config = patch.config.engine === 'sampler' ? patch.config : null;
  if (!config) return { html: '', mount() {} };
  const zones = config.zones;
  const selected = zones.find((zone) => zone.id === app.selectedZoneId) ?? zones[0] ?? null;
  if (selected) app.selectedZoneId = selected.id;

  const editor = selected
    ? `<div class="pad-editor-body" data-zone-editor="${selected.id}">
        <div class="sample-slot">
          <div class="sample-slot-main">
            <span class="eyebrow">AMOSTRA DA ZONA</span>
            <strong>${esc(app.sampleName(selected.sampleId))}</strong>
            <small>${esc(app.sampleKind(selected.sampleId))}</small>
          </div>
          <div class="sample-slot-actions">
            <button class="icon-btn" data-action="zone-preview" title="Ouvir sample">${icon('play', 16)}</button>
            <button class="btn ghost small" data-action="zone-assign">TROCAR</button>
          </div>
        </div>
        <div class="field-grid three">
          <label class="field"><span>NOTA BAIXA</span><input type="number" min="0" max="127" value="${selected.low}" data-zone-field="low"></label>
          <label class="field"><span>NOTA ALTA</span><input type="number" min="0" max="127" value="${selected.high}" data-zone-field="high"></label>
          <label class="field"><span>NOTA RAIZ</span><input type="number" min="0" max="127" value="${selected.root}" data-zone-field="root"></label>
        </div>
        <div class="pad-editor-grid">
          ${sliderRow('zone-gain', 'VOLUME', selected.gain, 0, 1.5, 0.01, `${Math.round(selected.gain * 100)}%`, `data-zone-field="gain" data-format="pct"`)}
          ${sliderRow('zone-pan', 'PANORAMA', selected.pan, -1, 1, 0.01, pan(selected.pan), `data-zone-field="pan" data-format="pan"`)}
          ${sliderRow('zone-tune', 'TUNO', selected.tune, -24, 24, 0.1, `${selected.tune.toFixed(1)} st`, `data-zone-field="tune" data-format="semis"`)}
          ${sliderRow('zone-cutoff', 'FILTRO', selected.cutoff, 80, 18000, 10, hz(selected.cutoff), `data-zone-field="cutoff" data-format="hz"`)}
          ${sliderRow('zone-attack', 'ATAQUE', selected.attack, 0.001, 0.8, 0.001, ms(selected.attack), `data-zone-field="attack" data-format="ms"`)}
          ${sliderRow('zone-release', 'RELEASE', selected.release, 0.01, 2.5, 0.01, ms(selected.release), `data-zone-field="release" data-format="ms"`)}
          ${sliderRow('zone-start', 'INÍCIO', selected.start, 0, 0.95, 0.005, `${Math.round(selected.start * 100)}%`, `data-zone-field="start" data-format="pct"`)}
          ${sliderRow('zone-end', 'FIM', selected.end, 0.05, 1, 0.005, `${Math.round(selected.end * 100)}%`, `data-zone-field="end" data-format="pct"`)}
        </div>
        <div class="pad-toggles">
          <button class="toggle-pill ${selected.reverse ? 'on' : ''}" data-action="zone-toggle" data-field="reverse">REVERSO</button>
          <button class="toggle-pill ${selected.loop ? 'on' : ''}" data-action="zone-toggle" data-field="loop">LOOP</button>
          <button class="btn danger-ghost small" data-action="zone-delete">REMOVER ZONA</button>
        </div>
      </div>`
    : '<p class="muted">Nenhuma zona. Adicione uma zona para mapear samples pelo teclado.</p>';

  const html = `<div class="pads-layout sampler-layout">
    <section class="panel pads-main">
      <div class="panel-head">
        <div><div class="eyebrow">SAMPLER · PATCH ${esc(patch.code)}</div><h2>${esc(patch.name)}</h2></div>
        <div class="kit-nav">
          <button class="btn ghost small" data-action="zone-add">${icon('plus', 15)} ZONA</button>
          <button class="btn ghost small" data-action="view:library">BANCO</button>
        </div>
      </div>
      <div class="zone-grid">
        ${zones
          .map(
            (zone) => `<button class="zone-card ${zone.id === selected?.id ? 'selected' : ''}" data-action="zone-select" data-zone="${esc(zone.id)}">
              <span class="zone-range">${zone.low}–${zone.high}</span>
              <strong>${esc(app.sampleName(zone.sampleId))}</strong>
              <small>raiz ${zone.root}${zone.loop ? ' · loop' : ''}${zone.reverse ? ' · reverso' : ''}</small>
              <span class="zone-bar"><i style="left:${(zone.low / 127) * 100}%;width:${((zone.high - zone.low) / 127) * 100}%"></i></span>
            </button>`,
          )
          .join('')}
        ${zones.length ? '' : '<div class="zone-empty">Nenhuma zona. Use “ZONA” para começar do C4.</div>'}
      </div>
      <p class="hint">Cada zona toca um sample diferente conforme a faixa de teclas. O sampler transpõe a partir da nota raiz.</p>
    </section>
    <aside class="panel pad-editor">
      <div class="panel-head tight">
        <div><div class="eyebrow">ZONA</div><h2>${selected ? `${selected.low} – ${selected.high}` : '—'}</h2></div>
        <button class="btn ghost small" data-action="zone-add">${icon('plus', 15)} NOVA</button>
      </div>
      ${editor}
    </aside>
  </div>`;

  return {
    html,
    mount(root) {
      const controller = new AbortController();
      this.destroy = () => controller.abort();
      const canvas = root.querySelector<HTMLElement>('.zone-grid');
      canvas?.addEventListener(
        'dragover',
        (event) => {
          const zone = (event.target as HTMLElement).closest<HTMLElement>('.zone-card');
          if (!zone) return;
          event.preventDefault();
          zone.classList.add('drop');
        },
        { signal: controller.signal },
      );
      canvas?.addEventListener(
        'dragleave',
        (event) => (event.target as HTMLElement).closest<HTMLElement>('.zone-card')?.classList.remove('drop'),
        { signal: controller.signal },
      );
      canvas?.addEventListener(
        'drop',
        (event) => {
          const zone = (event.target as HTMLElement).closest<HTMLElement>('.zone-card');
          if (!zone) return;
          event.preventDefault();
          zone.classList.remove('drop');
          const files = Array.from(event.dataTransfer?.files ?? []).filter((file) => file.type.startsWith('audio'));
          if (!files.length) return;
          app.importFiles(files, { kind: 'zone', zoneId: zone.dataset.zone || '' });
        },
        { signal: controller.signal },
      );
    },
  };
}
