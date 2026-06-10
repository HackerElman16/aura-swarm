/**
 * Low-level ASCII drawing primitives used by TopologyBuilder and the
 * sparkline/graph UI components. Operates on a mutable character canvas.
 */

export class AsciiCanvas {
  private readonly grid: string[][];
  readonly width: number;
  readonly height: number;

  constructor(width: number, height: number, fill = ' ') {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.grid = [];
    for (let y = 0; y < this.height; y++) {
      this.grid.push(new Array<string>(this.width).fill(fill));
    }
  }

  set(x: number, y: number, ch: string): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const row = this.grid[y];
    if (row !== undefined) row[x] = ch;
  }

  get(x: number, y: number): string {
    const row = this.grid[y];
    if (row === undefined) return ' ';
    return row[x] ?? ' ';
  }

  text(x: number, y: number, str: string): void {
    for (let i = 0; i < str.length; i++) {
      this.set(x + i, y, str.charAt(i));
    }
  }

  hLine(x1: number, x2: number, y: number, ch = '─'): void {
    const [a, b] = x1 <= x2 ? [x1, x2] : [x2, x1];
    for (let x = a; x <= b; x++) this.set(x, y, ch);
  }

  vLine(x: number, y1: number, y2: number, ch = '│'): void {
    const [a, b] = y1 <= y2 ? [y1, y2] : [y2, y1];
    for (let y = a; y <= b; y++) this.set(x, y, ch);
  }

  /** Draws a single-line box with rounded-ish corners. */
  box(x: number, y: number, w: number, h: number): void {
    if (w < 2 || h < 2) return;
    this.set(x, y, '┌');
    this.set(x + w - 1, y, '┐');
    this.set(x, y + h - 1, '└');
    this.set(x + w - 1, y + h - 1, '┘');
    this.hLine(x + 1, x + w - 2, y);
    this.hLine(x + 1, x + w - 2, y + h - 1);
    this.vLine(x, y + 1, y + h - 2);
    this.vLine(x + w - 1, y + 1, y + h - 2);
  }

  /**
   * Draws an elbow connector from (x1,y1) down to (x2,y2):
   * vertical from the source, then horizontal, then a ▼ arrow head.
   */
  connectDown(x1: number, y1: number, x2: number, y2: number): void {
    if (y2 <= y1) return;
    const midY = y1 + Math.max(1, Math.floor((y2 - y1) / 2));
    this.vLine(x1, y1, midY, '│');
    if (x1 !== x2) {
      this.hLine(x1, x2, midY, '─');
      this.set(x1, midY, y1 === midY ? '│' : x1 < x2 ? '└' : '┘');
      this.set(x2, midY, x1 < x2 ? '┐' : '┌');
    }
    this.vLine(x2, midY + (x1 === x2 ? 0 : 1), y2 - 1, '│');
    this.set(x2, y2, '▼');
  }

  render(): string {
    return this.grid.map((row) => row.join('').replace(/\s+$/u, '')).join('\n');
  }
}

const SPARK_CHARS = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'] as const;

/**
 * Renders a unicode sparkline of `values` fitted to `width` characters.
 * Empty input renders a flat baseline.
 */
export function sparkline(values: readonly number[], width: number): string {
  if (width <= 0) return '';
  if (values.length === 0) return '▁'.repeat(width);

  const sampled = resample(values, width);
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const v of sampled) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const range = max - min;
  return sampled
    .map((v) => {
      const ratio = range === 0 ? 0 : (v - min) / range;
      const idx = Math.min(SPARK_CHARS.length - 1, Math.floor(ratio * SPARK_CHARS.length));
      return SPARK_CHARS[idx] ?? '▁';
    })
    .join('');
}

/** Downsamples or stretches a series to exactly `width` points (mean pooling). */
export function resample(values: readonly number[], width: number): number[] {
  if (width <= 0) return [];
  if (values.length === 0) return new Array<number>(width).fill(0);
  if (values.length === width) return [...values];

  const out: number[] = [];
  for (let i = 0; i < width; i++) {
    const start = (i * values.length) / width;
    const end = ((i + 1) * values.length) / width;
    let sum = 0;
    let count = 0;
    for (let j = Math.floor(start); j < Math.max(Math.floor(start) + 1, Math.ceil(end)); j++) {
      const v = values[Math.min(j, values.length - 1)];
      if (v !== undefined) {
        sum += v;
        count++;
      }
    }
    out.push(count === 0 ? 0 : sum / count);
  }
  return out;
}

/**
 * Renders a horizontal bar of `width` cells filled proportionally to
 * ratio (0..1): "████████░░░░".
 */
export function bar(ratio: number, width: number, fillCh = '█', emptyCh = '░'): string {
  if (width <= 0) return '';
  const r = Number.isFinite(ratio) ? Math.min(1, Math.max(0, ratio)) : 0;
  const filled = Math.round(r * width);
  return fillCh.repeat(filled) + emptyCh.repeat(width - filled);
}

/**
 * Multi-row ASCII line chart for the Cost / Dashboard tabs.
 * Returns `height` lines of `width` chars using braille-like block shading.
 */
export function lineChart(values: readonly number[], width: number, height: number): string[] {
  if (width <= 0 || height <= 0) return [];
  const sampled = resample(values, width);
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const v of sampled) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) {
    min = 0;
    max = 1;
  }
  const range = max - min || 1;

  const rows: string[] = [];
  for (let r = 0; r < height; r++) {
    let line = '';
    const rowTop = max - (r * range) / height;
    const rowBottom = max - ((r + 1) * range) / height;
    for (let c = 0; c < width; c++) {
      const v = sampled[c] ?? min;
      if (v >= rowTop) {
        line += '█';
      } else if (v > rowBottom) {
        const frac = (v - rowBottom) / (rowTop - rowBottom);
        line += frac > 0.5 ? '▄' : '▁';
      } else {
        line += ' ';
      }
    }
    rows.push(line);
  }
  return rows;
}
