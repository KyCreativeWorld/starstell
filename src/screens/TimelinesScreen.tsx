/**
 * Timelines tab: how work time is spent, per team, from the loaded report's
 * full-audit data (report.timelines):
 *   - calendar load: when in the workday people have something on the calendar
 *     (Step 1's calendar events, averaged over the weekdays in the data);
 *   - allocation: hours by task type, including Unclassified and unbooked
 *     capacity (Step 4's time allocation);
 *   - hours lost to bottlenecks per week (the report's team table).
 * Teams only, never individuals; teams under the minimum size are left out.
 * Also: unused software seats, when the audit had license data.
 */
import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeContext";
import { fonts } from "../theme/themes";
import { GlassCard } from "../components/Glass";
import { PAGE_MAX_WIDTH, PageHeader } from "../components/PageHeader";
import { useReport } from "../report/ReportContext";
import { formatHours } from "../report/format";
import type {
  AllocationShare,
  Team,
  TeamTimeline,
  TeamTimelines,
} from "../report/types";
import { LicenseCard } from "../timelines/LicenseCard";
import {
  type CategoryColors,
  categoryColors,
  categoryLabel,
  orderAllocation,
  TIMELINE_COLORS,
  UNBOOKED,
  UNCLASSIFIED,
} from "../timelines/colors";

const SIDE_PADDING = 16;

