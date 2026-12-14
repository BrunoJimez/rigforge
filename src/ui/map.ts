import type { RigApp } from '../app';
import { KEY_ROWS } from '../core/keyboard';
import { noteName, noteNameNoOctave } from '../util';
import { esc, icon } from './kit';
import type { ViewInstance } from './types';

const ACTION_LABELS: Record<string, string> = {
  pad1: 'Nota 1',
  pad2: 'Nota 2',
  pad3: 'Nota 3',
  pad4: 'Nota 4',
  octaveDown: 'Oitava −',
  octaveUp: 'Oitava +',
  scenePrev: 'Cena anterior',
  sceneNext: 'Próxima cena',
  panic: 'Pânico',
  linkPlay: 'Play/Stop no LoopForge',
  macro1: 'Macro 1 (eixo)',
  macro2: 'Macro 2 (eixo)',
  pitch: 'Pitch bend (eixo)',
  mod: 'Modulação (eixo)',
};

function bindingLabel(binding: string) {
  if (binding.startsWith('button:')) return `BOTÃO ${Number(binding.slice(7)) + 1}`;
  if (binding.startsWith('axis:')) return `EIXO ${binding.slice(5).replace('+', ' +').replace('-', ' −')}`;
  return binding.toUpperCase();
}

export function createMapView(app: RigApp): ViewInstance {
  const base = app.keyBase();
  const isDrums = app.currentPatch?.config.engine === 'drums';
  const midiDevices = app.midiDevices;
  const gamepadName = app.gamepadName;

  const keyRows = KEY_ROWS.map(
    (row, rowIndex) => `<div class="keymap-row ${rowIndex === 0 ? 'lower' : 'upper'}">
      ${row
        .map((key) => {
          const midi = base + key.offset;
          const black = [1, 3, 6, 8, 10].includes(midi % 12);
          return `<div class="keymap-key ${black ? 'black' : 'white'}" data-offset="${key.offset}">
            <span class="keycap">${esc(key.label)}</span>
            <span class="keymap-note">${noteNameNoOctave(midi)}</span>
            <span class="keymap-oct">${noteName(midi)}</span>
          </div>`;
        })
        .join('')}
    </div>`,
  ).join('');

  const primaryActions = ['pad1', 'pad2', 'pad3', 'pad4', 'octaveDown', 'octaveUp', 'scenePrev', 'sceneNext', 'panic', 'linkPlay'];
  const gamepadRows = primaryActions
    .map((action) => {
      const binding = app.gamepad.mapping[action] || '';
      const learning = app.gamepadLearning === action;
      return `<div class="map-row">
        <span class="map-action">${esc(ACTION_LABELS[action] ?? action)}</span>
        <span class="map-binding ${learning ? 'learning' : ''}">${learning ? 'APERTE…' : esc(bindingLabel(binding))}</span>
        <button class="btn ghost tiny" data-action="gamepad-learn" data-key="${action}">${learning ? 'CANCELAR' : 'APRENDER'}</button>
      </div>`;
    })
    .join('');

  const midiRows = midiDevices.length
    ? midiDevices
        .map(
          (device) => `<div class="device-row">
            <span class="device-dot on"></span>
            <div><strong>${esc(device.name)}</strong><small>${esc(device.manufacturer || 'Controlador MIDI')}</small></div>
            <span class="badge">CONECTADO</span>
          </div>`,
        )
        .join('')
    : `<div class="device-row empty">
        <span class="device-dot"></span>
        <div><strong>Nenhum controlador MIDI</strong><small>Conecte via USB e aperte “Detectar”.</small></div>
      </div>`;

  const html = `<div class="map-layout">
    <section class="panel map-keyboard">
      <div class="panel-head">
        <div><div class="eyebrow">TECLADO DO COMPUTADOR</div><h2>MAPA DE TECLAS</h2></div>
        <span class="badge">${isDrums ? 'MODO BATERIA · BASE 36' : `BASE ${noteName(base)}`}</span>
      </div>
      <div class="keymap">${keyRows}</div>
      <p class="hint">As teclas são posicionais: o mesmo desenho vale em teclados ABNT2 e US. <b>Shift</b> toca com velocidade máxima. Setas mudam oitava e patch.</p>
      <div class="shortcut-grid">
        <div><kbd>←</kbd><kbd>→</kbd><span>Oitava</span></div>
        <div><kbd>↑</kbd><kbd>↓</kbd><span>Patch</span></div>
        <div><kbd>Espaço</kbd><span>Hold</span></div>
        <div><kbd>Esc</kbd><span>Pânico</span></div>
        <div><kbd>F1</kbd>–<kbd>F5</kbd><span>Telas</span></div>
        <div><kbd>F9</kbd><span>Ajustes</span></div>
      </div>
    </section>

    <section class="panel map-gamepad">
      <div class="panel-head">
        <div><div class="eyebrow">CONTROLE</div><h2>GAMEPAD / CONTROLE PS</h2></div>
        <span class="status-pill ${gamepadName ? 'live' : 'off'}"><span class="dot"></span>${gamepadName ? 'CONECTADO' : 'SEM CONTROLE'}</span>
      </div>
      <div class="gamepad-device">
        ${icon('gamepad', 28)}
        <div><strong>${esc(gamepadName || 'Aperte um botão do controle')}</strong><small>${gamepadName ? 'Reconhecido pelo navegador' : 'USB ou Bluetooth'}</small></div>
        <button class="btn ghost small" data-action="gamepad-refresh">RECONECTAR</button>
      </div>
      <div class="map-list">${gamepadRows}</div>
      <p class="hint">Gatilhos 1–4 tocam graus da escala (ou pads no modo bateria). Eixos podem ser aprendidos também.</p>
    </section>

    <section class="panel map-midi">
      <div class="panel-head">
        <div><div class="eyebrow">USB / BLUETOOTH</div><h2>ENTRADA MIDI</h2></div>
        <div class="kit-nav">
          <label class="field compact inline"><span>CANAL</span><select data-setting="midiChannel">
            <option value="0" ${app.settings.midiChannel === 0 ? 'selected' : ''}>TODOS</option>
            ${Array.from({ length: 16 }, (_, i) => `<option value="${i + 1}" ${app.settings.midiChannel === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}
          </select></label>
          <button class="btn ghost small" data-action="midi-detect">${icon('usb', 15)} DETECTAR</button>
        </div>
      </div>
      <div class="midi-devices">${midiRows}</div>
      <div class="midi-monitor">
        <span>ÚLTIMO EVENTO</span>
        <code data-midi-last>${esc(app.midiLast || 'aguardando…')}</code>
      </div>
      <p class="hint">Pitch bend, modulação (CC1), sustain (CC64) e notas são aplicados ao patch atual. Program change troca de patch pelo número.</p>
    </section>

    <section class="panel map-tips">
      <div class="panel-head tight"><div><div class="eyebrow">FLUXO</div><h2>COMO TOCAR</h2></div></div>
      <ol class="tips-list">
        <li><b>1</b><span>Escolha um patch no banco ou use as setas ↑ ↓.</span></li>
        <li><b>2</b><span>Ajuste escala, acorde e arpejador na tela Tocar.</span></li>
        <li><b>3</b><span>Grave loops no LoopForge enquanto o RigForge transmite o áudio.</span></li>
        <li><b>4</b><span>No Palco, troque cenas inteiras com um toque.</span></li>
      </ol>
    </section>
  </div>`;

  return {
    html,
    mount(root) {
      const controller = new AbortController();
      const keyEls = Array.from(root.querySelectorAll<HTMLElement>('.keymap-key[data-offset]'));
      const last = new Map<HTMLElement, boolean>();
      this.tick = () => {
        if (!app.performance) return;
        const notes = app.performance.notes();
        for (const el of keyEls) {
          const on = notes.has(base + Number(el.dataset.offset));
          if (last.get(el) === on) continue;
          last.set(el, on);
          el.classList.toggle('active', on);
        }
        const monitor = root.querySelector<HTMLElement>('[data-midi-last]');
        if (monitor && app.midiLast) monitor.textContent = app.midiLast;
      };
      this.destroy = () => controller.abort();
      const baseNode = root.querySelector('.keymap');
      baseNode?.addEventListener('pointerdown', (event) => {
        const key = (event.target as HTMLElement).closest<HTMLElement>('.keymap-key[data-offset]');
        if (!key) return;
        app.performance?.noteOn(base + Number(key.dataset.offset), app.settings.velocity, 'mouse');
      });
      window.addEventListener(
        'pointerup',
        () => {
          for (const note of app.performance?.notes() ?? []) {
            if (!app.qwertyDown.has(note)) app.performance?.noteOff(note, 'mouse');
          }
        },
        { signal: controller.signal },
      );
    },
  };
}
