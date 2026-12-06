/**
 * Which day a timeline shows: the typical (average) day, one of the last five
 * workdays, or any past workday from a calendar. Shared by the Employees and
 * Timelines tabs. Also holds the timeline colors.
 */
import React, { useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { fonts } from '../theme/themes';
import { Icon } from '../components/Icon';
import { DatePickerSheet } from '../components/DatePickerSheet';
import { type ActivityKind, isWorkday, recentWorkdays, TYPICAL_SAMPLE_DAYS } from './dayTimeline';

/**
 * Timeline colors. Lost time is always red; the other three are light-to-dark
 * shades of one hue, so they match and are told apart by lightness, which works
 * with red-blind, green-blind and blue-blind vision (checked with Machado et al.
 * 2009 simulation: every pair differs by at least ΔE 27).
 *
 * TEMPORARY: the three candidates can be compared with the dropdown in the
 * Timelines header. Once one is chosen, keep only it and remove the dropdown.
 */
export const TIMELINE_PALETTES: { key: string; label: string; colors: Record<ActivityKind, string> }[] = [
  { key: 'teal', label: 'Teal family', colors: { focus: '#0a4f5c', meeting: '#3a9fb4', admin: '#c4e3ea', lost: '#d64545' } },
  { key: 'navy', label: 'Navy to sky', colors: { focus: '#1d4e89', meeting: '#4f9bd9', admin: '#c2dcf0', lost: '#d64545' } },
  { key: 'slate', label: 'Slate blue', colors: { focus: '#2f4b6e', meeting: '#7393b8', admin: '#c8d4e1', lost: '#d64545' } },
];

let paletteKey = TIMELINE_PALETTES[0].key;
const listeners = new Set<() => void>();

export function setTimelinePalette(key: string) {
  paletteKey = key;
  listeners.forEach((l) => l());
}

export function useTimelinePalette() {
  const key = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => paletteKey,
  );
  return TIMELINE_PALETTES.find((p) => p.key === key) ?? TIMELINE_PALETTES[0];
}

export function useKindColors(): Record<ActivityKind, string> {
  return useTimelinePalette().colors;
}

/** The color for an activity kind, or a neutral gray for kinds without one. */
export function useActivityColor() {
  const { theme } = useTheme();
  const colors = useKindColors() as Partial<Record<string, string>>;
  return (kind: string) => colors[kind] ?? theme.colors.mutedText;
}

export type DayMode = 'typical' | 'recent' | 'date';
const MODES: { key: DayMode; label: string }[] = [
  { key: 'typical', label: 'Typical day' },
  { key: 'recent', label: 'Last 5 workdays' },
  { key: 'date', label: 'Pick a date' },
];

const shortDate = (d: Date) => d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

export function useDaySelection() {
  const [mode, setMode] = useState<DayMode>('typical');
  const recent = recentWorkdays(5);
  const [recentIndex, setRecentIndex] = useState(0);
  const [picked, setPicked] = useState<Date>(() => recent[0]);
  const [picking, setPicking] = useState(false);

  /** null = the typical day. */
  const day: Date | null = mode === 'recent' ? recent[recentIndex] : mode === 'date' ? picked : null;
  const caption =
    mode === 'typical'
      ? `Average of the last ${TYPICAL_SAMPLE_DAYS} workdays`
      : day
        ? day.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
        : '';
  return { mode, setMode, recent, recentIndex, setRecentIndex, picked, setPicked, picking, setPicking, day, caption };
}

export type DaySelection = ReturnType<typeof useDaySelection>;

/** Mode switch, the day's sub-controls, a caption naming the day, and the calendar sheet. */
export function DaySelector({ sel }: { sel: DaySelection }) {
  const { theme } = useTheme();
  const c = theme.colors;
  const { mode, recent, recentIndex, picked } = sel;

  return (
    <View style={styles.wrap}>
      <View style={styles.segments} accessibilityRole="tablist">
        {MODES.map((m) => {
          const on = m.key === mode;
          return (
            <Pressable
              key={m.key}
              onPress={() => {
                sel.setMode(m.key);
                if (m.key === 'date') sel.setPicking(true);
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              style={[
                styles.segment,
                { borderColor: on ? c.primary : c.inputBorder, backgroundColor: on ? c.primary : c.inputBg },
              ]}
            >
              <Text style={[styles.segmentText, { color: on ? c.buttonText : c.text }]}>{m.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {mode === 'recent' ? (
        <View style={styles.dayNav}>
          <StepButton
            label="Earlier day"
            flip
            disabled={recentIndex >= recent.length - 1}
            onPress={() => sel.setRecentIndex((i) => Math.min(recent.length - 1, i + 1))}
          />
          <View style={styles.dayChips}>
            {[...recent].reverse().map((d) => {
              const i = recent.indexOf(d);
              const on = i === recentIndex;
              return (
                <Pressable
                  key={d.toISOString()}
                  onPress={() => sel.setRecentIndex(i)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  style={[
                    styles.chip,
                    { borderColor: on ? c.primary : c.inputBorder, backgroundColor: on ? c.inputBg : 'transparent' },
                  ]}
                >
                  <Text style={[styles.chipText, { color: on ? c.text : c.mutedText, fontWeight: on ? '700' : '500' }]}>
                    {shortDate(d)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <StepButton
            label="Later day"
            disabled={recentIndex <= 0}
            onPress={() => sel.setRecentIndex((i) => Math.max(0, i - 1))}
          />
        </View>
      ) : mode === 'date' ? (
        <Pressable
          onPress={() => sel.setPicking(true)}
          accessibilityRole="button"
          accessibilityLabel={`Date: ${picked.toDateString()}. Change date`}
          style={[styles.dateButton, { borderColor: c.inputBorder, backgroundColor: c.inputBg }]}
        >
          <Text style={[styles.chipText, { color: c.text, fontWeight: '600' }]}>
            {shortDate(picked)}, {picked.getFullYear()}
          </Text>
          <Text style={[styles.chipText, { color: c.primary, fontWeight: '700' }]}>Change</Text>
        </Pressable>
      ) : null}

      <Text style={[styles.caption, { color: c.mutedText }]}>{sel.caption}</Text>

      <DatePickerSheet
        visible={sel.picking}
        value={picked}
        max={recent[0]}
        isEnabled={isWorkday}
        onPick={sel.setPicked}
        onClose={() => sel.setPicking(false)}
      />
    </View>
  );
}

function StepButton({ label, flip, disabled, onPress }: { label: string; flip?: boolean; disabled: boolean; onPress: () => void }) {
  const { theme } = useTheme();
  const c = theme.colors;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={[styles.step, { borderColor: c.inputBorder, opacity: disabled ? 0.35 : 1 }]}
    >
      <View style={flip ? styles.flip : null}>
        <Icon name="chevron" size={16} color={c.text} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 12 },
  segments: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  segment: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6 },
  segmentText: { fontFamily: fonts.body, fontSize: 13, fontWeight: '600' },
  dayNav: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dayChips: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  chipText: { fontFamily: fonts.body, fontSize: 13 },
  step: { borderWidth: 1, borderRadius: 8, padding: 6 },
  flip: { transform: [{ rotate: '180deg' }] },
  dateButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    alignSelf: 'flex-start',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  caption: { fontFamily: fonts.body, fontSize: 13 },
});
