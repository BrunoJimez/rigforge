import type { RigApp } from '../app';
import { CATEGORY_LABELS } from '../core/presets';
import type { PatchCategory } from '../types';
import { formatTime } from '../util';
import { esc, icon } from './kit';
import type { ViewInstance } from './types';

const CATEGORIES: Array<{ id: PatchCategory | 'all'; label: string }> = [
  { id: 'all', label: 'TODOS' },
  ...(Object.entries(CATEGORY_LABELS) as Array<[PatchCategory, string]>).map(([id, label]) => ({ id, label })),
];

export function createLibraryView(app: RigApp): ViewInstance {
  const tab = app.libraryTab;
  const currentId = app.currentPatch?.id;

  const patchFiltered = app
    .store.allPatches()
    .filter((patch) => app.libraryCategory === 'all' || patch.category === app.libraryCategory)
    .filter((patch) => {
      const q = app.libraryQuery.trim().toLowerCase();
      if (!q) return true;
      return `${patch.code} ${patch.name} ${patch.description ?? ''}`.toLowerCase().includes(q);
    })
    .sort((a, b) => a.code.localeCompare(b.code));

  const patchCards = patchFiltered
    .map(
      (patch) => `<article class="patch-row ${patch.id === currentId ? 'current' : ''}">
        <button class="patch-row-main" data-action="patch-load" data-id="${esc(patch.id)}">
          <span class="patch-row-code">${esc(patch.code)}</span>
          <span class="patch-row-info">
            <strong>${esc(patch.name)}</strong>
            <small>${esc(CATEGORY_LABELS[patch.category])}${patch.description ? ` · ${esc(patch.description)}` : ''}</small>
          </span>
          <span class="patch-row-engine">${patch.config.engine.toUpperCase()}</span>
          ${patch.factory ? '<span class="badge subtle">FÁBRICA</span>' : '<span class="badge">MEU</span>'}
        </button>
        <div class="patch-row-actions">
          ${patch.id === currentId ? '<span class="badge live">TOCANDO</span>' : `<button class="btn ghost tiny" data-action="patch-load" data-id="${esc(patch.id)}">CARREGAR</button>`}
          ${patch.factory ? '' : `<button class="icon-btn danger" data-action="patch-delete" data-id="${esc(patch.id)}" title="Excluir patch">${icon('trash', 15)}</button>`}
        </div>
      </article>`,
    )
    .join('');

  const samples = app.sampleList().filter((sample) => {
    const q = app.sampleQuery.trim().toLowerCase();
    if (!q) return true;
    return `${sample.name} ${sample.kind}`.toLowerCase().includes(q);
  });
  const pending = app.pendingAssign;

  const sampleRows = samples
    .map((sample) => {
      const isUser = sample.source === 'user';
      return `<div class="sample-row ${app.isSampleAssigned(sample.id) ? 'assigned' : ''}" data-sample="${esc(sample.id)}">
        <button class="icon-btn play" data-action="sample-play" data-id="${esc(sample.id)}" title="Ouvir">${icon('play', 15)}</button>
        <div class="sample-info">
          <strong>${esc(sample.name)}</strong>
          <small>${esc(sample.kind || 'áudio')}${sample.duration ? ` · ${formatTime(sample.duration)}` : ''}</small>
        </div>
        <span class="badge ${isUser ? '' : 'subtle'}">${isUser ? 'MEU' : 'FÁBRICA'}</span>
        <div class="sample-actions">
          <button class="btn ghost tiny" data-action="sample-assign" data-id="${esc(sample.id)}">${pending ? 'USAR AQUI' : 'ATRIBUIR'}</button>
          ${isUser ? `<button class="icon-btn" data-action="sample-rename" data-id="${esc(sample.id)}" title="Renomear">${icon('save', 14)}</button>` : ''}
          ${isUser ? `<button class="icon-btn danger" data-action="sample-delete" data-id="${esc(sample.id)}" title="Excluir">${icon('trash', 14)}</button>` : ''}
        </div>
      </div>`;
    })
    .join('');

  const pendingBanner = pending
    ? `<div class="assign-banner">
        ${icon('bolt', 18)}
        <div><strong>ESCOLHA UM SAMPLE</strong><span>${esc(app.pendingAssignLabel())}</span></div>
        <button class="btn ghost small" data-action="assign-cancel">CANCELAR</button>
      </div>`
    : '';

  const html = `<div class="library-layout">
    <div class="library-tabs">
      <button class="tab ${tab === 'patches' ? 'active' : ''}" data-action="library-tab" data-tab="patches">${icon('folder', 17)} PATCHES <span>${app.store.allPatches().length}</span></button>
      <button class="tab ${tab === 'samples' ? 'active' : ''}" data-action="library-tab" data-tab="samples">${icon('wave', 17)} SAMPLES <span>${app.sampleCount()}</span></button>
      <div class="library-tab-actions">
        ${tab === 'patches'
          ? `<button class="btn ghost small" data-action="patch-random">${icon('dice', 15)} ALEATÓRIO</button>
             <button class="btn primary small" data-action="patch-save">${icon('plus', 15)} SALVAR ATUAL</button>`
          : `<button class="btn ghost small" data-action="sample-import">${icon('upload', 15)} IMPORTAR</button>
             <button class="btn ${app.micRecording ? 'record-on' : 'ghost'} small" data-action="${app.micRecording ? 'sample-record-stop' : 'sample-record'}">
               ${icon(app.micRecording ? 'stop' : 'mic', 15)} ${app.micRecording ? `PARAR ${app.micElapsedLabel()}` : 'GRAVAR MICROFONE'}
             </button>`}
      </div>
    </div>

    ${tab === 'patches'
      ? `<section class="panel library-panel">
          <div class="library-toolbar">
            <div class="category-chips">${CATEGORIES.map(
              (category) => `<button class="chip ${app.libraryCategory === category.id ? 'active' : ''}" data-action="library-category" data-category="${category.id}">${esc(category.label)}</button>`,
            ).join('')}</div>
            <label class="search-box">${icon('search', 16)}<input type="search" placeholder="Buscar por nome ou código…" value="${esc(app.libraryQuery)}" data-library-search></label>
          </div>
          <div class="patch-list">${patchCards || '<p class="muted pad">Nenhum patch encontrado. Tente outro filtro.</p>'}</div>
          <div class="library-footer">
            <span>${patchFiltered.length} patches · setas ↑ ↓ trocam rapidinho no palco</span>
            <span>Patches de fábrica podem ser salvos como cópias editáveis</span>
          </div>
        </section>`
      : `<section class="panel library-panel">
          ${pendingBanner}
          <div class="library-toolbar samples-toolbar">
            <div class="drop-hint">${icon('upload', 18)} Arraste arquivos de áudio para cá, ou use IMPORTAR.</div>
            <label class="search-box">${icon('search', 16)}<input type="search" placeholder="Buscar sample…" value="${esc(app.sampleQuery)}" data-sample-search></label>
          </div>
          <div class="samples-drop" data-drop-zone="samples">
            <div class="sample-list">${sampleRows || '<p class="muted pad">Nenhum sample. Importe um arquivo ou grave pelo microfone.</p>'}</div>
          </div>
          <div class="library-footer">
            <span>${samples.length} samples · clique no ▶ para ouvir</span>
            <span>Samples importados ficam no IndexedDB deste navegador</span>
          </div>
        </section>`}
  </div>`;

  return {
    html,
    mount(root) {
      const controller = new AbortController();
      const { signal } = controller;
      const dropZone = root.querySelector<HTMLElement>('[data-drop-zone="samples"]');
      const setDrop = (on: boolean) => dropZone?.classList.toggle('dragging', on);
      dropZone?.addEventListener(
        'dragover',
        (event) => {
          event.preventDefault();
          setDrop(true);
        },
        { signal },
      );
      dropZone?.addEventListener('dragleave', () => setDrop(false), { signal });
      dropZone?.addEventListener(
        'drop',
        (event) => {
          event.preventDefault();
          setDrop(false);
          const files = Array.from(event.dataTransfer?.files ?? []).filter(
            (file) => file.type.startsWith('audio') || /\.(wav|mp3|ogg|flac|m4a|aiff?)$/i.test(file.name),
          );
          if (!files.length) {
            app.toast('Nada para importar', 'Solte arquivos de áudio (WAV, MP3, OGG, FLAC).', 'warn');
            return;
          }
          app.importFiles(files);
        },
        { signal },
      );

      this.tick = () => {
        if (!app.micRecording) return;
        const label = root.querySelector<HTMLElement>('[data-record-clock]');
        if (label) label.textContent = app.micElapsedLabel();
      };

      this.destroy = () => controller.abort();
    },
  };
}
