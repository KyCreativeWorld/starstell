import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ScrollView,
  ScrollViewInstance,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';
import { GlassButton, GlassCard } from '../components/Glass';
import { PAGE_MAX_WIDTH, PageHeader } from '../components/PageHeader';
import { EstimateBanner } from '../components/EstimateBanner';
import { NoReportPanel } from '../components/NoReportPanel';
import { Segmented } from '../components/Segmented';
import { useToast } from '../components/Toast';
import { Badge } from '../components/ui/Badge';
import { KpiTile } from '../components/ui/KpiTile';
import { RangeBar } from '../components/ui/Bars';
import { EvidenceText } from '../evidence/EvidenceChip';
import { sidebarWidthFor } from '../components/Sidebar';
import { useReport } from '../report/ReportContext';
import { formatHours, formatMoney } from '../report/format';
import { feasibilityLevel } from '../report/filters';
import { paybackMonth, savingsCurve, solutionRows, sumOf, type SolutionRow } from '../report/solutions';
import type { Bottleneck } from '../report/types';
import { solutionKind, valueRange } from '../solutions/plan';
import { RoadmapCard } from '../solutions/RoadmapCard';
import { type Decision, useSolutionDecisions } from '../solutions/useDecisions';

const GAP = 16;
const MAX_WIDTH = PAGE_MAX_WIDTH;
const SIDE_PADDING = 16;

type Filter = 'all' | 'ai' | 'process' | 'reskilling' | 'deferred';

export interface SolutionFocus {
  key?: string;
  bottleneckId?: string;
}

