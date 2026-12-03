import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';

/**
 * A small Markdown renderer for model-written reports: headings, paragraphs,
 * bullet and numbered lists, pipe tables, block quotes, rules, and inline
 * **bold**, *italic* and `code`. Anything else shows as plain text.
 */

type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'para'; text: string }
  | { kind: 'list'; ordered: boolean; items: { text: string; depth: number; marker: string }[] }
  | { kind: 'table'; header: string[]; rows: string[][] }
  | { kind: 'quote'; text: string }
  | { kind: 'rule' };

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

export function parseMarkdown(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || /^\s*```/.test(line) || /^\s*<\/?(details|summary)\b/i.test(line)) {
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

/** Inline **bold**, *italic* / _italic_ and `code`, as nested Text. */
function Inline({ text, color, codeBg }: { text: string; color: string; codeBg: string }) {
  const out: React.ReactNode[] = [];
  // Bold first (alternatives are tried in order); single-* italics only, so snake_case stays plain.
  const re = /(\*\*|__)(.+?)\1|`([^`]+)`|\*(?![\s*])([^*]+?)\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  const clean = (s: string) => s.replace(/<br\s*\/?>/gi, ' ').replace(/\\([*_`|#])/g, '$1');
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(clean(text.slice(last, m.index)));
    if (m[2] !== undefined) {
      out.push(
        <Text key={k++} style={styles.bold}>
          <Inline text={m[2]} color={color} codeBg={codeBg} />
        </Text>,
      );
    } else if (m[3] !== undefined) {
      out.push(
        <Text key={k++} style={[styles.code, { backgroundColor: codeBg }]}>
          {m[3]}
        </Text>,
      );
    } else {
      out.push(
        <Text key={k++} style={styles.italic}>
          {clean(m[4])}
        </Text>,
      );
    }
    last = re.lastIndex;
  }
  if (last < text.length) out.push(clean(text.slice(last)));
  return <>{out}</>;
}

export function Markdown({ source }: { source: string }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const blocks = React.useMemo(() => parseMarkdown(source), [source]);
  const inline = (text: string) => <Inline text={text} color={c.text} codeBg={c.inputBg} />;

  return (
    <View style={styles.root}>
      {blocks.map((b, i) => {
        switch (b.kind) {
          case 'heading':
            return (
              <Text
                key={i}
                accessibilityRole="header"
                style={[styles.heading, b.level === 1 ? styles.h1 : b.level === 2 ? styles.h2 : styles.h3, { color: c.text }]}
              >
                {inline(b.text)}
              </Text>
            );
          case 'para':
            return (
              <Text key={i} style={[styles.body, { color: c.text }]}>
                {inline(b.text)}
              </Text>
            );
          case 'quote':
            return (
              <View key={i} style={[styles.quote, { borderColor: c.primary }]}>
                <Text style={[styles.body, { color: c.mutedText }]}>{inline(b.text)}</Text>
              </View>
            );
          case 'rule':
            return <View key={i} style={[styles.rule, { backgroundColor: c.inputBorder }]} />;
          case 'list':
            return (
              <View key={i} style={styles.list}>
                {b.items.map((it, j) => (
                  <View key={j} style={[styles.listRow, { paddingLeft: it.depth * 16 }]}>
                    <Text style={[styles.body, styles.marker, { color: c.mutedText }]}>
                      {b.ordered && /\d/.test(it.marker) ? it.marker.replace(')', '.') : '•'}
                    </Text>
                    <Text style={[styles.body, styles.flex, { color: c.text }]}>{inline(it.text)}</Text>
                  </View>
                ))}
              </View>
            );
          case 'table': {
            const cols = Math.max(b.header.length, ...b.rows.map((r) => r.length));
            const cell = (text: string | undefined, j: number, head: boolean) => (
              <View key={j} style={[styles.cell, { borderColor: c.inputBorder }]}>
                <Text style={[styles.cellText, head && styles.bold, { color: c.text }]}>{inline(text ?? '')}</Text>
              </View>
            );
            return (
              <ScrollView key={i} horizontal style={styles.tableScroll} contentContainerStyle={styles.tableContent}>
                <View style={[styles.table, { borderColor: c.inputBorder }]}>
                  <View style={[styles.tableRow, { backgroundColor: c.inputBg }]}>
                    {Array.from({ length: cols }, (_, j) => cell(b.header[j], j, true))}
                  </View>
                  {b.rows.map((r, ri) => (
                    <View key={ri} style={styles.tableRow}>
                      {Array.from({ length: cols }, (_, j) => cell(r[j], j, false))}
                    </View>
                  ))}
                </View>
              </ScrollView>
            );
          }
        }
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 10 },
  flex: { flex: 1 },
  heading: { fontFamily: fonts.body, fontWeight: '700', marginTop: 6 },
  h1: { fontSize: 22 },
  h2: { fontSize: 18 },
  h3: { fontSize: 15.5 },
  body: { fontFamily: fonts.body, fontSize: 14, lineHeight: 21 },
  bold: { fontWeight: '700' },
  italic: { fontStyle: 'italic' },
  code: { fontFamily: 'monospace', fontSize: 13 },
  quote: { borderLeftWidth: 3, paddingLeft: 10 },
  rule: { height: 1, marginVertical: 4 },
  list: { gap: 4 },
  listRow: { flexDirection: 'row', gap: 8 },
  marker: { minWidth: 14 },
  tableScroll: { flexGrow: 0 },
  tableContent: { flexGrow: 1 },
  table: { borderWidth: 1, borderRadius: 8, overflow: 'hidden', flexGrow: 1 },
  tableRow: { flexDirection: 'row' },
  cell: { width: 150, flexGrow: 1, padding: 8, borderRightWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth },
  cellText: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
});
