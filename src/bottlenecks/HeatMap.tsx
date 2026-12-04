import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';
import { GlassCard } from '../components/Glass';
import { Badge, tint } from '../components/ui/Badge';
import type { Bottleneck, Report } from '../report/types';
import {
  DIM_KEYS,
  DIM_LABELS,
  engineHeatRows,
  ROUTE,
  TEXT_COLUMNS,
  textHeatRows,
  type Level,
  type TextCell,
} from './data';

const NAME_W = 220;
const DIM_W = 92;
const TEXT_W = 128;
const SCORE_W = 64;
const ROUTE_W = 150;

/**
 * Bottlenecks × scoring criteria. Engine reports show the engine's 0–10
 * scores with red outlines on vetoed cells; other reports rate the
 * recommended option's text (feasibility, effort, risk, payback).
 */
export function HeatMap({
  report,
  list,
  onOpenSolutions,
}: {
  report: Report;
  list: Bottleneck[];
  onOpenSolutions: (id: string) => void;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const engine = report.engine;

  if (engine?.actions.length) {
    const rows = engineHeatRows(engine.actions, list);
    const anyVeto = rows.some((r) => r.cells.some((x) => x.vetoed));
    return (
      <GlassCard style={styles.card}>
        <Title
          title="Score heat map"
          sub="How ready each workflow is for AI help, scored 0–10 on six points. Darker is better. A red outline means that score blocks automation."
        />
        <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.hScroll}>
          <View>
            <View style={[styles.row, styles.headRow, { borderBottomColor: c.glassBorder }]}>
              <Head label="Workflow" width={NAME_W} left />
              {DIM_KEYS.map((k) => (
                <Head key={k} label={DIM_LABELS[k]} width={DIM_W} />
              ))}
              <Head label="Score" width={SCORE_W} />
              <Head label="Best route" width={ROUTE_W} left />
            </View>
            {rows.map((r) => (
              <RowShell
                key={r.workflow}
                onPress={r.bottleneckId ? () => onOpenSolutions(r.bottleneckId!) : undefined}
                label={`${r.workflow}: ${ROUTE[r.route].label}`}
              >
                <View style={[styles.nameCell, { width: NAME_W }]}>
                  <Text numberOfLines={1} style={[styles.name, { color: c.text }]}>
                    {r.workflow}
                  </Text>
                  {r.blocked.length ? (
                    <Text numberOfLines={2} style={[styles.small, { color: c.danger }]}>
                      {`Blocked: ${r.blocked.join('; ')}`}
                    </Text>
                  ) : null}
                </View>
                {r.cells.map((cell) => {
                  const v = cell.value;
                  const max = theme.dark ? 0.5 : 0.6;
                  const alpha = v === null ? 0 : 0.08 + (Math.max(0, Math.min(10, v)) / 10) * (max - 0.08);
                  return (
                    <View
                      key={cell.key}
                      accessible
                      accessibilityLabel={`${DIM_LABELS[cell.key]}: ${v === null ? 'no data' : v.toFixed(1)}${cell.vetoed ? ', blocks automation' : ''}`}
                      style={[
                        styles.cell,
                        { width: DIM_W - 6 },
                        v === null
                          ? { backgroundColor: c.inputBg }
                          : { backgroundColor: tint(c.primary, alpha) },
                        cell.vetoed && { borderWidth: 2.5, borderColor: c.danger },
                      ]}
                    >
                      <Text style={[styles.cellText, { color: v === null ? c.mutedText : c.text }]}>
                        {v === null ? '—' : v.toFixed(1)}
                      </Text>
                    </View>
                  );
                })}
                <Text style={[styles.score, { width: SCORE_W, color: c.text }]}>
                  {r.score !== null ? r.score.toFixed(1) : '—'}
                </Text>
                <View style={{ width: ROUTE_W, paddingLeft: 8 }}>
                  <Badge label={ROUTE[r.route].label} tone={ROUTE[r.route].tone} />
                </View>
              </RowShell>
            ))}
          </View>
        </ScrollView>
        <View style={styles.legend}>
          <Text style={[styles.small, { color: c.mutedText }]}>0</Text>
          {[0.1, 0.3, 0.5, 0.7, 0.9].map((f) => (
            <View
              key={f}
              style={[styles.swatch, { backgroundColor: tint(c.primary, 0.08 + f * ((theme.dark ? 0.5 : 0.6) - 0.08)) }]}
            />
          ))}
          <Text style={[styles.small, { color: c.mutedText }]}>10</Text>
          {anyVeto ? (
            <>
              <View style={[styles.swatch, styles.legendGap, { borderWidth: 2.5, borderColor: c.danger }]} />
              <Text style={[styles.small, { color: c.mutedText }]}>Blocks automation</Text>
            </>
          ) : null}
          <View style={[styles.swatch, styles.legendGap, { backgroundColor: c.inputBg }]} />
          <Text style={[styles.small, { color: c.mutedText }]}>— no data</Text>
        </View>
      </GlassCard>
    );
  }

  const rows = textHeatRows(list);
  if (!rows.length) {
    return (
      <GlassCard style={styles.card}>
        <Title title="Score heat map" />
        <Text style={[styles.body, { color: c.mutedText }]}>
          Not available. This report has no ratings (feasibility, effort, risk or payback) to compare.
        </Text>
      </GlassCard>
    );
  }

  return (
    <GlassCard style={styles.card}>
      <Title
        title="Score heat map"
        sub="Each bottleneck's recommended fix (or first option), rated from the report's own words."
      />
      <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.hScroll}>
        <View>
          <View style={[styles.row, styles.headRow, { borderBottomColor: c.glassBorder }]}>
            <Head label="Bottleneck" width={NAME_W + 40} left />
            {TEXT_COLUMNS.map((k) => (
              <Head key={k} label={k} width={TEXT_W} />
            ))}
          </View>
          {rows.map((r) => (
            <RowShell
              key={r.bottleneckId}
              onPress={r.option ? () => onOpenSolutions(r.bottleneckId) : undefined}
              label={r.name}
            >
              <View style={[styles.nameCell, { width: NAME_W + 40 }]}>
                <Text numberOfLines={1} style={[styles.name, { color: c.text }]}>
                  {r.name}
                </Text>
                <Text numberOfLines={1} style={[styles.small, { color: c.mutedText }]}>
                  {r.option ?? 'No solution options'}
                </Text>
              </View>
              {r.cells.map((cell, i) => (
                <TextHeatCell key={TEXT_COLUMNS[i]} cell={cell} column={TEXT_COLUMNS[i]} />
              ))}
            </RowShell>
          ))}
        </View>
      </ScrollView>
      <View style={styles.legend}>
        {(['good', 'mid', 'bad'] as Level[]).map((l) => (
          <React.Fragment key={l}>
            <View style={[styles.swatch, styles.legendGap, { backgroundColor: levelColors(l, c, theme.dark).bg }]} />
            <Text style={[styles.small, { color: c.mutedText }]}>
              {l === 'good' ? 'Good' : l === 'mid' ? 'Mixed' : 'Concern'}
            </Text>
          </React.Fragment>
        ))}
        <View style={[styles.swatch, styles.legendGap, { backgroundColor: c.inputBg }]} />
        <Text style={[styles.small, { color: c.mutedText }]}>Not rated</Text>
      </View>
    </GlassCard>
  );
}

