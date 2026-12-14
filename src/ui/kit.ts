export type IconName =
  | 'play'
  | 'pads'
  | 'map'
  | 'library'
  | 'live'
  | 'settings'
  | 'link'
  | 'prev'
  | 'next'
  | 'power'
  | 'record'
  | 'stop'
  | 'dice'
  | 'trash'
  | 'plus'
  | 'upload'
  | 'mic'
  | 'check'
  | 'close'
  | 'expand'
  | 'help'
  | 'wave'
  | 'gamepad'
  | 'usb'
  | 'save'
  | 'folder'
  | 'bolt'
  | 'linkOff'
  | 'minimize'
  | 'maximize'
  | 'search'
  | 'trainer';

const PATHS: Record<IconName, string> = {
  play: '<path d="M8 5.5v13l11-6.5-11-6.5z" fill="currentColor" stroke="none"/>',
  pads: '<rect x="3" y="3" width="7" height="7" rx="1.4"/><rect x="14" y="3" width="7" height="7" rx="1.4"/><rect x="3" y="14" width="7" height="7" rx="1.4"/><rect x="14" y="14" width="7" height="7" rx="1.4"/>',
  map: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M7 13h.01M11 13h.01M15 13h.01M18 13h.01M6 16.5h12"/>',
  library: '<path d="M4 5.5h6.5L13 8h7v11H4z"/><path d="M4 5.5V18"/>',
  live: '<path d="M4.5 16.5a8 8 0 0 1 0-9M7.7 14.2a4.2 4.2 0 0 1 0-4.4M19.5 7.5a8 8 0 0 1 0 9M16.3 9.8a4.2 4.2 0 0 1 0 4.4"/><circle cx="12" cy="12" r="2.4" fill="currentColor" stroke="none"/>',
  settings: '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h9M17 17h3"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="15" cy="17" r="2"/>',
  link: '<path d="M9.5 14.5l5-5"/><path d="M8 17l-1.8 1.8a3.4 3.4 0 0 1-4.8-4.8L4.6 10a3.4 3.4 0 0 1 4.8 0"/><path d="M16 7l1.8-1.8a3.4 3.4 0 0 1 4.8 4.8L19.4 13a3.4 3.4 0 0 1-4.8 0"/>',
  prev: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  power: '<path d="M12 3v9"/><path d="M6.2 6.2a8 8 0 1 0 11.6 0"/>',
  record: '<circle cx="12" cy="12" r="6" fill="currentColor" stroke="none"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="1.5" fill="currentColor" stroke="none"/>',
  dice: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><circle cx="8.5" cy="8.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15.5" cy="8.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="8.5" cy="15.5" r="1.2" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1.2" fill="currentColor" stroke="none"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 16v3.5h16V16"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6"/>',
  check: '<path d="M4.5 12.5l5 5 10-11"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9a2.5 2.5 0 1 1 3.6 2.3c-.7.4-1.2 1-1.2 1.9v.3"/><circle cx="12" cy="17" r="1" fill="currentColor" stroke="none"/>',
  wave: '<path d="M3 12h2l2-6 3 12 3-15 3 12 2-3h3"/>',
  gamepad: '<path d="M7.5 8h9a4.5 4.5 0 0 1 4.3 5.8l-.8 2.6a2.4 2.4 0 0 1-4.1 1L14.5 16h-5l-1.4 1.4a2.4 2.4 0 0 1-4.1-1l-.8-2.6A4.5 4.5 0 0 1 7.5 8z"/><path d="M8 11v3M6.5 12.5h3"/><circle cx="16.5" cy="11.6" r=".9" fill="currentColor" stroke="none"/><circle cx="18.2" cy="13.4" r=".9" fill="currentColor" stroke="none"/>',
  usb: '<path d="M12 21V5M12 5l-2.5 3M12 5l2.5 3"/><circle cx="7" cy="13" r="1.6"/><path d="M7 13h5M17 9v4a2 2 0 0 1-2 2h-3"/><rect x="15" y="4" width="4" height="5" rx="1"/>',
  save: '<path d="M5 3.5h11l3.5 3.5v13H5z"/><path d="M8 3.5V9h7V3.5M8 20v-6h8v6"/>',
  folder: '<path d="M3 6h6l2 2.5h10V20H3z"/>',
  bolt: '<path d="M13.5 2.5L4.5 14h6l-1 7.5L19.5 10h-6z"/>',
  linkOff: '<path d="M4 4l16 16"/><path d="M9 14l-2.4 2.4a3 3 0 0 1-4.2-4.2L5 9.6"/><path d="M15 10l2.4-2.4a3 3 0 0 1 4.2 4.2L19 14.4"/>',
  minimize: '<path d="M5 12h14"/>',
  maximize: '<rect x="5" y="5" width="14" height="14" rx="1"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.3 15.3L21 21"/>',
  trainer: '<path d="M9 17.5V5l10-2v11.5"/><ellipse cx="6.3" cy="17.6" rx="2.9" ry="2.4"/><ellipse cx="16.3" cy="14.7" rx="2.9" ry="2.4"/>',
};

export function icon(name: IconName, size = 18, cls = ''): string {
  return `<svg class="ic ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`;
}

export function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function pct(value: number, min: number, max: number) {
  if (max === min) return 0;
  return Math.max(0, Math.min(1, (value - min) / (max - min))) * 100;
}

export function formatHz(hz: number) {
  if (hz >= 1000) return `${(hz / 1000).toFixed(hz >= 10000 ? 0 : 1)}k`;
  return `${Math.round(hz)}`;
}

export function sliderRow(
  id: string,
  label: string,
  value: number,
  min: number,
  max: number,
  step: number,
  display: string,
  extra = '',
): string {
  return `<label class="slider-row" for="${id}">
    <span class="slider-label">${esc(label)}</span>
    <input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-slider="${id}" style="--fill:${pct(value, min, max)}%" ${extra}>
    <output class="slider-value" for="${id}" data-output="${id}">${esc(display)}</output>
  </label>`;
}

export function updateSliderFill(input: HTMLInputElement) {
  const min = Number(input.min) || 0;
  const max = Number(input.max) || 100;
  input.style.setProperty('--fill', `${pct(Number(input.value), min, max)}%`);
}

export function bindSliderFills(root: ParentNode) {
  root.querySelectorAll<HTMLInputElement>('input[type="range"]').forEach((input) => {
    updateSliderFill(input);
  });
}

export function togglePill(label: string, on: boolean, action: string, hint = ''): string {
  return `<button class="toggle-pill ${on ? 'on' : ''}" data-action="${action}" title="${esc(hint)}"><span class="dot"></span>${esc(label)}</button>`;
}

export function emptyState(iconName: IconName, title: string, text: string, action = ''): string {
  return `<div class="empty-state">
    ${icon(iconName, 36)}
    <h3>${esc(title)}</h3>
    <p>${esc(text)}</p>
    ${action ? `<button class="btn primary" data-action="${action}">Começar</button>` : ''}
  </div>`;
}
