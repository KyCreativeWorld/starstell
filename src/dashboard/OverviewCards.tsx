/**
 * Overview cards: net value, unused
 * licenses and citation tiles, the executive summary, the lifecycle map, value
 * ranges and cost bars. Each is built only from data the report has; when the
 * data is missing the card says so and names what would fill it.
 */
import React, { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { useListStyle } from '../components/ui/listStyle';
import { fonts } from '../theme/themes';
import type { TabName } from '../components/Sidebar';
import { Badge, type BadgeTone } from '../components/ui/Badge';
import { ProgressBar, RangeBar } from '../components/ui/Bars';
import { EvidenceText } from '../evidence/EvidenceChip';
import { useEvidence } from '../evidence/EvidenceContext';
import { citedIds } from '../audit/reportCitations';
import { valueRange } from '../solutions/plan';
import { formatHours, formatMoney } from '../report/format';
import { planSummary } from '../report/solutions';
import type { Report } from '../report/types';
import type { Action, EconomicDecision } from '../engine/types';
import type { CardId } from './cards';
import { Frame, Kpi, Muted } from './CardFrame';

export const OVERVIEW_CARDS = new Set<CardId>([
  'netValue',
  'shelfware',
  'citationRate',
  'execSummary',
  'lifecycle',
  'valueRanges',
  'costBars',
]);

const money = (v: number | undefined) => formatMoney(v, true);
const signedMoney = (v: number) => (v < 0 ? `−${money(-v)}` : (money(v) ?? ''));

/** How the engine judged each workflow, as a short colored badge. */
const DECISION: Record<EconomicDecision, { label: string; tone: BadgeTone }> = {
  RECOMMENDED_AI_PILOT: { label: 'AI pilot', tone: 'green' },
  RECOMMENDED_PROCESS_FIX: { label: 'Process fix', tone: 'green' },
  FIX_HANDOFF_BEFORE_AI: { label: 'Fix handoff first', tone: 'red' },
  VETOED_REDESIGN_FIRST: { label: 'Vetoed', tone: 'red' },
  DEFER_LOW_ROI: { label: 'Deferred', tone: 'amber' },
  INSUFFICIENT_DATA: { label: 'Not enough data', tone: 'muted' },
};

/** The lifecycle stages in order, with one-line descriptions. Other stages follow. */
const STAGES: { key: string; sub: string }[] = [
  { key: 'Reach', sub: 'Awareness and outbound' },
  { key: 'Acquire', sub: 'Selection' },
  { key: 'Convert', sub: 'Commit and onboard' },
  { key: 'Expand', sub: 'Support and retention' },
  { key: 'Enabling Ops', sub: 'Finance, IT and compliance' },
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** The engine action behind a bottleneck, matched by workflow name. */
function actionFor(report: Report, name: string): Action | undefined {
  const n = norm(name);
  return report.engine?.actions.find((a) => norm(a.workflow) === n);
}

export function OverviewCard({
  id,
  report,
  onNavigate,
}: {
  id: CardId;
  report: Report;
  onNavigate: (tab: TabName) => void;
}) {
  switch (id) {
    case 'netValue':
      return <NetValue report={report} onPress={() => onNavigate('solutions')} />;
    case 'shelfware':
      return <Shelfware report={report} onPress={() => onNavigate('timelines')} />;
    case 'citationRate':
      return <CitationRate report={report} />;
    case 'execSummary':
      return <ExecSummary report={report} onPress={() => onNavigate('report')} />;
    case 'lifecycle':
      return <Lifecycle report={report} onPress={() => onNavigate('bottlenecks')} />;
    case 'valueRanges':
      return <ValueRanges report={report} onPress={() => onNavigate('solutions')} />;
    case 'costBars':
      return <CostBars report={report} onPress={() => onNavigate('bottlenecks')} />;
    default:
      return null;
  }
}

// ---------- Number tiles ----------

function NetValue({ report, onPress }: { report: Report; onPress: () => void }) {
  const s = planSummary(report);
  const ranges = s.plan.map((r) => valueRange(r.option)).filter((r) => !!r);
  const base = ranges.length ? ranges.reduce((n, r) => n + r.base, 0) : undefined;
  return (
    <Frame id="netValue" kind="kpi" onPress={onPress}>
      <Kpi
        value={base === undefined ? undefined : signedMoney(base)}
        caption={
          base === undefined
            ? 'Needs low / base / high value ranges for the solutions'
            : `Base case · ${ranges.length} of ${s.plan.length} ${s.planWord.toLowerCase()} solutions modeled`
        }
        tone={base !== undefined && base < 0 ? 'danger' : 'good'}
      />
    </Frame>
  );
}

function Shelfware({ report, onPress }: { report: Report; onPress: () => void }) {
  const licenses = report.engine?.licenses ?? [];
  const known = licenses.filter((l) => l.annual_reclaimable_usd !== null);
  const total = known.length ? known.reduce((n, l) => n + l.annual_reclaimable_usd!, 0) : undefined;
  const dormant = licenses.reduce((n, l) => n + (l.dormant_seats ?? 0), 0);
  return (
    <Frame id="shelfware" kind="kpi" onPress={onPress}>
      <Kpi
        value={money(total)}
        caption={
          total === undefined
            ? 'Needs license seats and 30-day usage data'
            : `A year · ${dormant} unused seat${dormant === 1 ? "" : "s"} to review at renewal`
        }
        tone="primary"
      />
    </Frame>
  );
}

function CitationRate({ report }: { report: Report }) {
  const { lookup } = useEvidence();
  const ids = useMemo(() => citedIds(report), [report]);
  const valid = ids.filter((id) => lookup(id)).length;
  return (
    <Frame id="citationRate" kind="kpi">
      <Kpi
        value={ids.length ? `${Math.round((valid / ids.length) * 100)}%` : undefined}
        caption={ids.length ? `${valid} of ${ids.length} evidence IDs found` : 'The report cites no evidence IDs'}
        tone={valid === ids.length ? 'good' : 'danger'}
      />
    </Frame>
  );
}

// ---------- Executive summary ----------

function sourceBadge(report: Report): string {
  if (report.audit?.kind === 'engine' || report.engine) return 'Starstell engine';
  if (report.audit?.kind === 'demo') return 'Demo audit';
  if (report.audit?.kind === 'full') return report.audit.model ? `AI audit · ${report.audit.model}` : 'AI audit';
  return 'From the report';
}

function ExecSummary({ report, onPress }: { report: Report; onPress: () => void }) {
  const { theme } = useTheme();
  const list = useListStyle();
  const c = theme.colors;
  const top = [...report.bottlenecks]
    .filter((b) => b.annualCost !== undefined)
    .sort((a, b) => b.annualCost! - a.annualCost!)
    .slice(0, 3);
  return (
      <Frame
        id="execSummary"
        kind="chart"
        title={report.client ? `Executive summary: ${report.client}` : undefined}
        right={<Badge label={sourceBadge(report)} tone="teal" />}
        onPress={onPress}
      >
        {report.executiveSummary ? (
          <EvidenceText text={report.executiveSummary} style={[styles.body, { color: c.text }]} />
        ) : (
          <Muted>Not available: the report has no executive summary.</Muted>
        )}
        {top.length ? (
          <View style={styles.bullets}>
            {top.map((b, i) => (
              <Text key={b.id} style={[styles.bullet, { color: c.text }, list.row(i, top.length)]}>
                {`${list.marker}  `}
                <Text style={styles.strong}>{b.name}</Text>
                {` costs ${money(b.annualCost)} a year`}
                {b.totalHours !== undefined ? ` (${formatHours(b.totalHours)} lost)` : ''}.
              </Text>
            ))}
          </View>
        ) : null}
        {report.decisionRequested ? (
          <EvidenceText
            text={`Decision requested: ${report.decisionRequested}`}
            style={[styles.small, { color: c.mutedText }]}
          />
        ) : null}
      </Frame>
  );
}

// ---------- Lifecycle map ----------

function Lifecycle({ report, onPress }: { report: Report; onPress: () => void }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const actions = report.engine?.actions ?? [];
  const extra = [...new Set(actions.map((a) => a.stage))].filter((s) => !STAGES.some((st) => st.key === s));
  const stages = [...STAGES, ...extra.map((key) => ({ key, sub: '' }))];
  return (
    <Frame id="lifecycle" kind="chart" onPress={onPress}>
      {!actions.length ? (
        <Muted>
          Not available: this needs each workflow&apos;s lifecycle stage (Reach, Acquire, Convert, Expand, Enabling
          Ops), which a Starstell engine audit reads from the policy file.
        </Muted>
      ) : (
        <View style={styles.stages}>
          {stages.map((st) => {
            const items = actions.filter((a) => a.stage === st.key);
            const knot = st.key === 'Convert';
            return (
              <View
                key={st.key}
                style={[styles.stage, { backgroundColor: c.inputBg, borderColor: knot ? c.primary : c.inputBorder }]}
              >
                <Text style={[styles.stageKey, { color: c.primary }]}>{st.key}</Text>
                {st.sub ? <Text style={[styles.small, { color: c.mutedText }]}>{st.sub}</Text> : null}
                {items.length ? (
                  items.map((a) => {
                    const hours = report.engine?.workflows[a.workflow]?.metrics?.median_elapsed_hours;
                    return (
                      <View key={a.workflow} style={[styles.flow, { backgroundColor: c.background, borderColor: c.inputBorder }]}>
                        <Text numberOfLines={2} style={[styles.flowName, { color: c.text }]}>
                          {a.workflow}
                        </Text>
                        <View style={styles.flowRow}>
                          <Badge {...DECISION[a.economic_decision]} />
                          {typeof hours === 'number' ? (
                            <Text style={[styles.tiny, { color: c.mutedText }]}>{`${Math.round(hours * 10) / 10} h`}</Text>
                          ) : null}
                        </View>
                      </View>
                    );
                  })
                ) : (
                  <Text style={[styles.small, { color: c.mutedText }]}>No workflow here</Text>
                )}
              </View>
            );
          })}
        </View>
      )}
    </Frame>
  );
}

// ---------- Value ranges ----------

function ValueRanges({ report, onPress }: { report: Report; onPress: () => void }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const s = planSummary(report);
  const rows = s.plan
    .map((r) => ({ r, range: valueRange(r.option) }))
    .filter((x): x is { r: (typeof s.plan)[number]; range: NonNullable<ReturnType<typeof valueRange>> } => !!x.range)
    .slice(0, 6);
  const min = Math.min(0, ...rows.map((x) => x.range.low));
  const max = Math.max(0, ...rows.map((x) => x.range.high));
  return (
    <Frame id="valueRanges" kind="chart" onPress={onPress}>
      {!rows.length ? (
        <Muted>
          Not available: this needs a low / base / high value for each solution, such as the 3-year net value range a
          Starstell engine audit models.
        </Muted>
      ) : (
        <View style={styles.list}>
          <Text style={[styles.small, { color: c.mutedText }]}>
            Low to high outcome for each {s.planWord.toLowerCase()} solution; the dot is the base case.
          </Text>
          {rows.map(({ r, range }) => (
            <View key={r.key}>
              <View style={styles.between}>
                <Text numberOfLines={1} style={[styles.flowName, styles.grow, { color: c.text }]}>
                  {r.option.name}
                </Text>
                <Text style={[styles.small, styles.strong, { color: range.base < 0 ? c.danger : c.good }]}>
                  {signedMoney(range.base)}
                </Text>
              </View>
              <Text numberOfLines={1} style={[styles.tiny, { color: c.mutedText }]}>
                {`${range.label} · fixes ${r.bottleneck.name}`}
              </Text>
              <RangeBar
                low={range.low}
                base={range.base}
                high={range.high}
                min={min}
                max={max}
                format={signedMoney}
                footer={r.option.payback ? `Payback: ${r.option.payback}` : undefined}
              />
            </View>
          ))}
        </View>
      )}
    </Frame>
  );
}

// ---------- Cost bars ----------

function CostBars({ report, onPress }: { report: Report; onPress: () => void }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const rows = report.bottlenecks
    .filter((b) => b.annualCost !== undefined)
    .sort((a, b) => b.annualCost! - a.annualCost!)
    .slice(0, 8);
  const top = rows[0]?.annualCost ?? 1;
  const colorFor = (name: string) => {
    const d = actionFor(report, name)?.economic_decision;
    if (d === 'RECOMMENDED_AI_PILOT' || d === 'RECOMMENDED_PROCESS_FIX') return c.good;
    if (d === 'VETOED_REDESIGN_FIRST' || d === 'FIX_HANDOFF_BEFORE_AI') return c.danger;
    if (d === 'DEFER_LOW_ROI') return c.warn;
    return c.primary;
  };
  return (
    <Frame id="costBars" kind="chart" onPress={onPress}>
      {!rows.length ? (
        <Muted>Not available: this needs an annual cost for each bottleneck.</Muted>
      ) : (
        <View style={styles.list}>
          {report.engine ? (
            <Text style={[styles.small, { color: c.mutedText }]}>
              Green: recommended fix · Red: fix the process first · Amber: deferred
            </Text>
          ) : null}
          {rows.map((b) => (
            <View key={b.id} style={styles.barRow}>
              <View style={styles.between}>
                <Text numberOfLines={1} style={[styles.flowName, styles.grow, { color: c.text }]}>
                  {b.name}
                </Text>
                <Text style={[styles.small, { color: c.mutedText }]}>
                  {[`${money(b.annualCost)}/yr`, b.totalHours !== undefined ? formatHours(b.totalHours) : undefined]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
              <ProgressBar
                value={Math.max(0.04, b.annualCost! / top)}
                color={colorFor(b.name)}
                height={10}
                label={`${b.name}: ${money(b.annualCost)} a year`}
              />
            </View>
          ))}
        </View>
      )}
    </Frame>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  grow: { flex: 1 },
  body: { fontFamily: fonts.body, fontSize: 14, lineHeight: 21 },
  small: { fontFamily: fonts.body, fontSize: 12, lineHeight: 17 },
  tiny: { fontFamily: fonts.body, fontSize: 11 },
  strong: { fontWeight: '700' },
  bullets: { gap: 5 },
  bullet: { fontFamily: fonts.body, fontSize: 13.5, lineHeight: 19 },
  stages: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  stage: { flexGrow: 1, flexBasis: 170, minWidth: 150, borderWidth: 1, borderRadius: 12, padding: 12, gap: 6 },
  stageKey: { fontFamily: fonts.body, fontSize: 10.5, fontWeight: '700', letterSpacing: 0.9, textTransform: 'uppercase' },
  flow: { borderWidth: 1, borderRadius: 8, padding: 8, gap: 5 },
  flowName: { fontFamily: fonts.body, fontSize: 12.5, fontWeight: '700' },
  flowRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  list: { gap: 14 },
  between: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  barRow: { gap: 5 },
});