type Colors = ReturnType<typeof useTheme>['theme']['colors'];

function levelColors(l: Level, c: Colors, dark: boolean): { bg: string; fg: string } {
  const fg = l === 'good' ? c.good : l === 'mid' ? c.warn : c.danger;
  return { fg, bg: tint(fg, dark ? 0.22 : 0.15) };
}

function TextHeatCell({ cell, column }: { cell: TextCell; column: string }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const col = cell.level ? levelColors(cell.level, c, theme.dark) : undefined;
  return (
    <View
      accessible
      accessibilityLabel={`${column}: ${cell.text ?? 'not given'}`}
      style={[styles.cell, { width: TEXT_W - 6, paddingHorizontal: 6 }, { backgroundColor: col ? col.bg : c.inputBg }]}
    >
      <Text numberOfLines={1} style={[styles.cellText, { color: col ? col.fg : c.mutedText }]}>
        {cell.text ?? '—'}
      </Text>
    </View>
  );
}

/** A grid row that highlights on hover and opens solutions when it has any. */
function RowShell({ children, onPress, label }: { children: React.ReactNode; onPress?: () => void; label: string }) {
  const { theme } = useTheme();
  const c = theme.colors;
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={onPress ? `${label}. View solutions` : label}
      style={({ hovered, pressed }: { pressed: boolean; hovered?: boolean }) => [
        styles.row,
        { borderBottomColor: c.glassBorder, borderBottomWidth: StyleSheet.hairlineWidth },
        (hovered || pressed) && { backgroundColor: c.inputBg },
      ]}
    >
      {children}
    </Pressable>
  );
}

function Title({ title, sub }: { title: string; sub?: string }) {
  const { theme } = useTheme();
  const c = theme.colors;
  return (
    <View style={styles.titleBlock}>
      <Text style={[styles.title, { color: c.text }]}>{title}</Text>
      {sub ? <Text style={[styles.body, { color: c.mutedText }]}>{sub}</Text> : null}
    </View>
  );
}

function Head({ label, width, left }: { label: string; width: number; left?: boolean }) {
  const { theme } = useTheme();
  return (
    <Text
      numberOfLines={1}
      style={[styles.head, { width, color: theme.colors.mutedText, textAlign: left ? 'left' : 'center' }]}
    >
      {label}
    </Text>
  );
}

const styles = StyleSheet.create({
  card: { marginTop: 16 },
  titleBlock: { gap: 4, marginBottom: 12 },
  title: { fontFamily: fonts.body, fontSize: 16, fontWeight: '700' },
  body: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
  hScroll: { flexGrow: 1 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, paddingHorizontal: 4, borderRadius: 6 },
  headRow: { borderBottomWidth: StyleSheet.hairlineWidth, paddingVertical: 8 },
  head: { fontFamily: fonts.body, fontSize: 11, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase', paddingHorizontal: 3 },
  nameCell: { paddingRight: 10, gap: 2 },
  name: { fontFamily: fonts.body, fontSize: 14, fontWeight: '600' },
  small: { fontFamily: fonts.body, fontSize: 11.5 },
  cell: { height: 34, marginHorizontal: 3, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  cellText: { fontFamily: fonts.body, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  score: { fontFamily: fonts.body, fontSize: 14, fontWeight: '700', textAlign: 'center', fontVariant: ['tabular-nums'] },
  legend: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 14 },
  legendGap: { marginLeft: 10 },
  swatch: { width: 18, height: 14, borderRadius: 3 },
});
