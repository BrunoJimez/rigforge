import type { RigApp } from '../app';
import { FACTORY_PATCHES } from '../core/presets';
import { analyzeSong, type LyricLine, type SectionInfo, type SongAnalysis } from '../core/song-analysis';
import { generateSong, LEARN_GENRES, type GeneratedSong, type LearnGenre } from '../core/song-gen';
import {
  buildChart,
  buildLessonChart,
  LANE_CODES,
  LANE_KEYS,
  noteTag,
  type TrainerChart,
  type TrainerDifficulty,
  type TrainerMode,
} from '../core/trainer-chart';
import { clamp, downloadBlob, escapeHtml, formatTime, isEditableTarget } from '../util';
import { icon } from './kit';
import type { ViewInstance } from './types';

type Tab = 'import' | 'play' | 'learn';
type Phase = 'idle' | 'ready' | 'playing' | 'paused' | 'finished';

interface SongLoad {
  title: string;
  subtitle: string;
  buffer: AudioBuffer | null;
  chart: TrainerChart;
  lyrics: LyricLine[];
  sections: SectionInfo[];
  analysis?: SongAnalysis;
  source: 'import' | 'generated' | 'lesson';
}

interface BackingPlayback {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

const LANE_COLORS = ['#c6ff3d', '#ffd23f', '#58e6ff', '#b78cff', '#ff77c8'];
const JUDGE_WINDOW = 0.18;
const APPROACH = 2.3;
const HIT_LABEL: Record<string, string> = { PERFEITO: '#c6ff3d', ÓTIMO: '#58e6ff', BOM: '#ffd23f', OK: '#ff9c3f' };

function formatDelta(seconds: number) {
  const sign = seconds < 0 ? '-' : '';
  return `${sign}${Math.abs(seconds).toFixed(2)}s`;
}

export class TrainerView implements ViewInstance {
  html: string;
  private app!: RigApp;
  private root!: HTMLElement;
  private tab: Tab = 'import';
  private phase: Phase = 'idle';

  // Import state
  private audioFile: File | null = null;
  private audioBuffer: AudioBuffer | null = null;
  private lyricsText = '';
  private analysis: SongAnalysis | null = null;
  private analyzing = false;

  // Play state
  private song: SongLoad | null = null;
  private mode: TrainerMode = 'melody';
  private difficulty: TrainerDifficulty = 'medium';
  private speed = 1;
  private backingVolume = 0.42;
  private voiceOn = false;
  private backing: BackingPlayback | null = null;
  private startAt = 0;
  private offset = 0;
  private pauseTime = 0;
  private metronomeTimer: number | null = null;
  private missPointer = 0;
  private score = 0;
  private combo = 0;
  private maxCombo = 0;
  private hits = 0;
  private misses = 0;
  private judgmentCount = 0;
  private judgmentScore = 0;
  private counts = { PERFEITO: 0, ÓTIMO: 0, BOM: 0, OK: 0 };
  private effects: { lane: number; at: number; judgment: string }[] = [];
  private laneFlash = [0, 0, 0, 0, 0];
  private lastHud = 0;
  private lastLyric = '';
  private lastSection = '';
  private lastNext = '';
  private coachMessages: { text: string; tone: string }[] = [];
  private missStreak = 0;
  private laneMisses = [0, 0, 0, 0, 0];
  private lastCoachAt = 0;
  private lastSpeakAt = 0;

