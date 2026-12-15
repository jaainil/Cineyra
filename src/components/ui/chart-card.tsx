import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors, fonts, radius } from '@/constants/tokens';

type ChartCardProps = {
  label: string;
  meta?: string;
  note?: string;
  children: ReactNode;
};

/** Shared dark card shell so both community charts read as one set. */
export function ChartCard({ label, meta, note, children }: ChartCardProps) {
  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.label}>
          {label}
        </Text>
        {meta ? <Text style={styles.meta}>{meta}</Text> : null}
      </View>
      {note ? <Text style={styles.note}>{note}</Text> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 16,
    gap: 10,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  label: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 10,
    letterSpacing: 1.6,
  },
  meta: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 10,
    letterSpacing: 0.4,
    fontVariant: ['tabular-nums'],
  },
  note: {
    marginTop: -4,
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11.5,
    lineHeight: 16,
  },
});
