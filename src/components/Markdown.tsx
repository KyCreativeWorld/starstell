import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useListStyle } from './ui/listStyle';
import { fonts } from '../theme/themes';
import { inlineRuns, parseMarkdown } from '../report/markdown/markdown';

/**
 * A small Markdown renderer for model-written reports (parser in
 * report/markdown/markdown.ts). Anything it doesn't know shows as plain text.
 */

/** Inline **bold**, *italic* and `code`, as nested Text. */
function Inline({ text, codeBg }: { text: string; color: string; codeBg: string }) {
  return (
    <>
      {inlineRuns(text).map((r, k) => (
        <Text
          key={k}
          style={[r.bold && styles.bold, r.italic && styles.italic, r.code && [styles.code, { backgroundColor: codeBg }]]}
        >
          {r.text}
        </Text>
      ))}
    </>
  );
}

export function Markdown({ source }: { source: string }) {
  const { theme } = useTheme();
  const list = useListStyle();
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
          case 'pagebreak':
            return null;
          case 'rule':
            return <View key={i} style={[styles.rule, { backgroundColor: c.inputBorder }]} />;
          case 'list':
            return (
              <View key={i} style={styles.list}>
                {b.items.map((it, j) => (
                  <View key={j} style={[styles.listRow, { paddingLeft: it.depth * 16 }, !b.ordered && list.row(j, b.items.length)]}>
                    <Text style={[styles.body, styles.marker, { color: (!b.ordered && list.markerColor) || c.mutedText }]}>
                      {b.ordered && /\d/.test(it.marker) ? it.marker.replace(')', '.') : list.marker}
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
