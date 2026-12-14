import type { RigApp } from '../app';
import { CATEGORY_LABELS } from '../core/presets';
import { esc, icon } from './kit';

export function patchModalHtml(app: RigApp): string {
  const digits = app.patchDigits;
  const matched = digits.length ? app.store.patch(digits) : null;
  const current = app.currentPatch;
  const query = app.patchModalSearch.trim().toLowerCase();
  const patches = app.store
    .allPatches()
    .filter((patch) => !query || `${patch.code} ${patch.name} ${CATEGORY_LABELS[patch.category]}`.toLowerCase().includes(query))
    .sort((a, b) => a.code.localeCompare(b.code));

  const candidate = digits.length
    ? matched
      ? `<div class="keypad-match found"><strong>${esc(matched.name)}</strong><span>${esc(CATEGORY_LABELS[matched.category])}</span></div>`
      : `<div class="keypad-match"><strong>CÓDIGO ${esc(digits.padEnd(3, '·'))}</strong><span>${digits.length < 3 ? 'continue digitando' : 'não existe'}</span></div>`
    : `<div class="keypad-match"><strong>${esc(current?.code ?? '---')}</strong><span>${esc(current?.name ?? 'patch atual')}</span></div>`;

  return `<div class="modal-backdrop" data-modal-backdrop>
    <div class="modal patch-modal" role="dialog" aria-label="Selecionar patch">
      <div class="modal-head">
        <div><div class="eyebrow">SELEÇÃO RÁPIDA</div><h2>PATCH POR CÓDIGO</h2></div>
        <button class="icon-btn" data-action="modal-close" aria-label="Fechar">${icon('close', 18)}</button>
      </div>
      <div class="patch-modal-grid">
        <div class="keypad-side">
          ${candidate}
          <div class="keypad-display"><span>${digits || '···'}</span></div>
          <div class="keypad">
            ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((digit) => `<button data-action="keypad" data-digit="${digit}">${digit}</button>`).join('')}
            <button class="keypad-fn" data-action="keypad-clear">LIMPAR</button>
            <button data-action="keypad" data-digit="0">0</button>
            <button class="keypad-enter" data-action="keypad-enter" ${digits.length !== 3 ? 'disabled' : ''}>${icon('check', 18)}</button>
          </div>
          <p class="hint">Digite 3 números e confirme. O código aparece no topo do RigForge.</p>
        </div>
        <div class="patch-browser-side">
          <label class="search-box">${icon('search', 16)}<input type="search" placeholder="Filtrar patches…" value="${esc(app.patchModalSearch)}" data-patch-modal-search></label>
          <div class="patch-modal-list">
            ${patches
              .map(
                (patch) => `<button class="patch-modal-row ${patch.id === current?.id ? 'current' : ''}" data-action="patch-load" data-id="${esc(patch.id)}">
                  <span class="pm-code">${esc(patch.code)}</span>
                  <span class="pm-name">${esc(patch.name)}</span>
                  <span class="pm-cat">${esc(CATEGORY_LABELS[patch.category])}</span>
                  ${patch.id === current?.id ? icon('check', 15) : ''}
                </button>`,
              )
              .join('')}
          </div>
        </div>
      </div>
    </div>
  </div>`;
}

function toggleSetting(label: string, key: string, value: boolean, hint = '') {
  return `<button class="setting-toggle ${value ? 'on' : ''}" data-action="setting-toggle" data-key="${key}" title="${esc(hint)}">
    <span class="toggle-track"><i></i></span>
    <span class="setting-toggle-label"><strong>${esc(label)}</strong>${hint ? `<small>${esc(hint)}</small>` : ''}</span>
  </button>`;
}