  constructor() {
    this.html = `
      <div class="trainer-shell">
        <div class="view-head trainer-head">
          <div>
            <div class="eyebrow">Engenharia reversa musical</div>
            <h2>Guitar Hero: reproduza, cante e aprenda.</h2>
            <p>Importe uma música, destrinche o padrão e toque junto com a letra na frente. O treinador acompanha você como uma dupla de estúdio.</p>
          </div>
          <div class="head-actions tr-tabs">
            <button class="btn sm ghost active" data-tr="tab" data-tab="import">${icon('upload', 13)} IMPORTAR</button>
            <button class="btn sm ghost" data-tr="tab" data-tab="play">${icon('play', 13)} TOCAR</button>
            <button class="btn sm primary" data-tr="tab" data-tab="learn">${icon('bolt', 13)} APRENDER</button>
          </div>
        </div>

        <section class="tr-pane" data-pane="import">
          <div class="tr-import-grid">
            <div class="panel tr-drop" id="tr-drop">
              <div class="tr-drop-icon">${icon('wave', 30)}</div>
              <strong>Solte um arquivo de áudio aqui</strong>
              <span>WAV, MP3, OGG ou M4A · a música fica só no seu computador</span>
              <button class="btn primary" data-tr="pick-audio">${icon('upload', 14)} ESCOLHER ARQUIVO</button>
              <input type="file" id="tr-audio" accept="audio/*,.wav,.mp3,.ogg,.m4a" hidden />
              <div class="tr-file" id="tr-audio-info">Nenhum arquivo carregado</div>
            </div>
            <div class="panel tr-lyrics-box">
              <div class="panel-head tight"><h2>LETRA (OPCIONAL)</h2><span class="badge subtle">.lrc ou .txt</span></div>
              <p class="hint">Cole a letra ou importe um arquivo. Se for LRC, os tempos são respeitados; texto puro é distribuído pela música.</p>
              <textarea id="tr-lyrics-text" class="prompt-input tr-lyrics-input" placeholder="Cole a letra aqui…"></textarea>
              <div class="tr-lyrics-actions">
                <button class="btn sm ghost" data-tr="pick-lyrics">${icon('folder', 12)} IMPORTAR LETRA</button>
                <input type="file" id="tr-lyrics-file" accept=".txt,.lrc,text/plain" hidden />
                <span class="hint" id="tr-lyrics-info">Nenhuma letra</span>
              </div>
            </div>
          </div>

          <div class="panel tr-analysis" id="tr-analysis">
            <div class="empty-state">
              ${icon('search', 34)}
              <h3>Ainda sem análise</h3>
              <p>Carregue um áudio para eu encontrar o pulso, a tonalidade, os acordes, as seções, a melodia e a bateria.</p>
              <button class="btn primary" data-tr="analyze" disabled id="tr-analyze">${icon('bolt', 14)} ANALISAR MÚSICA</button>
            </div>
          </div>
          <div class="tr-progress hidden" id="tr-progress"><i id="tr-progress-fill"></i><span id="tr-progress-label">Preparando…</span></div>
        </section>

        <section class="tr-pane hidden" data-pane="play">
          <div class="panel tr-play-empty" id="tr-play-empty">
            <div class="empty-state">
              ${icon('play', 34)}
              <h3>Nada para tocar ainda</h3>
              <p>Importe uma música na aba Importar ou gere uma na aba Aprender.</p>
              <button class="btn ghost" data-tr="tab" data-tab="import">IR PARA IMPORTAR</button>
            </div>
          </div>

          <div class="panel tr-ready hidden" id="tr-ready">
            <div class="tr-ready-head">
              <div>
                <div class="eyebrow">TREINO PRONTO</div>
                <h2 id="tr-ready-title">-</h2>
                <p id="tr-ready-sub" class="muted">-</p>
              </div>
              <div class="tr-ready-badge" id="tr-ready-badge">-</div>
            </div>
            <div class="tr-ready-meta" id="tr-ready-meta"></div>
            <div class="tr-ready-actions">
              <label class="field inline"><span>VELOCIDADE</span>
                <select id="tr-speed" class="select">
                  <option value="0.5">50% · ensaio</option>
                  <option value="0.75">75%</option>
                  <option value="1" selected>100%</option>
                </select>
              </label>
              <label class="field inline"><span>BASE</span><input id="tr-volume" type="range" min="0" max="1" step="0.01" value="0.42" /></label>
              <button class="toggle-pill" id="tr-voice"><span class="dot"></span>VOZ</button>
              <button class="btn primary" id="tr-start">${icon('play', 14)} COMEÇAR</button>
            </div>
          </div>

          <div class="tr-stage-wrap hidden" id="tr-stage-wrap">
            <div class="tr-stage">
              <div class="tr-highway"><canvas id="tr-canvas"></canvas><div class="tr-countdown hidden" id="tr-countdown">3</div></div>
              <aside class="tr-side">
                <div class="tr-hud">
                  <div><span>PONTOS</span><strong id="tr-score">0</strong></div>
                  <div><span>COMBO</span><strong id="tr-combo">x0</strong></div>
                  <div><span>PRECISÃO</span><strong id="tr-accuracy">100%</strong></div>
                </div>
                <div class="tr-progress-bar"><i id="tr-song-progress"></i></div>
                <div class="tr-lyric-box">
                  <div class="tr-lyric-label">LETRA</div>
                  <div class="tr-lyric-current" id="tr-lyric-current">-</div>
                  <div class="tr-lyric-next" id="tr-lyric-next"></div>
                </div>
                <div class="tr-next" id="tr-next"></div>
                <div class="tr-coach">
                  <div class="tr-coach-head"><span class="tr-coach-avatar">${icon('bolt', 14)}</span><div><strong>TREINADOR</strong><small>sua dupla de estúdio</small></div></div>
                  <div class="tr-coach-log" id="tr-coach-log"></div>
                  <button class="btn sm ghost" id="tr-hint">${icon('help', 12)} O QUE VEM AGORA?</button>
                </div>
              </aside>
            </div>
            <div class="tr-controls">
              <button class="btn" id="tr-pause">${icon('stop', 12)} PAUSAR</button>
              <button class="btn ghost" id="tr-restart">${icon('play', 12)} REINICIAR</button>
              <span class="hint" id="tr-jam-hint">Teclas: D F G J K · ou toque as notas no instrumento</span>
              <span class="tr-judgment" id="tr-judgment"></span>
            </div>
            <div class="tr-results hidden" id="tr-results"></div>
          </div>
        </section>

        <section class="tr-pane hidden" data-pane="learn">
          <div class="tr-learn-grid">
            <div class="panel tr-generator">
              <div class="panel-head tight"><h2>GERAR UMA MÚSICA</h2><span class="badge subtle">local</span></div>
              <div class="field-grid two">
                <div class="field"><span>GÊNERO</span><select class="select" id="tr-genre"></select></div>
                <div class="field"><span>DIFICULDADE</span>
                  <select class="select" id="tr-difficulty">
                    <option value="easy">Fácil</option>
                    <option value="medium" selected>Média</option>
                    <option value="hard">Difícil</option>
                  </select>
                </div>
              </div>
              <button class="btn primary" id="tr-generate">${icon('dice', 14)} GERAR MÚSICA E ABRIR</button>
              <div class="hint" id="tr-gen-status">Cada geração traz uma letra, seções e um mapa de teclas novos.</div>
            </div>
            <div class="panel tr-lessons">
              <div class="panel-head tight"><h2>LIÇÕES RÁPIDAS</h2><span class="badge subtle">${icon('bolt', 10)}</span></div>
              <div id="tr-lesson-list"></div>
            </div>
            <div class="panel tr-manual">
              <div class="panel-head tight"><h2>MANUAL DE BOLSO</h2></div>
              <ul class="tr-manual-list">
                <li><b>D F G J K</b><span>as cinco pistas do modo treino</span></li>
                <li><b>Setas ← →</b><span>mudam a oitava do teclado</span></li>
                <li><b>Espaço</b><span>hold no instrumento · pausa no treino</span></li>
                <li><b>F1–F6</b><span>trocam de tela · F9 ajustes</span></li>
                <li><b>PADS</b><span>bateria e edição de cada pad</span></li>
                <li><b>PALCO</b><span>link com o LoopForge e Modo Palco</span></li>
              </ul>
            </div>
          </div>
        </section>
      </div>
    `;
  }

  mount(root: HTMLElement, app: RigApp) {
    this.app = app;
    this.root = root;
    this.bind();
    this.app.qwerty?.setEnabled(false);
    window.addEventListener('keydown', this.onKeyDown);
    this.fillGenres();
    this.renderLessons();
    this.showTab('import');
    this.coachSay('Bem-vindo ao treino. Importe uma música ou gere uma agora.', 'info');
  }

  destroy() {
    this.stopPlayback();
    this.clearMetronome();
    window.removeEventListener('keydown', this.onKeyDown);
    this.app.qwerty?.setEnabled(true);
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  }

  tick() {
    if (this.phase !== 'playing') return;
    this.checkMisses();
    this.checkEnd();
    this.drawHighway();
    this.updateHud();
    this.updateLyrics();
    this.updateNextKeys();
  }

  /* --------------------------------------------------------------- binding */

