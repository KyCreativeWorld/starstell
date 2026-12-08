/**
 * Dashboard "Team" card: one team from the loaded report — hours lost to
 * bottlenecks, people affected, its costliest bottlenecks and, after a full
 * audit, where its hours go. Each copy of the card remembers its own team.
 */
import React, { useMemo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../theme/ThemeContext";
import { fonts } from "../theme/themes";
import { useReport } from "../report/ReportContext";
import { formatCount, formatHours, formatMoney } from "../report/format";
import type { Report, Team } from "../report/types";
import {
  categoryColors,
  categoryLabel,
  orderAllocation,
  TIMELINE_COLORS,
} from "../timelines/colors";
import { updateCardSettings, useCardSettings } from "./cardSettings";
import { Frame, Muted } from "./CardFrame";
import type { LayoutKey } from "./cards";

export interface TeamCardConfig {
  /** The report team's id; the name is kept to find it again in a newer report. */
  teamId?: string;
  teamName?: string;
}

const sameName = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

export function findTeam(
  report: Report | null,
  cfg: Partial<TeamCardConfig> | undefined,
): Team | undefined {
  if (!report || !cfg) return undefined;
  return (
    report.teams.find((t) => t.id === cfg.teamId) ??
    (cfg.teamName
      ? report.teams.find((t) => sameName(t.name, cfg.teamName!))
      : undefined)
  );
}

export function TeamCard({ cardKey }: { cardKey: LayoutKey }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const { report } = useReport();
  const cfg = useCardSettings<TeamCardConfig>(cardKey);
  const team = findTeam(report, cfg);
  const pick = (t: Team) =>
    updateCardSettings(cardKey, { teamId: t.id, teamName: t.name });

  if (!report) {
    return (
      <Frame id="employeeTeam" kind="chart">
        <Muted>Load a report to see a team here.</Muted>
      </Frame>
    );
  }
  if (!report.teams.length) {
    return (
      <Frame id="employeeTeam" kind="chart">
        <Muted>This report has no team table.</Muted>
      </Frame>
    );
  }
  if (!team) {
    return (
      <Frame id="employeeTeam" kind="chart">
        <Muted>
          {cfg?.teamName
            ? `${cfg.teamName} isn't in this report. Pick a team:`
            : "Pick the team this card shows:"}
        </Muted>
        <TeamPicker teams={report.teams} onPick={pick} />
      </Frame>
    );
  }

  return (
    <Frame
      id="employeeTeam"
      kind="chart"
      title={team.name}
      right={
        <Pressable
          onPress={() =>
            updateCardSettings(cardKey, {
              teamId: undefined,
              teamName: undefined,
            })
          }
          accessibilityRole="button"
          hitSlop={6}
        >
          <Text style={[styles.link, { color: c.primary }]}>Change</Text>
        </Pressable>
      }
    >
      <TeamDetails report={report} team={team} />
    </Frame>
  );
}

export function TeamPicker({
  teams,
  onPick,
}: {
  teams: Team[];
  onPick: (t: Team) => void;
}) {
  const { theme } = useTheme();
  const c = theme.colors;
  return (
    <View style={styles.picker}>
      {teams.map((t) => (
        <Pressable
          key={t.id}
          onPress={() => onPick(t)}
          accessibilityRole="button"
          accessibilityLabel={`Show ${t.name}`}
          style={({
            pressed,
            hovered,
          }: {
            pressed: boolean;
            hovered?: boolean;
          }) => [
            styles.pickRow,
            {
              borderColor: hovered ? c.primary : c.glassBorder,
              backgroundColor: c.inputBg,
              opacity: pressed ? 0.8 : 1,
            },
          ]}
        >
          <Text style={[styles.pickName, { color: c.text }]} numberOfLines={1}>
            {t.name}
          </Text>
          {t.hoursLost !== undefined ? (
            <Text style={[styles.pickValue, { color: c.mutedText }]}>
              {formatHours(t.hoursLost)} lost
            </Text>
          ) : null}
        </Pressable>
      ))}
    </View>
  );
}

function TeamDetails({ report, team }: { report: Report; team: Team }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const bottlenecks = report.bottlenecks
    .filter(
      (b) => team.bottleneckIds.includes(b.id) || b.teamIds.includes(team.id),
    )
    .sort((a, b) => (b.annualCost ?? -1) - (a.annualCost ?? -1));
  const timelines = report.timelines;
  const tl = timelines?.teams.find((x) => sameName(x.name, team.name));
  const colors = useMemo(
    () => (timelines ? categoryColors(timelines) : null),
    [timelines],
  );
  const allocation =
    tl?.allocation && colors
      ? orderAllocation(tl.allocation, colors.ranked).filter((a) => a.share > 0)
      : [];
  const total = allocation.reduce((s, a) => s + a.share, 0) || 1;

  const stats = [
    { label: "Lost per week", value: formatHours(team.hoursLost), lost: true },
    {
      label: "People affected",
      value:
        team.employeesAffected !== undefined
          ? `${formatCount(team.employeesAffected)}${team.headcount !== undefined ? ` of ${formatCount(team.headcount)}` : ""}`
          : formatCount(team.headcount),
    },
    { label: "Share of their time", value: team.pctTime },
  ].filter((s) => s.value !== undefined);

  return (
    <View style={styles.body}>
      {stats.length ? (
        <View style={styles.stats}>
          {stats.map((s) => (
            <View key={s.label} style={styles.stat}>
              <Text
                style={[
                  styles.statValue,
                  { color: s.lost ? TIMELINE_COLORS.lost : c.text },
                ]}
                numberOfLines={1}
              >
                {s.value}
              </Text>
              <Text style={[styles.statLabel, { color: c.mutedText }]}>
                {s.label}
              </Text>
            </View>
          ))}
        </View>
      ) : (
        <Muted>The report gives no figures for this team.</Muted>
      )}

      {allocation.length && colors ? (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: c.mutedText }]}>
            Where the hours go
          </Text>
          <View style={styles.barRow}>
            <View style={styles.bar}>
              {allocation.map((a) => {
                const fill = colors.colorOf(a.category);
                return (
                  <View
                    key={a.category}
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
                      ]}
                    />
                  </View>
                );
              })}
            </View>
          </View>
          <Text
            style={[styles.small, { color: c.mutedText }]}
            numberOfLines={2}
          >
            {allocation
              .slice(0, 4)
              .map(
                (a) =>
                  `${categoryLabel(a.category)} ${Math.round(a.share * 100)}%`,
              )
              .join(" · ")}
          </Text>
        </View>
      ) : null}

      {bottlenecks.length ? (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: c.mutedText }]}>
            {bottlenecks.length === 1
              ? "Bottleneck"
              : `${bottlenecks.length} bottlenecks`}
          </Text>
          {bottlenecks.slice(0, 4).map((b) => (
            <View key={b.id} style={styles.row}>
              <Text
                style={[styles.rowName, { color: c.text }]}
                numberOfLines={1}
              >
                {b.name}
              </Text>
              <Text style={[styles.rowValue, { color: c.mutedText }]}>
                {[
                  b.annualCost !== undefined
                    ? `${formatMoney(b.annualCost, true)}/yr`
                    : null,
                  formatHours(b.totalHours),
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  link: { fontFamily: fonts.body, fontSize: 13, fontWeight: "700" },
  picker: { gap: 6, marginTop: 4 },
  pickRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  pickName: {
    flex: 1,
    fontFamily: fonts.body,
    fontSize: 14,
    fontWeight: "600",
  },
  pickValue: {
    fontFamily: fonts.body,
    fontSize: 12.5,
    fontVariant: ["tabular-nums"],
  },
  body: { gap: 14 },
  stats: { flexDirection: "row", flexWrap: "wrap", columnGap: 24, rowGap: 8 },
  stat: { minWidth: 90 },
  statValue: { fontFamily: fonts.display, fontSize: 22 },
  statLabel: { fontFamily: fonts.body, fontSize: 12 },
  section: { gap: 6 },
  sectionTitle: {
    fontFamily: fonts.body,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  barRow: { flexDirection: "row" },
  bar: { flex: 1, height: 14, flexDirection: "row" },
  segWrap: { paddingHorizontal: 1 },
  seg: { flex: 1, borderRadius: 3 },
  small: { fontFamily: fonts.body, fontSize: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  rowName: { flex: 1, fontFamily: fonts.body, fontSize: 13.5 },
  rowValue: {
    fontFamily: fonts.body,
    fontSize: 12.5,
    fontVariant: ["tabular-nums"],
  },
});
