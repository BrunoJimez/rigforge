import { KEY_ROWS } from '../core/keyboard';
import { isBlackKey, noteName } from '../util';

const QWERTY_LABELS: Record<number, string> = {};
for (const row of [KEY_ROWS[1], KEY_ROWS[0]]) {
  for (const key of row) {
    if (QWERTY_LABELS[key.offset] == null) QWERTY_LABELS[key.offset] = key.label;
  }
}

export function qwertyLabel(offset: number): string {
  return QWERTY_LABELS[offset] || '';
}

/**
 * Builds an absolutely positioned piano. White keys define the grid, black
 * keys float over the seams.
 */
export function pianoHtml(baseMidi: number, octaves: number, showLabels: boolean): string {
  const whiteOffsets: number[] = [];
  for (let offset = 0; offset <= octaves * 12; offset++) {
    if (!isBlackKey(baseMidi + offset)) whiteOffsets.push(offset);
  }
  const white = 100 / whiteOffsets.length;
  const whites = whiteOffsets
    .map((offset, index) => {
      const midi = baseMidi + offset;
      const label = showLabels ? qwertyLabel(offset) : '';
      const pc = ((midi % 12) + 12) % 12;
      const isC = pc === 0;
      return `<button class="pkey white ${isC ? 'is-c' : ''}" style="left:${index * white}%;width:${white}%" data-midi="${midi}" aria-label="${noteName(midi)}">
        ${label ? `<span class="pk-q">${label}</span>` : ''}
        <span class="pk-note">${isC || showLabels ? noteName(midi) : ''}</span>
      </button>`;
    })
    .join('');

  const blacks: string[] = [];
  for (let offset = 1; offset < octaves * 12; offset++) {
    if (!isBlackKey(baseMidi + offset)) continue;
    const before = whiteOffsets.filter((item) => item < offset).length;
    const left = before * white - white * 0.31;
    blacks.push(
      `<button class="pkey black" style="left:${left}%;width:${white * 0.62}%" data-midi="${baseMidi + offset}" aria-label="${noteName(baseMidi + offset)}">
        <span class="pk-note">${showLabels ? noteName(baseMidi + offset) : ''}</span>
      </button>`,
    );
  }

  return `<div class="piano" data-base="${baseMidi}">${whites}${blacks.join('')}</div>`;
}