  private bind() {
    this.root.querySelectorAll<HTMLElement>('[data-tr="tab"]').forEach((el) => {
      el.addEventListener('click', () => this.showTab(el.dataset.tab as Tab));
    });
    this.root.querySelector<HTMLInputElement>('#tr-audio')!.addEventListener('change', (event) => {
      const file = (event.target as HTMLInputElement).files?.[0];
      if (file) void this.loadAudioFile(file);
    });
    this.root.querySelector<HTMLInputElement>('#tr-lyrics-file')!.addEventListener('change', async (event) => {
      const file = (event.target as HTMLInputElement).files?.[0];
      if (!file) return;
      this.lyricsText = await file.text();
      this.root.querySelector<HTMLTextAreaElement>('#tr-lyrics-text')!.value = this.lyricsText;
      this.root.querySelector('#tr-lyrics-info')!.textContent = file.name;
    });
    this.root.querySelector<HTMLTextAreaElement>('#tr-lyrics-text')!.addEventListener('input', (event) => {
      this.lyricsText = (event.target as HTMLTextAreaElement).value;
    });
    this.root.querySelector('#tr-analyze')!.addEventListener('click', () => void this.runAnalysis());
    const drop = this.root.querySelector('#tr-drop')!;
    drop.addEventListener('dragover', (event) => {
      event.preventDefault();
      drop.classList.add('dragging');
    });
    drop.addEventListener('dragleave', () => drop.classList.remove('dragging'));
    drop.addEventListener('drop', (event) => {
      event.preventDefault();
      drop.classList.remove('dragging');
      const file = (event as DragEvent).dataTransfer?.files?.[0];
      if (file) void this.loadAudioFile(file);
    });
    this.root.querySelector('#tr-start')!.addEventListener('click', () => {
      void this.startPlayback().catch((error: any) => {
        this.app.toast('Não foi possível começar', error?.message || String(error), 'error');
      });
    });
    this.root.querySelector('#tr-pause')!.addEventListener('click', () => this.togglePause());
    this.root.querySelector('#tr-restart')!.addEventListener('click', () => this.restart());
    this.root.querySelector('#tr-hint')!.addEventListener('click', () => this.giveHint(true));
    this.root.querySelector('#tr-voice')!.addEventListener('click', (event) => {
      this.voiceOn = !this.voiceOn;
      (event.currentTarget as HTMLElement).classList.toggle('on', this.voiceOn);
      if (this.voiceOn) this.speak('Voz do treinador ligada.');
      else if ('speechSynthesis' in window) window.speechSynthesis.cancel();
    });
    this.root.querySelector('#tr-speed')!.addEventListener('change', (event) => {
      this.speed = Number((event.target as HTMLSelectElement).value) || 1;
    });
    this.root.querySelector('#tr-volume')!.addEventListener('input', (event) => {
      this.backingVolume = Number((event.target as HTMLInputElement).value);
      if (this.backing) this.backing.gain.gain.setTargetAtTime(this.backingVolume, this.app.audio.ctx!.currentTime, 0.05);
    });
    this.root.querySelector('#tr-generate')!.addEventListener('click', () => void this.makeGeneratedSong());
  }

  private fillGenres() {
    const select = this.root.querySelector<HTMLSelectElement>('#tr-genre')!;
    select.innerHTML = LEARN_GENRES.map((genre) => `<option value="${genre.id}">${escapeHtml(genre.label)} · ${escapeHtml(genre.hint)}</option>`).join('');
  }

  private renderLessons() {
    const lessons: { id: string; title: string; text: string; icon: string }[] = [
      { id: 'scale', title: 'Escala maior', text: 'Dó maior subindo e descendo, uma nota por tempo.', icon: 'wave' },
      { id: 'chord', title: 'Acorde menor', text: 'Dó, mi bemol, sol - a base do menor.', icon: 'layers' },
      { id: 'arp', title: 'Arpejo', text: 'Dó, mi, sol, dó - sobe em quatro toques.', icon: 'bolt' },
      { id: 'penta', title: 'Pentatônica', text: 'Cinco notas que nunca erram no blues.', icon: 'spark' },
    ];
    const list = this.root.querySelector('#tr-lesson-list')!;
    list.innerHTML = lessons
      .map(
        (lesson) => `<button class="tr-lesson" data-lesson="${lesson.id}">
          ${icon(lesson.icon as any, 16)}
          <span><strong>${lesson.title}</strong><small>${lesson.text}</small></span>
          ${icon('next', 12)}
        </button>`,
      )
      .join('');
    list.querySelectorAll<HTMLElement>('[data-lesson]').forEach((el) => {
      el.addEventListener('click', () => this.startLesson(el.dataset.lesson!));
    });
  }

  private showTab(tab: Tab) {
    if (this.phase === 'playing') this.pause();
    this.tab = tab;
    this.root.querySelectorAll<HTMLElement>('[data-pane]').forEach((el) => {
      el.classList.toggle('hidden', el.dataset.pane !== tab);
    });
    this.root.querySelectorAll<HTMLElement>('[data-tr="tab"]').forEach((el) => {
      el.classList.toggle('active', el.dataset.tab === tab);
      el.classList.toggle('primary', el.dataset.tab === tab && el.classList.contains('btn'));
    });
  }

  /* ---------------------------------------------------------------- import */

  private async loadAudioFile(file: File) {
    const info = this.root.querySelector('#tr-audio-info')!;
    info.textContent = `Carregando ${file.name}…`;
    try {
      const ctx = this.app.audio.ctx;
      if (!ctx) throw new Error('Ligue o RigForge primeiro.');
      const data = await file.arrayBuffer();
      const buffer = await ctx.decodeAudioData(data.slice(0));
      this.audioFile = file;
      this.audioBuffer = buffer;
      this.analysis = null;
      info.innerHTML = `<b>${escapeHtml(file.name)}</b> · ${formatTime(buffer.duration)} · ${buffer.numberOfChannels} canais · ${(buffer.sampleRate / 1000).toFixed(1)} kHz`;
      this.root.querySelector<HTMLButtonElement>('#tr-analyze')!.disabled = false;
      this.renderAnalysisEmpty('Arquivo carregado. Clique em ANALISAR MÚSICA para destrinchar o padrão.');
      this.coachSay(`Recebi "${file.name}". Vamos analisar?`, 'info');
    } catch (error: any) {
      info.textContent = 'Falha ao carregar o áudio.';
      this.app.toast('Áudio não carregou', error?.message || String(error), 'error');
    }
  }

  private renderAnalysisEmpty(message: string) {
    const box = this.root.querySelector('#tr-analysis')!;
    box.innerHTML = `<div class="empty-state">${icon('search', 34)}<h3>Pronto para analisar</h3><p>${escapeHtml(message)}</p><button class="btn primary" data-tr="analyze" id="tr-analyze2">${icon('bolt', 14)} ANALISAR MÚSICA</button></div>`;
    box.querySelector('#tr-analyze2')?.addEventListener('click', () => void this.runAnalysis());
  }

  private async runAnalysis() {
    if (!this.audioBuffer || this.analyzing) return;
    this.analyzing = true;
    const progress = this.root.querySelector('#tr-progress')!;
    const fill = this.root.querySelector('#tr-progress-fill') as HTMLElement;
    const label = this.root.querySelector('#tr-progress-label')!;
    progress.classList.remove('hidden');
    const button = this.root.querySelector<HTMLButtonElement>('#tr-analyze');
    if (button) button.disabled = true;
    try {
      const analysis = await analyzeSong(this.audioBuffer, {
        lyricsText: this.lyricsText || undefined,
        onProgress: (stage, ratio) => {
          fill.style.width = `${Math.round(ratio * 100)}%`;
          label.textContent = stage;
        },
      });
      this.analysis = analysis;
      this.renderAnalysis(analysis);
      this.coachSay(`Análise pronta: ${Math.round(analysis.bpm)} BPM, ${analysis.key.label}. Escolha o modo e monte o treino.`, 'ok');
    } catch (error: any) {
      this.app.toast('Análise falhou', error?.message || String(error), 'error');
    } finally {
      this.analyzing = false;
      progress.classList.add('hidden');
      if (button) button.disabled = false;
    }
  }

