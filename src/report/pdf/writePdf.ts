/**
 * Writes a Markdown report as a PDF, on the device and with no library beyond
 * pako (already used to read PDFs): US Letter pages, the standard Helvetica and
 * Courier fonts, wrapped paragraphs and lists, and ruled tables that continue
 * across pages with their header repeated.
 *
 * The layout is also what the Report tab's PDF reader expects (sized headings,
 * bold sub-headings, tables drawn with grid lines, "•" bullets, "Page N of M"
 * footers), so a report exported here can be uploaded back in.
 */
import { deflate } from 'pako';
import { inlineRuns, type InlineRun, parseMarkdown } from '../markdown/markdown';

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN_X = 54;
const MARGIN_TOP = 54;
const MARGIN_BOTTOM = 60;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

const BODY = 10.5;
const BODY_LEADING = 14.5;
const TABLE_SIZE = 9;
const TABLE_LEADING = 11.5;
const CELL_PAD = 4;

const TEXT_COLOR = '0.13 0.15 0.18 rg';
const HEADING_COLOR = '0.06 0.36 0.42 rg';
const MUTED_COLOR = '0.38 0.42 0.46 rg';

type FontKey = 'F1' | 'F2' | 'F3' | 'F4' | 'F5';
const FONTS: Record<FontKey, string> = {
  F1: 'Helvetica',
  F2: 'Helvetica-Bold',
  F3: 'Helvetica-Oblique',
  F4: 'Helvetica-BoldOblique',
  F5: 'Courier',
};

// Advance widths (1/1000 em) for character codes 32–126, from the Adobe font metrics.
// prettier-ignore
const HELVETICA = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
// prettier-ignore
const HELVETICA_BOLD = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

/** Widths for codes 32–255 in WinAnsi encoding. */
function widthTable(ascii: number[], bold: boolean): number[] {
  const w = [...ascii];
  for (let code = 127; code <= 255; code++) {
    const special: Record<number, number> = {
      0x80: 556, 0x85: 1000, 0x89: 1000, 0x91: bold ? 278 : 222, 0x92: bold ? 278 : 222, 0x93: bold ? 500 : 333,
      0x94: bold ? 500 : 333, 0x95: 350, 0x96: 556, 0x97: 1000, 0x99: 1000, 0xa0: 278, 0xb0: 400, 0xb7: 278, 0xd7: 584,
    };
    w.push(special[code] ?? (code >= 0xc0 && code <= 0xde ? 667 : code >= 0xdf ? 556 : 556));
  }
  return w;
}
const WIDTHS: Record<FontKey, number[]> = {
  F1: widthTable(HELVETICA, false),
  F2: widthTable(HELVETICA_BOLD, true),
  F3: widthTable(HELVETICA, false),
  F4: widthTable(HELVETICA_BOLD, true),
  F5: new Array(224).fill(600),
};

// Unicode → WinAnsi for the characters outside Latin-1 that WinAnsi has.
const WIN_ANSI: Record<string, number> = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8a,
  '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97,
  '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
};
// Characters the standard fonts lack, written as close look-alikes.
const SUBSTITUTE: Record<string, string> = {
  '≥': '>=', '≤': '<=', '→': '->', '←': '<-', '↔': '<->', '≈': '~', '≠': '!=', '−': '-', '‑': '-', '‐': '-',
  '✓': 'v', '✔': 'v', '✗': 'x', '✦': '*', '★': '*', '☆': '*', '▸': '>', '▾': 'v', '│': '|', '\t': '    ',
  ' ': ' ', ' ': ' ', ' ': ' ', '​': '',
};

/** The text as WinAnsi codes; anything the fonts can't show becomes a look-alike or "?". */
function encode(text: string): number[] {
  const out: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if ((cp >= 0x20 && cp <= 0x7e) || (cp >= 0xa0 && cp <= 0xff)) out.push(cp);
    else if (WIN_ANSI[ch] !== undefined) out.push(WIN_ANSI[ch]);
    else if (SUBSTITUTE[ch] !== undefined) out.push(...encode(SUBSTITUTE[ch]));
    else if (cp >= 0x1f000 || (cp >= 0x2600 && cp <= 0x27bf) || (cp >= 0xfe00 && cp <= 0xfe0f)) continue; // emoji
    else {
      const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
      if (base !== ch && base) out.push(...encode(base));
      else out.push(0x3f);
    }
  }
  return out;
}

const measure = (text: string, font: FontKey, size: number) =>
  encode(text).reduce((n, c) => n + (WIDTHS[font][c - 32] ?? 556), 0) * (size / 1000);

