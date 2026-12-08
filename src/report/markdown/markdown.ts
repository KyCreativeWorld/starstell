/**
 * Markdown for reports: a small parser shared by the on-screen renderer
 * (components/Markdown), the PDF writer (report/pdf/writePdf) and the Report
 * tab's .md import. Handles headings, paragraphs, bullet and numbered lists,
 * pipe tables, block quotes, rules, and inline **bold**, *italic* and `code`.
 * A `<!-- pagebreak -->` line starts a new page in the PDF; elsewhere it is hidden.
 */
import type { Block as ReportBlock } from '../pdf/pdfStructure';

export type MdBlock =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'para'; text: string }
  | { kind: 'list'; ordered: boolean; items: { text: string; depth: number; marker: string }[] }
  | { kind: 'table'; header: string[]; rows: string[][] }
  | { kind: 'quote'; text: string }
  | { kind: 'rule' }
  | { kind: 'pagebreak' };

const splitRow = (line: string) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .replace(/\\\|/g, '\u0000')
    .split('|')
    .map((c) => c.trim().replace(/\u0000/g, '|'));

const isTableDivider = (line: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
const LIST_ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

export function parseMarkdown(src: string): MdBlock[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const blocks: MdBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || /^\s*```/.test(line) || /^\s*<\/?(details|summary)\b/i.test(line)) {
      i++;
      continue;
    }
    if (/^\s*<!--\s*pagebreak\s*-->\s*$/i.test(line)) {
      blocks.push({ kind: 'pagebreak' });
      i++;
      continue;
    }
    const h = line.match(/^\s*(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (h) {
      blocks.push({ kind: 'heading', level: h[1].length, text: h[2] });
      i++;
      continue;
    }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      blocks.push({ kind: 'rule' });
      i++;
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
      const header = splitRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(splitRow(lines[i++]));
      blocks.push({ kind: 'table', header, rows });
      continue;
    }
    if (/^\s*>/.test(line)) {
      const parts: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) parts.push(lines[i++].replace(/^\s*>\s?/, ''));
      blocks.push({ kind: 'quote', text: parts.join(' ') });
      continue;
    }
    if (LIST_ITEM.test(line)) {
      const first = line.match(LIST_ITEM)!;
      const ordered = /\d/.test(first[2]);
      const items: { text: string; depth: number; marker: string }[] = [];
      while (i < lines.length) {
        const m = lines[i].match(LIST_ITEM);
        if (m && !m[1] && /\d/.test(m[2]) !== ordered) break;
        if (m) {
          items.push({ text: m[3], depth: Math.min(3, Math.floor(m[1].replace(/\t/g, '  ').length / 2)), marker: m[2] });
        } else if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && items.length) {
          items[items.length - 1].text += ` ${lines[i].trim()}`;
        } else break;
        i++;
      }
      blocks.push({ kind: 'list', ordered, items });
      continue;
    }
    const parts: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*(#{1,6}\s|>|```)/.test(lines[i]) &&
      !LIST_ITEM.test(lines[i]) &&
      !(lines[i].includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1]))
    ) {
      parts.push(lines[i++].trim());
    }
    blocks.push({ kind: 'para', text: parts.join(' ') });
  }
  return blocks;
}

/** A piece of inline text and its styling. */
export interface InlineRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
}

const cleanInline = (s: string) => s.replace(/<br\s*\/?>/gi, ' ').replace(/\\([*_`|#])/g, '$1');

/** Splits inline Markdown into styled runs. Bold first; single-* italics only, so snake_case stays plain. */
export function inlineRuns(text: string, bold = false): InlineRun[] {
  const out: InlineRun[] = [];
  const re = /(\*\*|__)(.+?)\1|`([^`]+)`|\*(?![\s*])([^*]+?)\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push({ text: cleanInline(text.slice(last, m.index)), bold });
    if (m[2] !== undefined) out.push(...inlineRuns(m[2], true));
    else if (m[3] !== undefined) out.push({ text: m[3], code: true, bold });
    else out.push({ text: cleanInline(m[4]), italic: true, bold });
    last = re.lastIndex;
  }
  if (last < text.length) out.push({ text: cleanInline(text.slice(last)), bold });
  return out.filter((r) => r.text);
}

/** Inline Markdown as plain text. */
export const plainText = (text: string) =>
  inlineRuns(text)
    .map((r) => r.text)
    .join('');

/** Markdown as the blocks the report parser reads (the same shape a PDF turns into). */
export function markdownToReportBlocks(md: string): ReportBlock[] {
  const out: ReportBlock[] = [];
  for (const b of parseMarkdown(md)) {
    if (b.kind === 'heading') {
      out.push({ kind: 'heading', level: Math.min(3, Math.max(1, b.level)) as 1 | 2 | 3, text: plainText(b.text), page: 1 });
    } else if (b.kind === 'para' || b.kind === 'quote') {
      out.push({ kind: 'para', text: plainText(b.text), list: false, page: 1 });
    } else if (b.kind === 'list') {
      for (const it of b.items) {
        const prefix = b.ordered && /\d/.test(it.marker) ? `${it.marker.replace(')', '.')} ` : '';
        out.push({ kind: 'para', text: prefix + plainText(it.text), list: true, page: 1 });
      }
    } else if (b.kind === 'table') {
      out.push({ kind: 'table', rows: [b.header, ...b.rows].map((r) => r.map(plainText)), page: 1 });
    }
  }
  return out;
}