  private renderAnalysis(analysis: SongAnalysis) {
    const box = this.root.querySelector('#tr-analysis')!;
    const chordChips = analysis.chords
      .slice(0, 12)
      .map((chord) => `<span class="tr-chip"><b>${escapeHtml(chord.symbol)}</b><small>${formatTime(chord.time)}</small></span>`)
      .join('');
    const sectionChips = analysis.sections
      .map((section) => `<span class="tr-chip sec"><b>${escapeHtml(section.label)}</b><small>${formatTime(section.start)} – ${formatTime(section.end)}</small></span>`)
      .join('');
    box.innerHTML = `
      <div class="tr-analysis-head">
        <div>
          <div class="eyebrow">RAIO-X DA MÚSICA</div>
          <h2>${Math.round(analysis.bpm)} BPM · ${escapeHtml(analysis.key.label)}</h2>
          <p class="muted">${analysis.summary.map(escapeHtml).join(' · ')}</p>
        </div>
        <div class="tr-analysis-actions">
          <label class="field inline"><span>MODO</span>
            <select id="tr-mode" class="select">
              <option value="melody" ${this.mode === 'melody' ? 'selected' : ''}>Melodia</option>
              <option value="drums" ${this.mode === 'drums' ? 'selected' : ''}>Bateria</option>
              <option value="full" ${this.mode === 'full' ? 'selected' : ''}>Completo</option>
            </select>
          </label>
          <label class="field inline"><span>NÍVEL</span>
            <select id="tr-level" class="select">
              <option value="easy" ${this.difficulty === 'easy' ? 'selected' : ''}>Fácil</option>
              <option value="medium" ${this.difficulty === 'medium' ? 'selected' : ''}>Médio</option>
              <option value="hard" ${this.difficulty === 'hard' ? 'selected' : ''}>Difícil</option>
            </select>
          </label>
          <button class="btn primary" data-tr="build">MONTAR TREINO</button>
        </div>
      </div>
      <canvas class="tr-overview" id="tr-overview" height="120"></canvas>
      <div class="tr-analysis-cols">
        <div><div class="tr-mini-label">ACORDES</div><div class="tr-chips">${chordChips || '<span class="muted">-</span>'}</div></div>
        <div><div class="tr-mini-label">SEÇÕES</div><div class="tr-chips">${sectionChips || '<span class="muted">-</span>'}</div></div>
      </div>
    `;
    box.querySelector('#tr-mode')!.addEventListener('change', (event) => {
      this.mode = (event.target as HTMLSelectElement).value as TrainerMode;
    });
    box.querySelector('#tr-level')!.addEventListener('change', (event) => {
      this.difficulty = (event.target as HTMLSelectElement).value as TrainerDifficulty;
    });
    box.querySelector('[data-tr="build"]')!.addEventListener('click', () => {
      if (this.audioBuffer) this.prepareSong(buildChart(analysis, { title: this.audioFile?.name.replace(/\.[^.]+$/, '') || 'Música importada', mode: this.mode, difficulty: this.difficulty }), this.audioBuffer, analysis, 'import');
    });
    this.drawOverview(box.querySelector('#tr-overview') as HTMLCanvasElement, analysis);
  }

  private drawOverview(canvas: HTMLCanvasElement, analysis: SongAnalysis) {
    const ratio = window.devicePixelRatio || 1;
    const width = canvas.clientWidth || 900;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(120 * ratio);
    const ctx = canvas.getContext('2d')!;
    ctx.scale(ratio, ratio);
    const w = width;
    const h = 120;
    ctx.clearRect(0, 0, w, h);
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(198,255,61,0.03)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, 72);
    // Waveform.
    ctx.fillStyle = 'rgba(198,255,61,0.35)';
    const peaks = analysis.peaks;
    for (let x = 0; x < w; x++) {
      const value = peaks[Math.floor((x / w) * peaks.length)] || 0;
      const height = value * 64;
      ctx.fillRect(x, 36 - height / 2, 1, height);
    }
    // Sections.
    analysis.sections.forEach((section, index) => {
      const x = (section.start / analysis.duration) * w;
      const width2 = ((section.end - section.start) / analysis.duration) * w;
      ctx.fillStyle = index % 2 ? 'rgba(88,230,255,0.07)' : 'rgba(198,255,61,0.06)';
      ctx.fillRect(x, 80, width2, 22);
      ctx.fillStyle = 'rgba(198,255,61,0.8)';
      ctx.font = '9px monospace';
      if (width2 > 46) ctx.fillText(section.label, x + 4, 94);
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(x, 80, 1, 22);
    });
    // Chords.
    ctx.font = '9px monospace';
    analysis.chords.forEach((chord) => {
      const x = (chord.time / analysis.duration) * w;
      const width2 = ((chord.end - chord.time) / analysis.duration) * w;
      ctx.fillStyle = 'rgba(255,210,63,0.12)';
      ctx.fillRect(x, 106, Math.max(1, width2 - 1), 10);
      if (width2 > 24) {
        ctx.fillStyle = 'rgba(255,210,63,0.85)';
        ctx.fillText(chord.symbol, x + 2, 114);
      }
    });
  }

  /* ------------------------------------------------------------------ play */

  private prepareSong(chart: TrainerChart, buffer: AudioBuffer | null, analysis: SongAnalysis | null, source: SongLoad['source']) {
    this.song = {
      title: chart.title,
      subtitle: chart.subtitle,
      buffer,
      chart,
      lyrics: chart.lyrics,
      sections: chart.sections,
      analysis: analysis ?? undefined,
      source,
    };
    this.renderReady();
    this.showTab('play');
  }

  private renderReady() {
    const song = this.song;
    if (!song) return;
    this.root.querySelector('#tr-play-empty')!.classList.add('hidden');
    this.root.querySelector('#tr-stage-wrap')!.classList.add('hidden');
    const ready = this.root.querySelector('#tr-ready')!;
    ready.classList.remove('hidden');
    this.root.querySelector('#tr-ready-title')!.textContent = song.title;
    this.root.querySelector('#tr-ready-sub')!.textContent = song.subtitle;
    const density = song.chart.notes.length / Math.max(1, song.chart.duration);
    this.root.querySelector('#tr-ready-badge')!.innerHTML = `${icon('bolt', 18)}<strong>${song.chart.notes.length}</strong><span>notas · ${density.toFixed(1)}/s</span>`;
    const lanes = song.chart.lanes.map((lane, index) => `<span class="tr-lane-chip" style="--lane:${LANE_COLORS[index]}"><b>${lane.key}</b>${escapeHtml(lane.label)}</span>`).join('');
    const sections = song.sections.map((section) => `<span class="tr-chip"><b>${escapeHtml(section.label)}</b><small>${formatTime(section.start)}</small></span>`).join('');
    this.root.querySelector('#tr-ready-meta')!.innerHTML = `
      <div class="tr-ready-row"><span class="tr-mini-label">TECLAS</span><div class="tr-lane-chips">${lanes}</div></div>
      <div class="tr-ready-row"><span class="tr-mini-label">ESTRUTURA</span><div class="tr-chips">${sections || '<span class="muted">-</span>'}</div></div>
    `;
    this.phase = 'ready';
  }