const fontOf = (r: InlineRun, forceBold = false): FontKey =>
  r.code ? 'F5' : r.bold || forceBold ? (r.italic ? 'F4' : 'F2') : r.italic ? 'F3' : 'F1';

const hex = (codes: number[]) => `<${codes.map((c) => c.toString(16).padStart(2, '0')).join('')}>`;
const f = (n: number) => (Math.round(n * 100) / 100).toString();

/** One wrapped line: pieces of text, each in one font. */
type Piece = { text: string; font: FontKey; width: number };
type Line = { pieces: Piece[]; width: number };

/** Wraps styled runs into lines no wider than maxWidth. */
function wrap(runs: InlineRun[], maxWidth: number, size: number, forceBold = false): Line[] {
  const lines: Line[] = [];
  let cur: Line = { pieces: [], width: 0 };
  const push = (text: string, font: FontKey) => {
    const width = measure(text, font, size);
    const last = cur.pieces[cur.pieces.length - 1];
    if (last && last.font === font) {
      last.text += text;
      last.width += width;
    } else cur.pieces.push({ text, font, width });
    cur.width += width;
  };
  const breakLine = () => {
    // Drop trailing spaces.
    const last = cur.pieces[cur.pieces.length - 1];
    if (last) {
      const trimmed = last.text.replace(/\s+$/, '');
      cur.width -= last.width - measure(trimmed, last.font, size);
      last.width = measure(trimmed, last.font, size);
      last.text = trimmed;
    }
    lines.push(cur);
    cur = { pieces: [], width: 0 };
  };
  for (const run of runs) {
    const font = fontOf(run, forceBold);
    for (const token of run.text.split(/(\s+)/)) {
      if (!token) continue;
      if (/^\s+$/.test(token)) {
        if (cur.pieces.length) push(' ', font);
        continue;
      }
      let word = token;
      let w = measure(word, font, size);
      if (cur.width + w > maxWidth && cur.pieces.length) breakLine();
      // A word wider than the line is split by characters.
      while (w > maxWidth) {
        let cut = word.length - 1;
        while (cut > 1 && measure(word.slice(0, cut), font, size) > maxWidth) cut--;
        push(word.slice(0, cut), font);
        breakLine();
        word = word.slice(cut);
        w = measure(word, font, size);
      }
      push(word, font);
    }
  }
  if (cur.pieces.length) breakLine();
  return lines.length ? lines : [{ pieces: [], width: 0 }];
}

/** Lays out pages of PDF drawing operators. */
class Layout {
  pages: string[][] = [];
  y = 0;

  constructor() {
    this.newPage();
  }

  get ops() {
    return this.pages[this.pages.length - 1];
  }

  newPage() {
    this.pages.push([]);
    this.y = MARGIN_TOP;
  }

  /** Starts a new page unless `height` more points fit on this one. */
  ensure(height: number) {
    if (this.y + height > PAGE_H - MARGIN_BOTTOM && this.y > MARGIN_TOP) this.newPage();
  }

  /** PDF y (from the bottom) for a distance from the top. */
  py(top: number) {
    return PAGE_H - top;
  }

  text(line: Line, x: number, baselineTop: number, size: number, color = TEXT_COLOR) {
    let cx = x;
    for (const p of line.pieces) {
      if (p.text) {
        this.ops.push(`BT ${color} /${p.font} ${f(size)} Tf 1 0 0 1 ${f(cx)} ${f(this.py(baselineTop))} Tm ${hex(encode(p.text))} Tj ET`);
      }
      cx += p.width;
    }
  }

  /** Wrapped text starting at the cursor; returns nothing, moves the cursor down. */
  flow(runs: InlineRun[], x: number, width: number, size: number, leading: number, opts: { bold?: boolean; color?: string } = {}) {
    for (const line of wrap(runs, width, size, opts.bold)) {
      this.ensure(leading);
      this.text(line, x, this.y + size, size, opts.color);
      this.y += leading;
    }
  }

  line(x1: number, top1: number, x2: number, top2: number, gray = 0.62, width = 0.6) {
    this.ops.push(`${gray} G ${width} w ${f(x1)} ${f(this.py(top1))} m ${f(x2)} ${f(this.py(top2))} l S`);
  }

  fillRect(x: number, top: number, w: number, h: number, gray: number) {
    this.ops.push(`${gray} g ${f(x)} ${f(this.py(top + h))} ${f(w)} ${f(h)} re f`);
  }
}