/** Solutions tab: every solution option, grouped by bottleneck, with Approve / Defer and a 90-day plan. */
export function SolutionsScreen({
  focusKey,
  onOpenReport,
  onStartAudit,
  onFullAudit,
}: {
  /** A solution (key) or a bottleneck's group (bottleneckId) to scroll to. A new object scrolls again. */
  focusKey?: SolutionFocus | null;
  onOpenReport: () => void;
  onStartAudit: () => void;
  onFullAudit?: () => void;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const { report } = useReport();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const available = windowWidth - sidebarWidthFor(windowWidth) - insets.left - insets.right;
  const contentWidth = Math.min(available, MAX_WIDTH) - SIDE_PADDING * 2;
  const twoCol = contentWidth >= 720;
  const half = twoCol ? (contentWidth - GAP) / 2 : contentWidth;

  const [filter, setFilter] = useState<Filter>('all');
  const rows = useMemo(() => (report ? solutionRows(report) : []), [report]);
  const { decisions, setDecision } = useSolutionDecisions(report);

  const matches = (r: SolutionRow, f: Filter) => {
    if (f === 'all') return true;
    if (f === 'deferred') return decisions[r.key] === 'deferred';
    return solutionKind(r.option) === f;
  };

  // The solution or group to scroll to: from search (focusKey) or a click on the 90-day plan.
  const [focus, setFocus] = useState<SolutionFocus | null | undefined>(focusKey);
  const [prevFocusKey, setPrevFocusKey] = useState(focusKey);
  if (focusKey !== prevFocusKey) {
    setPrevFocusKey(focusKey);
    setFocus(focusKey);
  }
  // Jumping to a solution the filter hides switches the filter back to All.
  const [prevFocus, setPrevFocus] = useState(focus);
  if (focus !== prevFocus) {
    setPrevFocus(focus);
    const hidden = focus?.bottleneckId
      ? !rows.some((r) => r.bottleneck.id === focus.bottleneckId && matches(r, filter))
      : rows.some((r) => r.key === focus?.key && !matches(r, filter));
    if (hidden && filter !== 'all') setFilter('all');
  }

  // Scroll to the focused solution once it has been laid out.
  const scrollRef = useRef<ScrollViewInstance>(null);
  const listY = useRef(0);
  const groupY = useRef(new Map<string, number>());
  const gridY = useRef(new Map<string, number>());
  const cardY = useRef(new Map<string, number>());
  const handledFocus = useRef<typeof focus>(null);
  const [layoutTick, setLayoutTick] = useState(0);
  useEffect(() => {
    if (!focus || handledFocus.current === focus) return;
    if (focus.bottleneckId) {
      const g = groupY.current.get(focus.bottleneckId);
      if (g === undefined) return;
      handledFocus.current = focus;
      scrollRef.current?.scrollTo({ y: Math.max(0, listY.current + g - 12), animated: true });
      return;
    }
    const row = rows.find((r) => r.key === focus.key);
    if (!row) return;
    const bid = row.bottleneck.id;
    const g = groupY.current.get(bid);
    const gy = gridY.current.get(bid);
    const cy = focus.key ? cardY.current.get(focus.key) : undefined;
    if (g === undefined || gy === undefined || cy === undefined) return;
    handledFocus.current = focus;
    scrollRef.current?.scrollTo({ y: Math.max(0, listY.current + g + gy + cy - 12), animated: true });
  }, [focus, rows, layoutTick, filter]);
  const bump = () => {
    if (focus && handledFocus.current !== focus) setLayoutTick((t) => t + 1);
  };

  if (!report) {
    return (
      <ScrollView contentContainerStyle={styles.scroll}>
        <PageHeader title="Solutions" eyebrow="Fixes" />
        <NoReportPanel what="This page compares a report's solution options, costs and savings." onUpload={onOpenReport} onAudit={onStartAudit} />
      </ScrollView>
    );
  }

  const decide = (r: SolutionRow, d: Decision | null) => {
    setDecision(r.key, d);
    toast(d === 'approved' ? `Approved: ${r.option.name}` : d === 'deferred' ? `Deferred: ${r.option.name}` : `Choice cleared: ${r.option.name}`);
  };

  const recommended = rows.filter((r) => r.option.recommended);
  const approved = rows.filter((r) => decisions[r.key] === 'approved');
  // Without approvals, fall back to the report's picks (minus any the user deferred).
  const recommendedKept = recommended.filter((r) => decisions[r.key] !== 'deferred');
  const planSource: 'approved' | 'recommended' | 'none' = approved.length ? 'approved' : recommendedKept.length ? 'recommended' : 'none';
  const planRows = approved.length ? approved : recommendedKept;

  // Headline numbers: the approved plan, else the recommended one, else every solution.
  const kpiRows = planRows.length ? planRows : rows;
  const kpiWord = approved.length ? 'Approved plan' : recommendedKept.length ? 'Recommended plan' : 'All solutions';
  const upfront = sumOf(kpiRows.map((r) => r.upfront));
  const savings = sumOf(kpiRows.map((r) => r.savings));
  const curve = savingsCurve(kpiRows);
  const pb = paybackMonth(curve);
  const payback = !curve.length ? undefined : pb === undefined ? 'Over 3 years' : pb < 1 ? 'Under 1 month' : `${Math.ceil(pb)} months`;

  const counts: Record<Filter, number> = {
    all: rows.length,
    ai: rows.filter((r) => matches(r, 'ai')).length,
    process: rows.filter((r) => matches(r, 'process')).length,
    reskilling: rows.filter((r) => matches(r, 'reskilling')).length,
    deferred: rows.filter((r) => matches(r, 'deferred')).length,
  };
  const filterOptions: { key: Filter; label: string }[] = [
    { key: 'all', label: `All (${counts.all})` },
    { key: 'ai', label: `AI pilots (${counts.ai})` },
    { key: 'process', label: `Process (${counts.process})` },
    ...(counts.reskilling ? [{ key: 'reskilling' as Filter, label: `Reskilling (${counts.reskilling})` }] : []),
    { key: 'deferred', label: `Deferred (${counts.deferred})` },
  ];

  const byCost = [...report.bottlenecks].sort((a, b) => (b.annualCost ?? -1) - (a.annualCost ?? -1));
  const groups = byCost
    .map((b) => ({ b, rows: rows.filter((r) => r.bottleneck.id === b.id && matches(r, filter)) }))
    .filter((g) => g.rows.length > 0);

  // One shared scale so value ranges line up across cards.
  const ranges = rows.map((r) => valueRange(r.option)).filter((v) => v !== undefined);
  const rangeMin = ranges.length ? Math.min(0, ...ranges.map((v) => v.low)) : 0;
  const rangeMax = ranges.length ? Math.max(0, ...ranges.map((v) => v.high)) : 0;

  return (
    <ScrollView ref={scrollRef} contentContainerStyle={styles.scroll}>
      <PageHeader
        title="Solutions" eyebrow="Fixes"
        subtitle={`${rows.length} solution${rows.length === 1 ? '' : 's'} across ${
          report.bottlenecks.filter((b) => b.options.length).length
        } bottlenecks · ${recommended.length} recommended · ${approved.length} approved`}
      />
      <EstimateBanner onFullAudit={onFullAudit} />

      <View style={styles.kpis}>
        <KpiTile label="Upfront cost" value={formatMoney(upfront, true)} hint={kpiWord} hintTone="muted" />
        <KpiTile label="Savings per year" value={formatMoney(savings, true)} hint={kpiWord} hintTone="good" />
        <KpiTile label="Pays for itself in" value={payback} hint={kpiWord} hintTone="muted" />
      </View>

      <RoadmapCard rows={planRows} source={planSource} onSelect={(key) => setFocus({ key })} />

      <View
        style={styles.listHead}
        onLayout={(e) => {
          listY.current = e.nativeEvent.layout.y;
          bump();
        }}
      >
        <Text style={[styles.sectionTitle, { color: c.text }]}>Solutions by bottleneck</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          <Segmented options={filterOptions} value={filter} onChange={setFilter} label="Show solutions" />
        </ScrollView>
      </View>

      <View>
        {groups.map(({ b, rows: gr }) => (
          <View
            key={b.id}
            style={styles.group}
            onLayout={(e) => {
              groupY.current.set(b.id, e.nativeEvent.layout.y);
              bump();
            }}
          >
            <GroupHeader b={b} highlighted={focus?.bottleneckId === b.id} />
            <View
              style={styles.cards}
              onLayout={(e) => {
                gridY.current.set(b.id, e.nativeEvent.layout.y);
                bump();
              }}
            >
              {gr.map((r) => (
                <View
                  key={r.key}
                  style={{ width: half }}
                  onLayout={(e) => {
                    cardY.current.set(r.key, e.nativeEvent.layout.y);
                    bump();
                  }}
                >
                  <SolutionCard
                    row={r}
                    highlighted={focus?.key === r.key}
                    decision={decisions[r.key]}
                    onDecide={(d) => decide(r, d)}
                    rangeMin={rangeMin}
                    rangeMax={rangeMax}
                  />
                </View>
              ))}
            </View>
          </View>
        ))}
        {!groups.length ? (
          <GlassCard style={styles.emptyCard}>
            <Text style={[styles.body, { color: c.mutedText }]}>
              {filter === 'deferred' ? 'You haven’t deferred any solutions.' : 'No solutions match this filter.'}
            </Text>
          </GlassCard>
        ) : null}
      </View>
    </ScrollView>
  );
}

function GroupHeader({ b, highlighted }: { b: Bottleneck; highlighted: boolean }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const meta = [
    b.annualCost !== undefined ? `${formatMoney(b.annualCost, true)}/yr` : undefined,
    formatHours(b.totalHours),
    feasibilityLevel(b.feasibility) ? `${feasibilityLevel(b.feasibility)} feasibility` : undefined,
  ].filter(Boolean);
  return (
    <View style={styles.groupHead}>
      <View style={styles.groupTitleRow}>
        <Text style={[styles.groupTitle, { color: highlighted ? c.primary : c.text }]}>{b.name}</Text>
        <Text style={[styles.groupMeta, { color: c.mutedText }]}>{meta.join(' · ')}</Text>
      </View>
      {b.recommendation ? (
        <View style={[styles.recommendation, { borderLeftColor: c.primary }]}>
          <EvidenceText text={b.recommendation} style={[styles.recommendationText, { color: c.mutedText }]} />
        </View>
      ) : null}
    </View>
  );
}

function SolutionCard({
  row,
  highlighted,
  decision,
  onDecide,
  rangeMin,
  rangeMax,
}: {
  row: SolutionRow;
  highlighted: boolean;
  decision?: Decision;
  onDecide: (d: Decision | null) => void;
  rangeMin: number;
  rangeMax: number;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const o = row.option;
  const range = valueRange(o);
  const metrics: [string, string | undefined][] = [
    ['Upfront cost', o.upfrontCost],
    ['Ongoing cost', o.ongoingCost],
    ['Annual savings', o.annualSavings],
    ['Payback', o.payback],
    ['Hours saved', o.hoursSaved],
    ['Time to implement', o.implementationTime],
    ['Effort', o.effort],
    ['Governance risk', o.governanceRisk],
  ];
  const shown = metrics.filter(([, v]) => v);
  return (
    <GlassCard
      style={[
        styles.solution,
        highlighted && { borderColor: c.primary, borderWidth: 2 },
        decision === 'deferred' && { opacity: 0.8 },
      ]}
    >
      <View style={styles.solutionTop}>
        <Text style={[styles.optionLetter, { color: c.mutedText }]}>Option {o.letter}</Text>
        <View style={styles.badges}>
          {decision === 'approved' ? <Badge label="Approved" tone="green" /> : null}
          {decision === 'deferred' ? <Badge label="Deferred" tone="amber" /> : null}
          {o.recommended ? (
            <Badge label="Recommended" tone="teal" />
          ) : o.alsoSuggested ? (
            <Badge label="Also suggested" tone="muted" />
          ) : null}
        </View>
      </View>
      <Text style={[styles.solutionName, { color: c.text }]}>{o.name}</Text>
      {o.type ? <Text style={[styles.solutionType, { color: c.primary }]}>{o.type}</Text> : null}
      {o.howItSolves ? <EvidenceText text={o.howItSolves} style={[styles.body, { color: c.text }]} /> : null}
      {range ? (
        <View style={styles.range}>
          <Text style={[styles.metricLabel, { color: c.mutedText }]}>{range.label} (low · likely · high)</Text>
          <RangeBar
            low={range.low}
            base={range.base}
            high={range.high}
            min={rangeMin}
            max={rangeMax}
            format={(n) => formatMoney(n, true) ?? ''}
          />
        </View>
      ) : null}
      {shown.length ? (
        <View style={[styles.metrics, { borderTopColor: c.glassBorder }]}>
          {shown.map(([label, v]) => (
            <View key={label} style={styles.metric}>
              <Text style={[styles.metricLabel, { color: c.mutedText }]}>{label}</Text>
              <Text style={[styles.metricValue, { color: c.text }]}>{v}</Text>
            </View>
          ))}
        </View>
      ) : null}
      {o.vendors ? <Detail label="Vendors / programs" text={o.vendors} /> : null}
      {o.risks ? <Detail label="Risks & dependencies" text={o.risks} /> : null}
      <View style={[styles.actions, { borderTopColor: c.glassBorder }]}>
        {decision === 'approved' ? (
          <GlassButton label="Undo" size="sm" variant="ghost" onPress={() => onDecide(null)} accessibilityLabel={`Undo approval of ${o.name}`} />
        ) : (
          <GlassButton label="Approve" size="sm" onPress={() => onDecide('approved')} accessibilityLabel={`Approve ${o.name}`} />
        )}
        {decision === 'deferred' ? (
          <GlassButton label="Undo" size="sm" variant="ghost" onPress={() => onDecide(null)} accessibilityLabel={`Undo deferring ${o.name}`} />
        ) : (
          <GlassButton label="Defer" size="sm" variant="ghost" onPress={() => onDecide('deferred')} accessibilityLabel={`Defer ${o.name}`} />
        )}
      </View>
    </GlassCard>
  );
}

function Detail({ label, text }: { label: string; text: string }) {
  const { theme } = useTheme();
  const c = theme.colors;
  return (
    <View style={styles.detail}>
      <Text style={[styles.metricLabel, { color: c.mutedText }]}>{label}</Text>
      <EvidenceText text={text} style={[styles.detailText, { color: c.text }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: {
    width: '100%',
    maxWidth: MAX_WIDTH,
    alignSelf: 'center',
    paddingHorizontal: SIDE_PADDING,
    paddingTop: 24,
    paddingBottom: 40,
  },
  body: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  kpis: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP, marginBottom: GAP },
  listHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 8,
    marginBottom: 8,
  },
  sectionTitle: { fontFamily: fonts.display, fontSize: 24 },
  filterRow: { flexGrow: 0 },
  emptyCard: { padding: 18, marginTop: 12 },
  group: { marginTop: 20 },
  groupHead: { marginBottom: 12, gap: 8 },
  groupTitleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 12, rowGap: 2 },
  groupTitle: { fontFamily: fonts.body, fontSize: 18, fontWeight: '700' },
  groupMeta: { fontFamily: fonts.body, fontSize: 13 },
  recommendation: { borderLeftWidth: 3, paddingLeft: 10 },
  recommendationText: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
  cards: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  solution: { padding: 18, gap: 8 },
  solutionTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  badges: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6, flexShrink: 1 },
  optionLetter: { fontFamily: fonts.body, fontSize: 12, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase' },
  solutionName: { fontFamily: fonts.body, fontSize: 17, fontWeight: '700' },
  solutionType: { fontFamily: fonts.body, fontSize: 13, fontWeight: '600' },
  range: { gap: 4, marginTop: 4 },
  metrics: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 10,
    borderTopWidth: 1,
    paddingTop: 12,
    marginTop: 4,
  },
  metric: { width: '50%', paddingRight: 8, gap: 2 },
  metricLabel: { fontFamily: fonts.body, fontSize: 11, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase' },
  metricValue: { fontFamily: fonts.body, fontSize: 14 },
  detail: { gap: 2, marginTop: 4 },
  detailText: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19 },
  actions: { flexDirection: 'row', gap: 8, borderTopWidth: 1, paddingTop: 12, marginTop: 6 },
});
