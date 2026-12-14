import type { RigApp } from '../app';
import { noteName } from '../util';
import { esc, icon } from './kit';
import type { ViewInstance } from './types';

export function createLiveView(app: RigApp): ViewInstance {
  const scenes = app.store.scenes;
  const active = app.store.activeSceneId;
  const state = app.link.status.state;
  const status = app.link.status;
  const current = scenes.find((scene) => scene.id === active) ?? null;

  const sceneCards = scenes
    .map((scene, index) => {
      const patch = app.store.patch(scene.patchId);
      return `<div class="scene-card ${scene.id === active ? 'active' : ''}" data-scene="${esc(scene.id)}">
        <button class="scene-main" data-action="scene-activate" data-id="${esc(scene.id)}">
          <span class="scene-num">${String(index + 1).padStart(2, '0')}</span>
          <span class="scene-name">${esc(scene.name)}</span>
          <span class="scene-patch">${esc(patch?.code ?? '---')} · ${esc(patch?.name ?? 'patch removido')}</span>
          <span class="scene-foot">${noteName((scene.octave + 1) * 12)}${scene.scale !== 'chromatic' ? ` · ${esc(scene.scale)}` : ''}${scene.arp.enabled ? ' · ARP' : ''}</span>
        </button>
        <div class="scene-tools">
          <button class="icon-btn" data-action="scene-rename" data-id="${esc(scene.id)}" title="Renomear">${icon('save', 13)}</button>
          <button class="icon-btn danger" data-action="scene-delete" data-id="${esc(scene.id)}" title="Excluir cena">${icon('trash', 13)}</button>
        </div>
      </div>`;
    })
    .join('');

  const tracks = state?.tracks ?? [];
  const trackRows = tracks.length
    ? tracks
        .map(
          (track) => `<div class="track-row ${track.recording ? 'recording' : ''} ${track.armed ? 'armed' : ''} ${track.muted ? 'muted' : ''}" data-track="${track.index}">
            <span class="track-num">${track.index + 1}</span>
            <div class="track-name"><strong>${esc(track.name)}</strong><small>${track.layers} camada${track.layers === 1 ? '' : 's'}${track.hasAudio ? '' : ' · vazia'}${track.soloed ? ' · SOLO' : ''}</small></div>
            <div class="track-meter"><i data-track-peak="${track.index}"></i></div>
            <button class="track-mute ${track.muted ? 'on' : ''}" data-action="link-track-mute" data-index="${track.index}" title="Mudo">M</button>
            <button class="track-rec ${track.recording ? 'on' : ''} ${track.armed ? 'armed' : ''}" data-action="link-record" data-index="${track.index}" title="Gravar nesta faixa">
              ${track.recording ? icon('stop', 13) : icon('record', 13)}<span>${track.recording ? 'GRAVANDO' : track.armed ? 'ARMADO' : 'GRAVAR'}</span>
            </button>
          </div>`,
        )
        .join('')
    : `<div class="link-offline">${icon('linkOff', 28)}<div><strong>LoopForge não conectado</strong><span>Abra o LoopForge para ver as 8 faixas e gravar o áudio do RigForge.</span></div><button class="btn primary small" data-action="live-open">ABRIR LOOPFORGE</button></div>`;

  const linkClass = status.streaming ? 'live' : status.appConnected ? 'ready' : status.reachable ? 'idle' : 'off';
  const linkLabel = status.streaming ? 'TRANSMITINDO ÁUDIO' : status.appConnected ? 'CONECTADO' : status.reachable ? 'PONTE SEM APP' : 'DESCONECTADO';

  const html = `<div class="live-layout">
    <section class="panel live-hero">
      <div class="live-top">
        <div class="live-title">
          <div class="eyebrow">CENA ATUAL</div>
          <h1>${esc(current?.name ?? 'SEM CENA')}</h1>
          <p>${esc(app.store.patch(current?.patchId)?.name ?? app.currentPatch?.name ?? '—')} · oitava ${current?.octave ?? app.settings.octave} · ${esc(app.settings.scale === 'chromatic' ? 'Cromática' : app.settings.scale)}</p>
        </div>
        <div class="live-bpm">
          <span>BPM</span>
          <strong data-link-bpm>${Math.round(app.bpm)}</strong>
          <div class="bpm-controls">
            <button class="icon-btn" data-action="link-bpm" data-delta="-1" aria-label="BPM anterior">−</button>
            <button class="icon-btn" data-action="link-bpm" data-delta="1" aria-label="BPM seguinte">+</button>
            <button class="btn ghost tiny" data-action="link-tap">TAP</button>
          </div>
        </div>
        <div class="live-master">
          <div class="master-label"><span>MASTER RIGFORGE</span><span data-master-db>-∞ dB</span></div>
          <input type="range" min="0" max="1" step="0.01" value="${app.settings.masterVolume}" data-setting="masterVolume" data-format="pct" style="--fill:${app.settings.masterVolume * 100}%">
          <div class="master-meter"><i data-meter></i></div>
        </div>
        <button class="panic-big" data-action="panic">${icon('power', 22)}<span>PÂNICO</span></button>
      </div>

      <div class="scene-grid">${sceneCards || '<p class="muted">Nenhuma cena. Crie uma abaixo.</p>'}</div>
      <div class="scene-actions">
        <button class="btn ghost small" data-action="scene-prev">${icon('prev', 14)} CENA ANTERIOR</button>
        <button class="btn ghost small" data-action="scene-next">PRÓXIMA ${icon('next', 14)}</button>
        <button class="btn ghost small" data-action="scene-save">${icon('save', 14)} SALVAR CENA ATUAL</button>
        <button class="btn primary small" data-action="scene-new">${icon('plus', 14)} NOVA CENA</button>
      </div>
    </section>

    <section class="panel live-link">
      <div class="panel-head">
        <div><div class="eyebrow">LOOPFORGE · 8 FAIXAS</div><h2>MESA DE LOOPS</h2></div>
        <span class="status-pill ${linkClass}"><span class="dot"></span>${linkLabel}</span>
      </div>
      <div class="transport-row">
        <button class="transport-play" data-action="link-play">
          ${state?.playing ? icon('stop', 20) : icon('play', 20)}
          <span>${state?.playing ? 'PARAR' : 'TOCAR'}</span>
        </button>
        <div class="transport-pos">
          <span class="pos-bar">${state ? `C${state.position.bar + 1}` : 'C—'}</span>
          <span class="pos-beat">${state ? `${state.position.beat + 1}/${state.beatsPerBar}` : '—'}</span>
          <div class="pos-dots">${Array.from({ length: state?.beatsPerBar ?? 4 }, (_, i) => `<i class="${state && state.position.beat === i ? 'on' : ''}"></i>`).join('')}</div>
        </div>
        <div class="transport-meta">
          <span>${state ? `${state.loopBars} compassos` : '—'} · ${state?.quantize ?? '—'}</span>
          <span>${status.streaming ? `${Math.round(status.bytesPerSecond / 1024)} KB/s` : 'sem áudio'}</span>
        </div>
        <button class="btn ghost small" data-action="link-metronome">METRÔNOMO ${state?.metronome ? 'ON' : 'OFF'}</button>
      </div>
      <div class="track-list">${trackRows}</div>
      <div class="live-link-actions">
        <button class="btn primary" data-action="stage-mode">${icon('expand', 17)} MODO PALCO</button>
        <button class="btn ghost" data-action="live-open">${icon('link', 16)} ABRIR LOOPFORGE</button>
        <span class="hint">O RigForge envia áudio estéreo para a entrada do LoopForge. Grave nas faixas como se fosse um microfone.</span>
      </div>
    </section>

    <aside class="panel live-side">
      <div class="panel-head tight"><div><div class="eyebrow">AGORA</div><h2>PATCH ATUAL</h2></div></div>
      <button class="live-patch" data-action="patch-modal">
        <span class="patch-code-big small"><small>PATCH</small><strong>${esc(app.currentPatch?.code ?? '---')}</strong></span>
        <span><strong>${esc(app.currentPatch?.name ?? '—')}</strong><small>${esc(app.currentPatch?.description ?? '')}</small></span>
      </button>
      <div class="live-patch-nav">
        <button class="btn ghost small" data-action="patch-step" data-delta="-1">${icon('prev', 14)} ANTERIOR</button>
        <button class="btn ghost small" data-action="patch-step" data-delta="1">PRÓXIMO ${icon('next', 14)}</button>
      </div>
      <div class="live-quick-grid">
        <div class="quick-tile"><span>OITAVA</span><strong>${app.settings.octave}</strong><div class="stepper small"><button data-action="octave" data-delta="-1">−</button><button data-action="octave" data-delta="1">+</button></div></div>
        <div class="quick-tile"><span>ESCALA</span><strong>${esc(app.settings.scale === 'chromatic' ? 'CROM' : app.settings.scale.toUpperCase())}</strong></div>
        <div class="quick-tile"><span>ACORDE</span><strong>${esc(app.settings.chord.toUpperCase())}</strong></div>
        <div class="quick-tile"><span>ARP</span><strong>${app.settings.arp.enabled ? `ON 1/${app.settings.arp.rate}` : 'OFF'}</strong></div>
      </div>
      <div class="quick-actions">
        <button class="toggle-pill ${app.performance?.hold ? 'on' : ''}" data-action="hold">HOLD</button>
        <button class="toggle-pill ${app.settings.linkStream ? 'on' : ''}" data-action="link-stream">TRANSMITIR</button>
        <button class="toggle-pill ${app.settings.gamepadEnabled ? 'on' : ''}" data-action="toggle-gamepad">GAMEPAD</button>
      </div>
      <button class="btn ghost small" data-action="settings">${icon('settings', 15)} AJUSTES DO PALCO</button>
      <p class="hint">${status.lastError ? esc(status.lastError) : 'Tudo pronto. Use [ESC] para silenciar imediatamente.'}</p>
    </aside>
  </div>`;

  return {
    html,
    mount(root) {
      const controller = new AbortController();
      const trackMeters = Array.from(root.querySelectorAll<HTMLElement>('[data-track-peak]'));
      const masterDb = root.querySelector<HTMLElement>('[data-master-db]');
      this.tick = () => {
        const status = app.link.status;
        const bpm = root.querySelector<HTMLElement>('[data-link-bpm]');
        if (bpm) bpm.textContent = String(Math.round(app.bpm));
        const state = status.state;
        if (state) {
          for (const meter of trackMeters) {
            const index = Number(meter.dataset.trackPeak);
            const track = state.tracks.find((item) => item.index === index);
            meter.style.width = `${Math.min(100, (track?.peak ?? 0) * 140)}%`;
          }
          const dotRow = root.querySelectorAll<HTMLElement>('.pos-dots i');
          dotRow.forEach((dot, index) => dot.classList.toggle('on', state.position.beat === index));
          const posBar = root.querySelector<HTMLElement>('.pos-bar');
          if (posBar) posBar.textContent = `C${state.position.bar + 1}`;
        }
        if (masterDb) {
          const db = 20 * Math.log10(Math.max(0.00001, app.settings.masterVolume));
          masterDb.textContent = Number.isFinite(db) ? `${db.toFixed(1)} dB` : '-∞ dB';
        }
        const liveScenes = root.querySelectorAll<HTMLElement>('.scene-card');
        liveScenes.forEach((card) => card.classList.toggle('active', card.dataset.scene === app.store.activeSceneId));
      };
      this.destroy = () => controller.abort();
    },
  };
}