/** Column widths: natural widths when they fit, else shrunk toward each column's longest word. */
function columnWidths(rows: InlineRun[][][], cols: number): number[] {
  const inner = (runs: InlineRun[]) => runs.reduce((n, r) => n + measure(r.text, fontOf(r, true), TABLE_SIZE), 0);
  const longestWord = (runs: InlineRun[]) =>
    Math.max(0, ...runs.flatMap((r) => r.text.split(/\s+/).map((w) => measure(w, fontOf(r, true), TABLE_SIZE))));
  const natural = new Array(cols).fill(0);
  const minimum = new Array(cols).fill(0);
  for (const row of rows) {
    for (let c = 0; c < cols; c++) {
      const runs = row[c] ?? [];
      natural[c] = Math.max(natural[c], Math.min(inner(runs), 260) + CELL_PAD * 2);
      minimum[c] = Math.max(minimum[c], Math.min(longestWord(runs), 110) + CELL_PAD * 2, 28);
    }
  }
  const total = natural.reduce((a, b) => a + b, 0);
  if (total <= CONTENT_W) return natural.map((w) => (w * CONTENT_W) / total);
  const minTotal = minimum.reduce((a, b) => a + b, 0);
  if (minTotal >= CONTENT_W) return minimum.map((w) => (w * CONTENT_W) / minTotal);
  const spare = CONTENT_W - minTotal;
  const extra = natural.map((w, i) => Math.max(0, w - minimum[i]));
  const extraTotal = extra.reduce((a, b) => a + b, 0) || 1;
  return minimum.map((w, i) => w + (extra[i] * spare) / extraTotal);
}

function drawTable(L: Layout, header: string[], body: string[][]) {
  const cols = Math.max(header.length, ...body.map((r) => r.length));
  const parsed = [header, ...body].map((r) => Array.from({ length: cols }, (_, c) => inlineRuns(r[c] ?? '')));
  const widths = columnWidths(parsed, cols);
  const xs = widths.reduce<number[]>((acc, w) => [...acc, acc[acc.length - 1] + w], [MARGIN_X]);
  const layoutRow = (row: InlineRun[][], bold: boolean) => {
    const cells = row.map((runs, c) => wrap(runs, widths[c] - CELL_PAD * 2, TABLE_SIZE, bold));
    return { cells, height: Math.max(...cells.map((l) => l.length)) * TABLE_LEADING + CELL_PAD * 2 };
  };
  const head = layoutRow(parsed[0], true);
  const rows = parsed.slice(1).map((r) => layoutRow(r, false));

  let segTop = 0;
  const rowTops: number[] = [];
  const closeSegment = () => {
    const bottom = L.y;
    for (const top of rowTops) L.line(MARGIN_X, top, xs[cols], top);
    L.line(MARGIN_X, bottom, xs[cols], bottom);
    for (const x of xs) L.line(x, segTop, x, bottom);
    rowTops.length = 0;
  };
  const drawRow = (r: { cells: Line[][]; height: number }, isHeader: boolean) => {
    if (isHeader) L.fillRect(MARGIN_X, L.y, CONTENT_W, r.height, 0.92);
    rowTops.push(L.y);
    r.cells.forEach((lines, c) => {
      lines.forEach((line, i) => L.text(line, xs[c] + CELL_PAD, L.y + CELL_PAD + TABLE_SIZE + i * TABLE_LEADING, TABLE_SIZE));
    });
    L.y += r.height;
  };
  const startSegment = () => {
    segTop = L.y;
    drawRow(head, true);
  };

  L.ensure(head.height + (rows[0]?.height ?? 0));
  startSegment();
  for (const r of rows) {
    if (L.y + r.height > PAGE_H - MARGIN_BOTTOM) {
      closeSegment();
      L.newPage();
      startSegment();
    }
    drawRow(r, false);
  }
  closeSegment();
  L.y += 10;
}