export function settingsModalHtml(app: RigApp): string {
  const settings = app.settings;
  const status = app.link.status;
  return `<div class="modal-backdrop" data-modal-backdrop>
    <div class="modal settings-modal" role="dialog" aria-label="Ajustes">
      <div class="modal-head">
        <div><div class="eyebrow">RIGFORGE</div><h2>AJUSTES</h2></div>
        <button class="icon-btn" data-action="modal-close" aria-label="Fechar">${icon('close', 18)}</button>
      </div>
      <div class="settings-scroll">
        <section class="settings-section">
          <h3>${icon('wave', 17)} ÁUDIO</h3>
          <label class="setting-range"><span>Volume master</span><input type="range" min="0" max="1" step="0.01" value="${settings.masterVolume}" data-setting="masterVolume" data-format="pct" style="--fill:${settings.masterVolume * 100}%"><output data-output="setting-master">${Math.round(settings.masterVolume * 100)}%</output></label>
          <label class="setting-range"><span>Velocidade das teclas</span><input type="range" min="0.05" max="1" step="0.01" value="${settings.velocity}" data-setting="velocity" data-format="pct" style="--fill:${settings.velocity * 100}%"><output data-output="setting-velocity">${Math.round(settings.velocity * 100)}%</output></label>
          <label class="setting-range"><span>Espaço / reverb</span><input type="range" min="0" max="2" step="0.01" value="${settings.reverb}" data-setting="reverb" data-format="x" style="--fill:${(settings.reverb / 2) * 100}%"><output data-output="setting-reverb">${settings.reverb.toFixed(2)}×</output></label>
          <label class="setting-range"><span>Delay</span><input type="range" min="0" max="2" step="0.01" value="${settings.delay}" data-setting="delay" data-format="x" style="--fill:${(settings.delay / 2) * 100}%"><output data-output="setting-delay">${settings.delay.toFixed(2)}×</output></label>
          <div class="setting-info"><span>Taxa de amostragem</span><b>${(app.audio.sampleRate / 1000).toFixed(1)} kHz</b></div>
        </section>

        <section class="settings-section">
          <h3>${icon('link', 17)} LOOPFORGE</h3>
          ${toggleSetting('Link ativo', 'linkEnabled', settings.linkEnabled, 'Conectar automaticamente à ponte local')}
          ${toggleSetting('Transmitir áudio', 'linkStream', settings.linkStream, 'Enviar o master do RigForge para gravar no LoopForge')}
          ${toggleSetting('Monitorar RigForge', 'linkMonitor', settings.linkMonitor, 'Ouvir o instrumento nas caixas deste computador')}
          <div class="setting-info"><span>Status do link</span><b class="${status.appConnected ? 'ok' : ''}">${status.streaming ? 'Transmitindo' : status.appConnected ? 'Conectado' : status.reachable ? 'Ponte local, app fechado' : 'Desconectado'}</b></div>
          <div class="setting-info"><span>Versão da ponte</span><b>${esc(status.version ?? '—')}</b></div>
          <div class="setting-info"><span>Tráfego de áudio</span><b>${status.bytesPerSecond ? `${Math.round(status.bytesPerSecond / 1024)} KB/s` : 'parado'}</b></div>
          <p class="hint">Abra o LoopForge em <code>http://127.0.0.1:4700</code> e mantenha a janela aberta. O áudio entra na mesma via do microfone.</p>
          <button class="btn ghost small" data-action="live-open">${icon('folder', 15)} Abrir LoopForge</button>
        </section>

        <section class="settings-section">
          <h3>${icon('settings', 17)} INTERFACE</h3>
          ${toggleSetting('Alto contraste', 'highContrast', settings.highContrast, 'Cores mais fortes para palco e luz baixa')}
          ${toggleSetting('Mostrar nomes nas teclas', 'showKeyLabels', settings.showKeyLabels, 'Notas e atalhos no teclado')}
          ${toggleSetting('Tocar com clique', 'clickToPlay', settings.clickToPlay, 'Piano e pads respondem ao mouse')}
          ${toggleSetting('Sempre no topo', 'alwaysOnTop', settings.alwaysOnTop, 'Janela fica acima das outras')}
          ${toggleSetting('Gamepad / controle', 'gamepadEnabled', settings.gamepadEnabled, 'Ler controles USB e Bluetooth')}
        </section>

        <section class="settings-section">
          <h3>${icon('gamepad', 17)} CONTROLADORES</h3>
          <div class="setting-info"><span>Canal MIDI</span><select data-setting="midiChannel">
            <option value="0" ${settings.midiChannel === 0 ? 'selected' : ''}>Todos</option>
            ${Array.from({ length: 16 }, (_, i) => `<option value="${i + 1}" ${settings.midiChannel === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}
          </select></div>
          <div class="setting-info"><span>Dispositivos MIDI</span><b>${app.midiDevices.length}</b></div>
          <div class="setting-info"><span>Gamepad</span><b>${esc(app.gamepadName ?? 'nenhum')}</b></div>
          <button class="btn ghost small" data-action="midi-detect">${icon('usb', 15)} Detectar MIDI</button>
        </section>

        <section class="settings-section">
          <h3>${icon('folder', 17)} DADOS & SOBRE</h3>
          <div class="setting-info"><span>Versão do RigForge</span><b>${esc(app.version)}</b></div>
          <div class="setting-info"><span>Plataforma</span><b>${esc(app.platform)}</b></div>
          <div class="setting-actions">
            <button class="btn ghost small" data-action="export-config">EXPORTAR AJUSTES</button>
            <button class="btn ghost small" data-action="reset-all">RESTAURAR PADRÕES</button>
          </div>
          <p class="hint">Samples importados e patches salvos ficam neste computador. Nada é enviado para a internet.</p>
        </section>
      </div>
    </div>
  </div>`;
}

export function helpModalHtml(_app: RigApp): string {
  return `<div class="modal-backdrop" data-modal-backdrop>
    <div class="modal help-modal" role="dialog" aria-label="Ajuda">
      <div class="modal-head">
        <div><div class="eyebrow">GUIA RÁPIDO</div><h2>COMO USAR O RIGFORGE</h2></div>
        <button class="icon-btn" data-action="modal-close" aria-label="Fechar">${icon('close', 18)}</button>
      </div>
      <div class="help-scroll">
        <section>
          <h3>${icon('play', 17)} Ligar o som</h3>
          <p>O áudio só liga depois de clicar em <b>LIGAR RIGFORGE</b>. Isso é uma regra dos navegadores para proteger a audição. Se a página recarregar, clique de novo.</p>
        </section>
        <section>
          <h3>${icon('map', 17)} Teclas do computador</h3>
          <p><kbd>Z</kbd> <kbd>S</kbd> <kbd>X</kbd> <kbd>D</kbd>… tocam a primeira oitava. <kbd>Q</kbd> <kbd>2</kbd> <kbd>W</kbd> <kbd>3</kbd>… tocam a segunda. <kbd>←</kbd>/<kbd>→</kbd> mudam a oitava, <kbd>↑</kbd>/<kbd>↓</kbd> trocam de patch, <kbd>Espaço</kbd> liga o hold e <kbd>Esc</kbd> silencia tudo.</p>
        </section>
        <section>
          <h3>${icon('pads', 17)} Kits e samples</h3>
          <p>Na tela <b>PADS</b>, clique num pad para ouvir e editar volume, filtro, tune, envelope e pan. Arraste um WAV/MP3 sobre o pad para trocar a amostra. Na tela <b>BANCO</b> você importa arquivos, grava pelo microfone e atribui ao pad ou à zona do sampler.</p>
        </section>
        <section>
          <h3>${icon('link', 17)} Ligar ao LoopForge</h3>
          <p>Abra o LoopForge primeiro e mantenha a janela aberta. O RigForge conecta sozinho em <code>127.0.0.1:4700</code>. O áudio estéreo do RigForge entra na via de gravação do LoopForge. No <b>PALCO</b>, toque, ajuste BPM e grave as 8 faixas sem sair da tela.</p>
        </section>
        <section>
          <h3>${icon('bolt', 17)} Treino estilo Guitar Hero</h3>
          <p>Na tela <b>TREINO</b>, importe uma música (e a letra, se quiser), analise e monte a pista. As notas descem em 5 pistas nas teclas <kbd>D</kbd> <kbd>F</kbd> <kbd>G</kbd> <kbd>J</kbd> <kbd>K</kbd>; a letra aparece para cantar junto e o treinador comenta a performance. Use o modo ensaio (50%/75%) para desacelerar sem mudar o tom. Na aba <b>Aprender</b> dá para gerar músicas novas e fazer lições curtas.</p>
        </section>
        <section>
          <h3>${icon('bolt', 17)} Dicas de palco</h3>
          <p>Use <b>Hold</b> para segurar acordes, o <b>arpejador</b> para criar movimento e as <b>cenas</b> para trocar patch, escala e oitava com um toque. O modo <b>PALCO</b> abre as duas janelas lado a lado e deixa os controles grandes.</p>
        </section>
        <section>
          <h3>${icon('help', 17)} Problemas comuns</h3>
          <p><b>Sem som:</b> confira o volume master, a saída do Windows e se o botão LIGAR foi pressionado. <b>Sem link:</b> abra o LoopForge e veja se a porta 4700 está ativa. <b>MIDI não aparece:</b> conecte o cabo antes de abrir o app e use “Detectar”.</p>
        </section>
      </div>
    </div>
  </div>`;
}

export function promptModalHtml(title: string, message: string, value: string, confirmLabel: string, danger = false): string {
  return `<div class="modal-backdrop" data-modal-backdrop>
    <div class="modal prompt-modal" role="dialog" aria-label="${esc(title)}">
      <div class="modal-head">
        <div><div class="eyebrow">RIGFORGE</div><h2>${esc(title)}</h2></div>
        <button class="icon-btn" data-action="modal-close" aria-label="Fechar">${icon('close', 18)}</button>
      </div>
      <form data-prompt-form>
        ${message ? `<p class="prompt-message">${esc(message)}</p>` : ''}
        <input class="prompt-input" type="text" maxlength="80" value="${esc(value)}" data-prompt-input autocomplete="off">
        <div class="prompt-actions">
          <button type="button" class="btn ghost" data-action="modal-close">CANCELAR</button>
          <button type="submit" class="btn ${danger ? 'danger' : 'primary'}">${esc(confirmLabel)}</button>
        </div>
      </form>
    </div>
  </div>`;
}