  private async startPlayback() {
    const song = this.song;
    const ctx = this.app.audio.ctx;
    if (!song || !ctx) return;
    await this.app.audio.resume();
    this.resetRun();
    this.applyPatchForChart();
    // Make sure the trainer keys are the only keyboard player.
    this.app.qwerty?.setEnabled(false);
    const countIn = 2;
    this.startAt = ctx.currentTime + countIn;
    this.offset = 0;
    this.phase = 'playing';
    this.root.querySelector('#tr-ready')!.classList.add('hidden');
    this.root.querySelector('#tr-stage-wrap')!.classList.remove('hidden');
    this.root.querySelector('#tr-results')!.classList.add('hidden');
    this.root.querySelector('#tr-stage-wrap')!.classList.remove('hidden');
    this.root.querySelector('#tr-play-empty')!.classList.add('hidden');
    if (song.buffer) {
      const source = ctx.createBufferSource();
      source.buffer = song.buffer;
      source.playbackRate.value = this.speed;
      // Keep the pitch while slowing down for practice.
      (source as AudioBufferSourceNode & { preservesPitch?: boolean }).preservesPitch = true;
      const gain = ctx.createGain();
      gain.gain.value = this.backingVolume;
      source.connect(gain).connect(this.app.audio.masterIn!);
      source.start(this.startAt);
      this.backing = { source, gain };
    }
    this.scheduleCountIn();
    if (!song.buffer) this.scheduleLessonClicks();
    this.coachSay('Bora! Ouve o bumbo e acompanha as teclas. Eu falo quando a seção virar.', 'ok');
    this.speak('Bora! Ouve o bumbo e acompanha as teclas.');
  }

  /** A click track for lessons, which have no backing audio. */
  private scheduleLessonClicks() {
    const ctx = this.app.audio.ctx;
    const song = this.song;
    if (!ctx || !song) return;
    const beat = 60 / song.chart.bpm;
    const beats = Math.ceil(song.chart.duration / beat) + 1;
    for (let i = 0; i < beats; i++) {
      const when = this.startAt + (i * beat) / this.speed;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = i % 4 === 0 ? 1760 : 1100;
      gain.gain.setValueAtTime(0.0001, when);
      gain.gain.exponentialRampToValueAtTime(i % 4 === 0 ? 0.14 : 0.07, when + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.045);
      osc.connect(gain).connect(this.app.audio.masterIn!);
      osc.start(when);
      osc.stop(when + 0.05);
    }
  }