/** Lays the Markdown out on pages and returns each page's drawing operators. */
function layoutMarkdown(md: string): string[][] {
  const L = new Layout();
  const blocks = parseMarkdown(md);
  blocks.forEach((b, i) => {
    const first = i === 0;
    switch (b.kind) {
      case 'heading': {
        const level = Math.min(3, b.level);
        const size = level === 1 ? 20 : level === 2 ? 15 : 11.5;
        const before = first ? 0 : level === 1 ? 14 : level === 2 ? 14 : 8;
        // Keep a heading with at least a few lines of what follows.
        L.ensure(before + size * 1.3 + BODY_LEADING * 3);
        if (L.y > MARGIN_TOP) L.y += before;
        L.flow(inlineRuns(b.text), MARGIN_X, CONTENT_W, size, size * 1.3, {
          bold: true,
          color: level === 3 ? TEXT_COLOR : HEADING_COLOR,
        });
        L.y += level === 3 ? 2 : 4;
        break;
      }
      case 'para':
        L.flow(inlineRuns(b.text), MARGIN_X, CONTENT_W, BODY, BODY_LEADING);
        L.y += 6;
        break;
      case 'quote': {
        const top = L.y;
        const startPage = L.pages.length;
        L.flow(inlineRuns(b.text), MARGIN_X + 12, CONTENT_W - 12, BODY, BODY_LEADING, { color: MUTED_COLOR });
        if (L.pages.length === startPage) L.fillRect(MARGIN_X, top, 2.5, L.y - top, 0.7);
        L.y += 6;
        break;
      }
      case 'pagebreak':
        if (L.y > MARGIN_TOP) L.newPage();
        break;
      case 'rule':
        L.ensure(12);
        L.y += 5;
        L.line(MARGIN_X, L.y, MARGIN_X + CONTENT_W, L.y, 0.8);
        L.y += 8;
        break;
      case 'list':
        for (const it of b.items) {
          const indent = MARGIN_X + 6 + it.depth * 14;
          const marker = b.ordered && /\d/.test(it.marker) ? it.marker.replace(')', '.') : '•';
          const lines = wrap(inlineRuns(it.text), CONTENT_W - (indent - MARGIN_X) - 14, BODY);
          lines.forEach((line, j) => {
            L.ensure(BODY_LEADING);
            if (j === 0) L.text({ pieces: [{ text: marker, font: 'F1', width: measure(marker, 'F1', BODY) }], width: 0 }, indent, L.y + BODY, BODY);
            L.text(line, indent + 14, L.y + BODY, BODY);
            L.y += BODY_LEADING;
          });
          L.y += 2;
        }
        L.y += 4;
        break;
      case 'table':
        drawTable(L, b.header, b.rows);
        break;
    }
  });
  return L.pages;
}

/** A PDF text string: plain ASCII escaped, anything else as UTF-16 hex. */
function pdfString(s: string): string {
  if (/^[\x20-\x7e]*$/.test(s)) return `(${s.replace(/[\\()]/g, '\\$&')})`;
  let out = 'FEFF';
  for (let i = 0; i < s.length; i++) out += s.charCodeAt(i).toString(16).padStart(4, '0');
  return `<${out}>`;
}

/** Renders a Markdown report as PDF bytes. */
export function markdownToPdf(md: string, opts: { title?: string } = {}): Uint8Array {
  const pages = layoutMarkdown(md);
  const total = pages.length;
  // Page numbers, centered in the bottom margin.
  pages.forEach((ops, i) => {
    const label = `Page ${i + 1} of ${total}`;
    const w = measure(label, 'F1', 8);
    ops.push(`BT ${MUTED_COLOR} /F1 8 Tf 1 0 0 1 ${f((PAGE_W - w) / 2)} 30 Tm ${hex(encode(label))} Tj ET`);
  });

  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const write = (data: string | Uint8Array) => {
    const bytes = typeof data === 'string' ? enc.encode(data) : data;
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (id: number, body: string | (() => void)) => {
    offsets[id] = length;
    write(`${id} 0 obj\n`);
    if (typeof body === 'string') write(body);
    else body();
    write('\nendobj\n');
  };

  // Object ids: 1 catalog, 2 pages, 3 info, 4–8 fonts, then a page and its content per page.
  const fontKeys = Object.keys(FONTS) as FontKey[];
  const firstPageId = 4 + fontKeys.length;
  const pageIds = pages.map((_, i) => firstPageId + i * 2);

  write('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  object(3, `<< /Title ${pdfString(opts.title ?? 'Report')} /Producer (Starstell) /CreationDate (D:${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z) >>`);
  const fontRefs = fontKeys.map((k, i) => `/${k} ${4 + i} 0 R`).join(' ');
  fontKeys.forEach((k, i) =>
    object(
      4 + i,
      `<< /Type /Font /Subtype /Type1 /BaseFont /${FONTS[k]} /Encoding /WinAnsiEncoding /FirstChar 32 /LastChar 255 /Widths [${WIDTHS[k].join(' ')}] >>`,
    ),
  );
  pages.forEach((ops, i) => {
    const pageId = pageIds[i];
    object(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << ${fontRefs} >> >> /Contents ${pageId + 1} 0 R >>`,
    );
    const data = deflate(enc.encode(ops.join('\n')));
    object(pageId + 1, () => {
      write(`<< /Length ${data.length} /Filter /FlateDecode >>\nstream\n`);
      write(data);
      write('\nendstream');
    });
  });

  const xref = length;
  const count = firstPageId + pages.length * 2;
  let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (let id = 1; id < count; id++) table += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  write(`${table}trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const out = new Uint8Array(length);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}