/** 540 → "9am", 570 → "9:30am". */
function formatClock(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const h12 = ((h + 11) % 12) + 1;
  return `${h12}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
}

const pctText = (share: number) => `${Math.round(share * 100)}%`;
const hoursText = (h: number) => `${Math.round(h).toLocaleString("en-US")} h`;

const useCategoryColors = (t: TeamTimelines) =>
  useMemo(() => categoryColors(t), [t]);
const ordered = orderAllocation;

export function TimelinesScreen() {
  const { theme } = useTheme();
  const c = theme.colors;
  const { report } = useReport();
  const t = report?.timelines;

  return (
    <ScrollView contentContainerStyle={styles.scroll}>
      <PageHeader
        title="Timelines" eyebrow="How time is spent"
        subtitle={
          t
            ? `How work time is spent by team · ${t.window ? `calendar ${t.window.from} to ${t.window.to}` : "from the full audit"}`
            : "How work time is spent by team"
        }
      />
      {t ? (
        <Timelines t={t} teams={report?.teams ?? []} />
      ) : (
        <GlassCard style={styles.card}>
          <CardHead title="No timeline data in this report" />
          <Text style={[styles.body, { color: c.mutedText }]}>
            Timelines come from a full audit run in the app: when in the day
            each team has meetings (from calendar data) and how its hours split
            across kinds of work (from time entries). Run one from New audit
            with a folder that includes calendar exports or timesheets.
          </Text>
        </GlassCard>
      )}
      <LicenseCard licenses={report?.engine?.licenses} />
    </ScrollView>
  );
}

function Timelines({ t, teams }: { t: TeamTimelines; teams: Team[] }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const colors = useCategoryColors(t);
  const lostFor = (name: string) =>
    teams.find((x) => x.name.trim().toLowerCase() === name.trim().toLowerCase())
      ?.hoursLost;
  const withAllocation = t.teams.filter((x) => x.allocation?.length);
  const notes = [
    t.hiddenTeams
      ? `${t.hiddenTeams} team${t.hiddenTeams === 1 ? "" : "s"} under ${t.minTeamSize} people ${t.hiddenTeams === 1 ? "is" : "are"} left out to protect privacy.`
      : null,
    t.teams.some((x) => x.lowConfidence)
      ? 'Teams marked "low confidence" have over 20% of their hours unclassified.'
      : null,
    t.shareOf === "logged"
      ? "Capacity was missing for some teams, so shares are of logged hours and unbooked time isn’t shown."
      : null,
  ].filter((n): n is string => !!n);

  return (
    <>
      {t.company?.calendarLoad ? (
        <GlassCard style={styles.card}>
          <CardHead
            title="Whole company"
            sub={`${t.company.people} people · share with a calendar event, average of ${t.workdays} weekday${t.workdays === 1 ? "" : "s"}`}
          />
          <LoadChart t={t} load={t.company.calendarLoad} />
        </GlassCard>
      ) : null}

      {withAllocation.length ? (
        <GlassCard style={styles.card}>
          <CardHead
            title="Compare teams"
            sub={
              t.shareOf === "capacity"
                ? "Hours by kind of work, as a share of each team’s capacity"
                : "Hours by kind of work, as a share of logged hours"
            }
          />
          <CompareTeams
            rows={withAllocation}
            colors={colors}
            lostFor={lostFor}
          />
        </GlassCard>
      ) : null}

      {t.teams.map((team) => (
        <TeamCard
          key={team.name}
          t={t}
          team={team}
          colors={colors}
          lost={lostFor(team.name)}
        />
      ))}

      {notes.length ? (
        <View style={styles.notes}>
          {notes.map((n) => (
            <Text key={n} style={[styles.note, { color: c.mutedText }]}>
              {n}
            </Text>
          ))}
        </View>
      ) : null}
    </>
  );
}

function CardHead({
  title,
  sub,
  right,
}: {
  title: string;
  sub?: string;
  right?: React.ReactNode;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  return (
    <View style={styles.head}>
      <View style={styles.flex}>
        <Text style={[styles.cardTitle, { color: c.text }]}>{title}</Text>
        {sub ? (
          <Text style={[styles.cardSub, { color: c.mutedText }]}>{sub}</Text>
        ) : null}
      </View>
      {right}
    </View>
  );
}

/** One column per slot of the workday: the share of people with something on the calendar. */
function LoadChart({ t, load }: { t: TeamTimelines; load: number[] }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const [active, setActive] = useState<number | null>(null);
  const startOf = (i: number) => t.dayStart + i * t.slotMinutes;
  const span = t.dayEnd - t.dayStart;
  const peak = load.reduce((best, v, i) => (v > load[best] ? i : best), 0);
  const max = Math.max(...load, 0.01);
  const ticks: number[] = [];
  for (let m = t.dayStart; m <= t.dayEnd; m += 120) ticks.push(m);

  return (
    <View style={styles.chartWrap}>
      <Text
        style={[
          styles.detail,
          { color: active !== null ? c.text : c.mutedText },
        ]}
        numberOfLines={1}
      >
        {active !== null
          ? `${formatClock(startOf(active))}–${formatClock(startOf(active) + t.slotMinutes)} · ${pctText(load[active])} of people on a calendar event`
          : load[peak] > 0
            ? `Busiest at ${formatClock(startOf(peak))}: ${pctText(load[peak])} of people on a calendar event. Hover or tap a time for details.`
            : "Hover or tap a time for details."}
      </Text>
      <View style={styles.columns}>
        {load.map((v, i) => (
          <Pressable
            key={i}
            onHoverIn={() => setActive(i)}
            onHoverOut={() => setActive((x) => (x === i ? null : x))}
            onPress={() => setActive((x) => (x === i ? null : i))}
            accessibilityRole="button"
            accessibilityLabel={`${formatClock(startOf(i))}, ${pctText(v)} on a calendar event`}
            style={styles.column}
          >
            <View
              style={[
                styles.columnInner,
                { backgroundColor: c.inputBg },
                active !== null && active !== i && styles.dim,
              ]}
            >
              <View
                style={{
                  height: `${(v / max) * 100}%`,
                  backgroundColor: TIMELINE_COLORS.load,
                  borderRadius: 3,
                }}
              />
            </View>
          </Pressable>
        ))}
      </View>
      <View style={styles.ticks}>
        {ticks.map((m) => (
          <Text
            key={m}
            style={[
              styles.tick,
              {
                left: `${((m - t.dayStart) / span) * 100}%`,
                color: c.mutedText,
              },
            ]}
          >
            {formatClock(m)}
          </Text>
        ))}
      </View>
      <Text style={[styles.axisNote, { color: c.mutedText }]}>
        Tallest column = {pctText(max)} of people
      </Text>
    </View>
  );
}

type Colors = CategoryColors;

/** One stacked bar for a team's allocation. Unbooked capacity is an outlined gap. */
function AllocationBar({
  allocation,
  colors,
  label,
  active,
  onActive,
}: {
  allocation: AllocationShare[];
  colors: Colors;
  label: string;
  active: string | null;
  onActive: (category: string | null) => void;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const rows = ordered(allocation, colors.ranked).filter((a) => a.share > 0);
  const total = rows.reduce((s, a) => s + a.share, 0) || 1;
  return (
    <View style={styles.bar}>
      {rows.map((a) => {
        const fill = colors.colorOf(a.category);
        return (
          <Pressable
            key={a.category}
            onHoverIn={() => onActive(a.category)}
            onHoverOut={() => onActive(null)}
            onPress={() => onActive(active === a.category ? null : a.category)}
            accessibilityRole="button"
            accessibilityLabel={`${label}, ${categoryLabel(a.category)}, ${pctText(a.share)}`}
            style={[styles.segWrap, { flex: a.share / total }]}
          >
            <View
              style={[
                styles.seg,
                fill
                  ? { backgroundColor: fill }
                  : {
                      borderWidth: 1.5,
                      borderStyle: "dashed",
                      borderColor: c.mutedText,
                    },
                active && active !== a.category && styles.dim,
              ]}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

function AllocationLegend({
  colors,
  categories,
}: {
  colors: Colors;
  categories: string[];
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const has = (k: string) => categories.includes(k);
  const others = colors.ranked.slice(2).filter(has);
  const items: { key: string; label: string; fill: string | null }[] = [
    ...colors.ranked
      .slice(0, 2)
      .filter(has)
      .map((k) => ({
        key: k,
        label: categoryLabel(k),
        fill: colors.colorOf(k),
      })),
    ...(others.length
      ? [
          {
            key: "other",
            label:
              others.length === 1
                ? categoryLabel(others[0])
                : "Other task types",
            fill: TIMELINE_COLORS.other,
          },
        ]
      : []),
    ...(has(UNCLASSIFIED)
      ? [
          {
            key: UNCLASSIFIED,
            label: "Unclassified",
            fill: TIMELINE_COLORS.unclassified,
          },
        ]
      : []),
    ...(has(UNBOOKED)
      ? [{ key: UNBOOKED, label: "Unbooked", fill: null }]
      : []),
    { key: "lost", label: "Lost to bottlenecks", fill: TIMELINE_COLORS.lost },
  ];
  return (
    <View style={styles.legend}>
      {items.map((i) => (
        <View key={i.key} style={styles.legendItem}>
          <View
            style={[
              styles.swatch,
              i.fill
                ? { backgroundColor: i.fill }
                : {
                    borderWidth: 1.5,
                    borderStyle: "dashed",
                    borderColor: c.mutedText,
                  },
            ]}
          />
          <Text style={[styles.legendText, { color: c.text }]}>{i.label}</Text>
        </View>
      ))}
    </View>
  );
}

function LostValue({ lost }: { lost: number | undefined }) {
  const { theme } = useTheme();
  return lost !== undefined ? (
    <Text style={[styles.lost, { color: TIMELINE_COLORS.lost }]}>
      {formatHours(lost)} lost
    </Text>
  ) : (
    <Text style={[styles.lost, { color: theme.colors.mutedText }]}>—</Text>
  );
}

function CompareTeams({
  rows,
  colors,
  lostFor,
}: {
  rows: TeamTimeline[];
  colors: Colors;
  lostFor: (name: string) => number | undefined;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const [active, setActive] = useState<{
    team: string;
    category: string;
  } | null>(null);
  const a = active
    ? rows
        .find((r) => r.name === active.team)
        ?.allocation?.find((x) => x.category === active.category)
    : null;
  const categories = [
    ...new Set(
      rows.flatMap((r) => (r.allocation ?? []).map((x) => x.category)),
    ),
  ];

  return (
    <View style={styles.compare}>
      <Text
        style={[styles.detail, { color: a ? c.text : c.mutedText }]}
        numberOfLines={1}
      >
        {a && active
          ? `${active.team} · ${categoryLabel(a.category)} · ${hoursText(a.hours)} · ${pctText(a.share)}`
          : "Hover or tap a bar segment for details."}
      </Text>
      {rows.map((r) => (
        <View key={r.name} style={styles.compareRow}>
          <Text
            style={[styles.compareLabel, { color: c.text }]}
            numberOfLines={1}
          >
            {r.name}
          </Text>
          <AllocationBar
            allocation={r.allocation ?? []}
            colors={colors}
            label={r.name}
            active={
              active?.team === r.name ? active.category : active ? "" : null
            }
            onActive={(category) =>
              setActive(category ? { team: r.name, category } : null)
            }
          />
          <LostValue lost={lostFor(r.name)} />
        </View>
      ))}
      <AllocationLegend colors={colors} categories={categories} />
    </View>
  );
}

function TeamCard({
  t,
  team,
  colors,
  lost,
}: {
  t: TeamTimelines;
  team: TeamTimeline;
  colors: Colors;
  lost: number | undefined;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  const [active, setActive] = useState<string | null>(null);
  const allocation = team.allocation
    ? ordered(team.allocation, colors.ranked)
    : [];

  return (
    <GlassCard style={styles.card}>
      <CardHead
        title={team.name}
        sub={`${team.people} people${team.lowConfidence ? " · low confidence" : ""}`}
        right={<LostValue lost={lost} />}
      />
      {team.calendarLoad ? (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: c.text }]}>
            When the team is in meetings
          </Text>
          <LoadChart t={t} load={team.calendarLoad} />
        </View>
      ) : null}
      {allocation.length ? (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: c.text }]}>
            Where the hours go
          </Text>
          {/* In a row, as in Compare teams, so the bar's flex sizes its width. */}
          <View style={styles.row}>
            <AllocationBar
              allocation={allocation}
              colors={colors}
              label={team.name}
              active={active}
              onActive={setActive}
            />
          </View>
          <View style={styles.table}>
            {allocation.map((a) => {
              const fill = colors.colorOf(a.category);
              return (
                <View
                  key={a.category}
                  style={[
                    styles.tableRow,
                    active && active !== a.category && styles.dim,
                  ]}
                >
                  <View
                    style={[
                      styles.swatch,
                      fill
                        ? { backgroundColor: fill }
                        : {
                            borderWidth: 1.5,
                            borderStyle: "dashed",
                            borderColor: c.mutedText,
                          },
                    ]}
                  />
                  <Text
                    style={[styles.tableLabel, { color: c.text }]}
                    numberOfLines={1}
                  >
                    {categoryLabel(a.category)}
                  </Text>
                  <Text style={[styles.tableValue, { color: c.mutedText }]}>
                    {hoursText(a.hours)}
                  </Text>
                  <Text style={[styles.tableValue, { color: c.text }]}>
                    {pctText(a.share)}
                  </Text>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scroll: {
    width: "100%",
    maxWidth: PAGE_MAX_WIDTH,
    alignSelf: "center",
    paddingHorizontal: SIDE_PADDING,
    paddingTop: 24,
    paddingBottom: 40,
  },
  body: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  card: { marginBottom: 18, gap: 14 },
  head: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  cardTitle: { fontFamily: fonts.body, fontSize: 19, fontWeight: "700" },
  cardSub: { fontFamily: fonts.body, fontSize: 13, marginTop: 2 },
  section: { gap: 8 },
  sectionTitle: { fontFamily: fonts.body, fontSize: 14, fontWeight: "700" },
  detail: {
    fontFamily: fonts.body,
    fontSize: 13,
    fontVariant: ["tabular-nums"],
    minHeight: 18,
  },
  dim: { opacity: 0.35 },

  chartWrap: { gap: 8 },
  columns: { height: 96, flexDirection: "row" },
  // 1px each side = a 2px gap between columns.
  column: { flex: 1, paddingHorizontal: 1 },
  columnInner: {
    flex: 1,
    borderRadius: 3,
    overflow: "hidden",
    justifyContent: "flex-end",
  },
  ticks: { height: 16, position: "relative" },
  tick: {
    position: "absolute",
    fontFamily: fonts.body,
    fontSize: 11,
    width: 44,
    marginLeft: -22,
    textAlign: "center",
  },
  axisNote: { fontFamily: fonts.body, fontSize: 11.5 },

  legend: { flexDirection: "row", flexWrap: "wrap", columnGap: 18, rowGap: 6 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendText: { fontFamily: fonts.body, fontSize: 12.5 },
  swatch: { width: 10, height: 10, borderRadius: 2 },

  compare: { gap: 10 },
  compareRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  compareLabel: {
    width: 130,
    fontFamily: fonts.body,
    fontSize: 14,
    fontWeight: "600",
  },
  bar: { flex: 1, height: 20, flexDirection: "row" },
  row: { flexDirection: "row" },
  segWrap: { paddingHorizontal: 1 },
  seg: { flex: 1, borderRadius: 4 },
  lost: {
    minWidth: 92,
    textAlign: "right",
    fontFamily: fonts.body,
    fontSize: 12.5,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },

  table: { gap: 4, marginTop: 4 },
  tableRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  tableLabel: { flex: 1, fontFamily: fonts.body, fontSize: 13.5 },
  tableValue: {
    width: 70,
    textAlign: "right",
    fontFamily: fonts.body,
    fontSize: 13,
    fontVariant: ["tabular-nums"],
  },

  notes: { gap: 4, marginBottom: 18 },
  note: { fontFamily: fonts.body, fontSize: 12.5 },
});