  private scheduleCountIn() {
    const ctx = this.app.audio.ctx;
    if (!ctx) return;
    const beat = 60 / (this.song?.chart.bpm || 120);
    for (let i = 0; i < 8; i++) {
      const when = this.startAt - 8 * beat + i * beat;
      if (when < ctx.currentTime) continue;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = i % 4 === 0 ? 1760 : 1100;
      gain.gain.setValueAtTime(0.0001, when);
      gain.gain.exponentialRampToValueAtTime(i % 4 === 0 ? 0.2 : 0.1, when + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
      osc.connect(gain).connect(this.app.audio.masterIn!);
      osc.start(when);
      osc.stop(when + 0.06);
    }
  }

  private applyPatchForChart() {
    const song = this.song;
    if (!song) return;
    const patches = this.app.store.allPatches();
    const isDrums = this.app.currentPatch?.config.engine === 'drums';
    if (song.chart.mode === 'drums' && !isDrums) {
      const kit = patches.find((patch) => patch.category === 'drums');
      if (kit) this.app.loadPatch(kit, { silent: true, render: false });
    } else if (song.chart.mode !== 'drums' && isDrums) {
      const keys = patches.find((patch) => patch.category === 'keys') ?? patches.find((patch) => patch.category === 'lead');
      if (keys) this.app.loadPatch(keys, { silent: true, render: false });
    }
  }

  private resetRun() {
    this.missPointer = 0;
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.hits = 0;
    this.misses = 0;
    this.judgmentCount = 0;
    this.judgmentScore = 0;
    this.counts = { PERFEITO: 0, ÓTIMO: 0, BOM: 0, OK: 0 };
    this.effects = [];
    this.missStreak = 0;
    this.laneMisses = [0, 0, 0, 0, 0];
    this.lastSection = '';
    this.lastLyric = '';
    this.lastNext = '';
    for (const note of this.song?.chart.notes ?? []) {
      note.hit = false;
      note.missed = false;
    }
    this.coachMessages = [];
    this.renderCoach();
    this.root.querySelector('#tr-judgment')!.textContent = '';
  }

  private songTime() {
    if (!this.startAt) return 0;
    const ctx = this.app.audio.ctx;
    if (!ctx) return 0;
    if (this.phase === 'paused' || this.phase === 'finished') return this.pauseTime;
    return this.offset + Math.max(0, ctx.currentTime - this.startAt) * this.speed;
  }

  private pause() {
    if (this.phase !== 'playing') return;
    this.pauseTime = this.songTime();
    this.backing?.source.stop();
    this.backing = null;
    this.clearMetronome();
    this.phase = 'paused';
    this.root.querySelector('#tr-pause')!.innerHTML = `${icon('play', 12)} CONTINUAR`;
    this.coachSay('Pausado. Respira e volta quando quiser.', 'info');
  }

  private resume() {
    if (this.phase !== 'paused') return;
    const ctx = this.app.audio.ctx;
    if (!ctx) return;
    const song = this.song;
    this.startAt = ctx.currentTime + 0.15;
    this.offset = this.pauseTime;
    if (song?.buffer) {
      const source = ctx.createBufferSource();
      source.buffer = song.buffer;
      source.playbackRate.value = this.speed;
      (source as AudioBufferSourceNode & { preservesPitch?: boolean }).preservesPitch = true;
      const gain = ctx.createGain();
      gain.gain.value = this.backingVolume;
      source.connect(gain).connect(this.app.audio.masterIn!);
      source.start(this.startAt, Math.max(0, this.pauseTime));
      this.backing = { source, gain };
    }
    this.phase = 'playing';
    this.root.querySelector('#tr-pause')!.innerHTML = `${icon('stop', 12)} PAUSAR`;
  }

  private togglePause() {
    if (this.phase === 'playing') this.pause();
    else if (this.phase === 'paused') this.resume();
  }

  private restart() {
    this.stopPlayback();
    this.phase = 'ready';
    this.root.querySelector('#tr-stage-wrap')!.classList.add('hidden');
    this.root.querySelector('#tr-ready')!.classList.remove('hidden');
    this.renderReady();
  }

  private stopPlayback() {
    try {
      this.backing?.source.stop();
    } catch {
      /* already stopped */
    }
    this.backing = null;
    this.clearMetronome();
    this.startAt = 0;
  }

  private clearMetronome() {
    if (this.metronomeTimer) window.clearInterval(this.metronomeTimer);
    this.metronomeTimer = null;
  }

  private checkMisses() {
    const song = this.song;
    if (!song) return;
    const time = this.songTime();
    const notes = song.chart.notes;
    while (this.missPointer < notes.length && notes[this.missPointer].time < time - JUDGE_WINDOW) {
      const note = notes[this.missPointer++];
      if (note.hit) continue;
      note.missed = true;
      this.registerMiss(note);
    }
  }

  private checkEnd() {
    const song = this.song;
    if (!song) return;
    if (this.songTime() > song.chart.duration + 0.6) this.finish();
  }

  private onKeyDown = (event: KeyboardEvent) => {
    if (this.phase === 'playing' || this.phase === 'paused') {
      if (isEditableTarget(event.target)) return;
      if (event.code === 'Space' || event.code === 'Escape') {
        event.preventDefault();
        this.togglePause();
        return;
      }
      const lane = LANE_CODES.indexOf(event.code);
      if (lane >= 0) {
        event.preventDefault();
        if (event.repeat) return;
        this.laneFlash[lane] = performance.now();
        if (this.phase === 'playing') this.judge(lane);
      }
      return;
    }
  };

  private judge(lane: number) {
    const song = this.song;
    if (!song) return;
    const time = this.songTime();
    let best: (typeof song.chart.notes)[number] | null = null;
    let bestDelta = 1e9;
    for (const note of song.chart.notes) {
      if (note.lane !== lane || note.hit || note.missed) continue;
      const delta = time - note.time;
      if (delta > JUDGE_WINDOW) continue;
      if (delta < -JUDGE_WINDOW) break;
      if (Math.abs(delta) < Math.abs(bestDelta)) {
        best = note;
        bestDelta = delta;
      }
    }
    if (!best) return;
    const abs = Math.abs(bestDelta);
    const judgment = abs <= 0.05 ? 'PERFEITO' : abs <= 0.1 ? 'ÓTIMO' : abs <= 0.145 ? 'BOM' : 'OK';
    best.hit = true;
    this.hits++;
    this.combo++;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.judgmentCount++;
    const weight = judgment === 'PERFEITO' ? 1 : judgment === 'ÓTIMO' ? 0.85 : judgment === 'BOM' ? 0.6 : 0.35;
    this.judgmentScore += weight;
    this.counts[judgment as keyof typeof this.counts]++;
    const multiplier = 1 + Math.min(3, Math.floor(this.combo / 15)) * 0.5;
    this.score += Math.round((100 + weight * 200) * multiplier);
    this.missStreak = 0;
    this.effects.push({ lane, at: performance.now(), judgment });
    this.showJudgment(judgment, bestDelta);
    this.playHitSound(best);
    this.coachOnCombo();
  }

  private registerMiss(note: { lane: number }) {
    this.misses++;
    this.combo = 0;
    this.missStreak++;
    this.laneMisses[note.lane]++;
    this.showJudgment('ERROU', 0);
    if (this.missStreak >= 3) this.coachOnMissStreak();
  }

  private playHitSound(note: { midi: number; kind: string }) {
    const audio = this.app.audio;
    if (!audio.ctx) return;
    let midi = note.midi;
    const isDrums = this.app.currentPatch?.config.engine === 'drums';
    if (!isDrums && ['kick', 'snare', 'hat', 'other'].includes(note.kind)) {
      const root = 48 + (this.song?.analysis?.key.root ?? 0);
      const pent = [0, 3, 5, 7, 10];
      midi = root + pent[Math.abs(note.midi) % 5];
    }
    audio.noteOn(midi, 0.8);
    window.setTimeout(() => audio.noteOff(midi), 180);
  }

  private showJudgment(judgment: string, delta: number) {
    const el = this.root.querySelector<HTMLElement>('#tr-judgment')!;
    el.textContent = `${judgment}${judgment === 'ERROU' ? '' : ` ${formatDelta(delta)}`}`;
    el.style.color = judgment === 'ERROU' ? 'var(--red)' : HIT_LABEL[judgment] || 'var(--text)';
    el.classList.remove('pop');
    void (el as HTMLElement).offsetWidth;
    el.classList.add('pop');
  }

  private finish() {
    if (this.phase === 'finished') return;
    const endTime = this.songTime();
    this.stopPlayback();
    this.phase = 'finished';
    this.pauseTime = endTime;
    const judged = this.judgmentCount + this.misses;
    const accuracy = judged ? Math.round((this.judgmentScore / judged) * 100) : 0;
    const grade = accuracy >= 95 ? 'S' : accuracy >= 85 ? 'A' : accuracy >= 70 ? 'B' : accuracy >= 50 ? 'C' : 'D';
    const results = this.root.querySelector('#tr-results')!;
    results.classList.remove('hidden');
    results.innerHTML = `
      <div class="tr-result-card">
        <div class="tr-grade grade-${grade}">${grade}</div>
        <div class="tr-result-body">
          <h3>${accuracy >= 70 ? 'Mandou bem!' : 'Boa tentativa!'}</h3>
          <p>${this.hits} acertos · ${this.misses} erros · combo máximo x${this.maxCombo}</p>
          <div class="tr-result-stats">
            <span><b>${accuracy}%</b> precisão</span>
            <span><b>${this.score.toLocaleString('pt-BR')}</b> pontos</span>
            <span><b>${this.counts.PERFEITO}</b> perfeitos</span>
            <span><b>${this.counts.ÓTIMO}</b> ótimos</span>
            <span><b>${this.counts.BOM}</b> bons</span>
            <span><b>${this.counts.OK}</b> ok</span>
          </div>
          <div class="tr-result-actions">
            <button class="btn primary" data-result="again">${icon('play', 12)} TOCAR DE NOVO</button>
            <button class="btn ghost" data-result="back">VOLTAR AO MENU</button>
          </div>
        </div>
      </div>`;
    results.querySelector('[data-result="again"]')!.addEventListener('click', () => this.restart());
    results.querySelector('[data-result="back"]')!.addEventListener('click', () => this.showTab('import'));
    this.coachSay(this.gradeAdvice(grade), grade === 'S' || grade === 'A' ? 'ok' : 'warn');
    this.speak(this.gradeAdvice(grade));
  }

  private gradeAdvice(grade: string) {
    if (grade === 'S' || grade === 'A') return 'Isso foi limpo! Tenta na velocidade normal agora.';
    if (grade === 'B') return 'Tá no caminho. Repete o trecho com 75% e sente o pulso antes de apertar.';
    if (grade === 'C') return 'O ritmo veio, mas a mão atrasou. Usa o modo ensaio e acompanha o bumbo.';
    return 'Sem pressa: escuta a música uma vez inteira e volta só com as notas fortes.';
  }

  /* ---------------------------------------------------------------- canvas */

  private drawHighway() {
    const canvas = this.root.querySelector<HTMLCanvasElement>('#tr-canvas');
    const song = this.song;
    if (!canvas || !song) return;
    const parent = canvas.parentElement!;
    const width = parent.clientWidth;
    const height = parent.clientHeight;
    if (!width || !height) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const lanes = song.chart.lanes.length;
    const laneW = width / lanes;
    const hitY = height * 0.78;
    const time = this.songTime();
    const pxPerSecond = (hitY - 20) / APPROACH;

    // Lane beds.
    for (let lane = 0; lane < lanes; lane++) {
      const x = lane * laneW;
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, 'rgba(255,255,255,0.015)');
      grad.addColorStop(1, lane % 2 ? 'rgba(255,255,255,0.035)' : 'rgba(255,255,255,0.02)');
      ctx.fillStyle = grad;
      ctx.fillRect(x + 1, 0, laneW - 2, height);
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(x, 0, 1, height);
      const flash = performance.now() - this.laneFlash[lane];
      if (flash < 140) {
        ctx.fillStyle = `${LANE_COLORS[lane]}22`;
        ctx.fillRect(x + 1, 0, laneW - 2, height);
      }
    }

    // Beat and bar lines.
    const beat = 60 / song.chart.bpm;
    const firstBeat = Math.floor(time / beat) * beat;
    for (let b = firstBeat; b < time + APPROACH + beat; b += beat) {
      const y = hitY - ((b - time) / this.speed) * pxPerSecond;
      if (y < -4 || y > height) continue;
      const isBar = Math.round(b / beat) % 4 === 0;
      ctx.fillStyle = isBar ? 'rgba(198,255,61,0.16)' : 'rgba(255,255,255,0.05)';
      ctx.fillRect(0, y, width, isBar ? 2 : 1);
    }

    // Hit line.
    const hitGrad = ctx.createLinearGradient(0, hitY - 8, 0, hitY + 8);
    hitGrad.addColorStop(0, 'rgba(198,255,61,0)');
    hitGrad.addColorStop(0.5, 'rgba(198,255,61,0.9)');
    hitGrad.addColorStop(1, 'rgba(198,255,61,0)');
    ctx.fillStyle = hitGrad;
    ctx.fillRect(0, hitY - 8, width, 16);
    ctx.fillStyle = '#c6ff3d';
    ctx.fillRect(0, hitY - 1, width, 2);

    // Notes.
    const visible = song.chart.notes.filter((note) => !note.hit && !note.missed && note.time - time < APPROACH * this.speed && note.time - time > -0.35);
    const labels = visible.length < 46;
    for (const note of visible) {
      const viewTime = (note.time - time) / this.speed;
      const y = hitY - viewTime * pxPerSecond;
      const x = note.lane * laneW + laneW * 0.16;
      const w = laneW * 0.68;
      const h = 16;
      const color = LANE_COLORS[note.lane % LANE_COLORS.length];
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.92;
      ctx.beginPath();
      ctx.roundRect(x, y - h / 2, w, h, 5);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = '#0a0f0b';
      ctx.font = '700 9px "Bahnschrift", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (labels) ctx.fillText(noteTag(note), x + w / 2, y);
    }

    // Hit effects.
    const now = performance.now();
    this.effects = this.effects.filter((effect) => now - effect.at < 420);
    for (const effect of this.effects) {
      const life = (now - effect.at) / 420;
      const x = effect.lane * laneW + laneW / 2;
      ctx.strokeStyle = HIT_LABEL[effect.judgment] || '#fff';
      ctx.globalAlpha = 1 - life;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, hitY, 8 + life * 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // Key caps.
    for (let lane = 0; lane < lanes; lane++) {
      const x = lane * laneW + laneW / 2;
      const pressed = performance.now() - this.laneFlash[lane] < 120;
      ctx.fillStyle = pressed ? LANE_COLORS[lane] : 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      ctx.roundRect(x - 18, height - 38, 36, 24, 6);
      ctx.fill();
      ctx.fillStyle = pressed ? '#0a0f0b' : 'rgba(255,255,255,0.7)';
      ctx.font = '700 11px "Bahnschrift", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(LANE_KEYS[lane], x, height - 26);
    }
  }

  /* -------------------------------------------------------------- hud/lyrics */

  private updateHud() {
    const now = performance.now();
    if (now - this.lastHud < 70) return;
    this.lastHud = now;
    const judged = this.judgmentCount + this.misses;
    const accuracy = judged ? Math.round((this.judgmentScore / judged) * 100) : 100;
    this.root.querySelector('#tr-score')!.textContent = this.score.toLocaleString('pt-BR');
    this.root.querySelector('#tr-combo')!.textContent = `x${this.combo}`;
    this.root.querySelector('#tr-accuracy')!.textContent = `${accuracy}%`;
    const song = this.song;
    if (song) {
      const ratio = clamp(this.songTime() / Math.max(1, song.chart.duration), 0, 1);
      (this.root.querySelector('#tr-song-progress') as HTMLElement).style.width = `${ratio * 100}%`;
    }
    const countdown = this.root.querySelector('#tr-countdown')!;
    const ctx = this.app.audio.ctx;
    if (ctx && this.phase === 'playing' && ctx.currentTime < this.startAt) {
      countdown.classList.remove('hidden');
      countdown.textContent = String(Math.max(1, Math.ceil(this.startAt - ctx.currentTime)));
    } else {
      countdown.classList.add('hidden');
    }
  }

  private updateLyrics() {
    const song = this.song;
    if (!song) return;
    if (!song.lyrics.length) {
      if (this.lastLyric !== '__empty__') {
        this.lastLyric = '__empty__';
        this.root.querySelector('#tr-lyric-current')!.textContent = 'Sem letra';
        this.root.querySelector('#tr-lyric-next')!.textContent = 'Importe a letra na aba Importar para cantar junto.';
      }
      return;
    }
    const time = this.songTime();
    let current = '';
    let next = '';
    for (const line of song.lyrics) {
      if (line.time <= time + 0.15) current = line.text;
      else {
        next = line.text;
        break;
      }
    }
    if (current !== this.lastLyric) {
      this.lastLyric = current;
      this.root.querySelector('#tr-lyric-current')!.textContent = current || '♪';
      const el = this.root.querySelector('#tr-lyric-current')!;
      el.classList.remove('pop');
      void (el as HTMLElement).offsetWidth;
      el.classList.add('pop');
    }
    if (next !== this.lastNext) {
      this.lastNext = next;
      this.root.querySelector('#tr-lyric-next')!.textContent = next ? `a seguir · ${next}` : '';
    }
    const section = [...song.sections].reverse().find((item) => item.start <= time);
    if (section && section.label !== this.lastSection) {
      this.lastSection = section.label;
      this.coachSay(`Entrando em ${section.label}. ${section.label.startsWith('Refrão') ? 'Abre o som e mantém o combo.' : 'Mantém o pulso e cuida da mão.'}`, 'info');
    }
  }

  private updateNextKeys() {
    const song = this.song;
    if (!song) return;
    const time = this.songTime();
    const upcoming = song.chart.notes.filter((note) => !note.hit && !note.missed && note.time >= time - 0.02).slice(0, 5);
    const signature = upcoming.map((note) => `${note.lane}:${note.time.toFixed(1)}`).join('|');
    if (signature === this.lastNextSignature) return;
    this.lastNextSignature = signature;
    const box = this.root.querySelector('#tr-next')!;
    box.innerHTML = `<span class="tr-mini-label">A SEGUIR</span><div class="tr-next-row">${upcoming
      .map(
        (note) => `<span class="tr-next-key" style="--lane:${LANE_COLORS[note.lane % LANE_COLORS.length]}">
          <b>${LANE_KEYS[note.lane % LANE_KEYS.length]}</b>
          <small>${(note.time - time).toFixed(1)}s</small>
        </span>`,
      )
      .join('')}</div>`;
  }

  private lastNextSignature = '';

  /* ----------------------------------------------------------------- coach */

  private coachSay(text: string, tone: 'info' | 'ok' | 'warn' = 'info', speak = false) {
    const now = performance.now();
    if (now - this.lastCoachAt < 900 && tone === 'info') return;
    this.lastCoachAt = now;
    this.coachMessages.unshift({ text, tone });
    this.coachMessages = this.coachMessages.slice(0, 6);
    this.renderCoach();
    if (speak) this.speak(text);
  }

  private renderCoach() {
    const log = this.root?.querySelector('#tr-coach-log');
    if (!log) return;
    log.innerHTML = this.coachMessages
      .map((message) => `<div class="tr-coach-msg ${message.tone}">${escapeHtml(message.text)}</div>`)
      .join('');
  }

  private speak(text: string) {
    if (!this.voiceOn || !('speechSynthesis' in window)) return;
    const now = performance.now();
    if (now - this.lastSpeakAt < 1500) return;
    this.lastSpeakAt = now;
    const utterance = new SpeechSynthesisUtterance(text.replace(/[·—–]/g, ' ').slice(0, 220));
    utterance.lang = 'pt-BR';
    utterance.rate = 1.05;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  }

  private coachOnCombo() {
    if (this.combo === 10) this.coachSay('Dez seguidos! Tá no bolso - agora mantém leve.', 'ok');
    else if (this.combo === 25) this.coachSay('x25. A mão tá confortável. Confia no pulso.', 'ok');
    else if (this.combo === 50) this.coachSay('x50! Isso é palco. Não acelera agora.', 'ok');
  }

  private coachOnMissStreak() {
    const worst = this.laneMisses.indexOf(Math.max(...this.laneMisses));
    if (Math.max(...this.laneMisses) >= 2) {
      this.coachSay(`A tecla ${LANE_KEYS[worst]} está te pegando. Antecipa um tico e olha a linha de baixo.`, 'warn');
    } else {
      this.coachSay('Três erros seguidos: solta a mão, escuta o bumbo e volta no próximo tempo.', 'warn');
    }
    this.speak('Respira. Ouve o bumbo antes de apertar.');
  }

  private giveHint(force = false) {
    const song = this.song;
    if (!song) return;
    const time = this.songTime();
    const upcoming = song.chart.notes.filter((note) => !note.hit && !note.missed && note.time >= time).slice(0, 3);
    const keys = upcoming.map((note) => LANE_KEYS[note.lane % LANE_KEYS.length]).join(' ');
    this.coachSay(upcoming.length ? `Vem aí: ${keys}. ${force ? 'Respira e entra junto com o bumbo.' : ''}` : 'Última nota - fecha com estilo.', 'info', true);
  }

  /* -------------------------------------------------------------- learning */

  private async makeGeneratedSong() {
    const ctx = this.app.audio.ctx;
    if (!ctx) return;
    const button = this.root.querySelector<HTMLButtonElement>('#tr-generate')!;
    const status = this.root.querySelector('#tr-gen-status')!;
    if (button.disabled) return;
    button.disabled = true;
    const original = button.innerHTML;
    button.innerHTML = `${icon('dice', 14)} COMPONDO…`;
    status.textContent = 'Escolhendo acordes, tocando a base e escrevendo a letra…';
    try {
      const genre = this.root.querySelector<HTMLSelectElement>('#tr-genre')!.value as LearnGenre;
      const difficulty = this.root.querySelector<HTMLSelectElement>('#tr-difficulty')!.value as TrainerDifficulty;
      const song = await generateSong(ctx, { genre, difficulty });
      this.prepareGenerated(song);
      status.innerHTML = `<b>${escapeHtml(song.title)}</b> · ${escapeHtml(song.keyLabel)} · ${song.bpm} BPM · semente ${song.seed}`;
      this.coachSay(`Música nova: ${song.title}. Ela já está na aba Tocar.`, 'ok', true);
      this.showTab('play');
    } catch (error: any) {
      status.textContent = `Falha: ${error?.message || error}`;
      this.app.toast('Não foi possível compor', error?.message || String(error), 'error');
    } finally {
      button.disabled = false;
      button.innerHTML = original;
    }
  }

  private prepareGenerated(song: GeneratedSong) {
    this.song = {
      title: song.title,
      subtitle: song.chart.subtitle,
      buffer: song.buffer,
      chart: song.chart,
      lyrics: song.lyrics,
      sections: song.sections,
      source: 'generated',
    };
    this.renderReady();
  }

  private startLesson(id: string) {
    const seq = (notes: number[], start = 0, step = 0.42) => notes.map((midi, index) => ({ time: start + index * step, midi }));
    let chart: TrainerChart | null = null;
    const patch = FACTORY_PATCHES.find((item) => item.category === 'lead') ?? FACTORY_PATCHES.find((item) => item.category === 'keys');
    if (id === 'scale') chart = buildLessonChart({ title: 'Escala maior em Dó', subtitle: 'Sobe e desce - use as teclas D F G J K', bpm: 90, notes: seq([60, 62, 64, 65, 67, 69, 71, 72, 71, 69, 67, 65, 64, 62, 60]) });
    if (id === 'chord') chart = buildLessonChart({ title: 'Acorde menor', subtitle: 'Dó menor: dó · mi bemol · sol', bpm: 80, notes: seq([60, 63, 67, 63], 0, 0.6) });
    if (id === 'arp') chart = buildLessonChart({ title: 'Arpejo de Dó', subtitle: 'Dó · mi · sol · dó - quatro toques', bpm: 100, notes: seq([60, 64, 67, 72, 67, 64, 60], 0, 0.34) });
    if (id === 'penta') chart = buildLessonChart({ title: 'Pentatônica menor', subtitle: 'Dó · mi bemol · fá · sol · si bemol', bpm: 96, notes: seq([60, 63, 65, 67, 70, 72, 70, 67, 65, 63, 60], 0, 0.36) });
    if (!chart) return;
    if (patch && this.app.currentPatch?.config.engine === 'drums') this.app.loadPatch(patch, { silent: true, render: false });
    this.song = { title: chart.title, subtitle: chart.subtitle, buffer: null, chart, lyrics: [], sections: chart.sections, source: 'lesson' };
    this.renderReady();
    this.showTab('play');
  }
}

export function createTrainerView(): ViewInstance {
  return new TrainerView();
}

