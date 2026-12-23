import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { PressScale } from '@/components/ui/press-scale';
import { colors, fonts, radius, spacing } from '@/constants/tokens';

const POSTERS = [
  'https://image.tmdb.org/t/p/w500/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg',
  'https://image.tmdb.org/t/p/w500/8Gxv8gSFCU0XGDykEGv7zR1n2ua.jpg',
  'https://image.tmdb.org/t/p/w500/9gk7adHYeDvHkCSEqAvQNLV5Uge.jpg',
];

type AuthWallProps = {
  title: string;
  subtitle: string;
  bullets?: string[];
};

export function AuthWall({ title, subtitle, bullets }: AuthWallProps) {
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  return (
    <View style={styles.root}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {POSTERS.map((uri, index) => (
          <Image
            key={uri}
            source={{ uri }}
            style={[
              styles.poster,
              index === 0 ? styles.posterA : index === 1 ? styles.posterB : styles.posterC,
            ]}
            contentFit="cover"
            transition={reducedMotion ? 0 : 300}
          />
        ))}
        <LinearGradient
          colors={[colors.overlay, colors.ink, colors.ink]}
          locations={[0, 0.55, 1]}
          style={StyleSheet.absoluteFill}
        />
      </View>

      <View style={styles.safe}>
        <ScrollView
          contentInsetAdjustmentBehavior="never"
          contentContainerStyle={[
            styles.content,
            {
              paddingTop: insets.top + spacing.sm,
              paddingBottom: Platform.OS === 'web' ? 140 : Math.max(insets.bottom, spacing.xxl),
            },
          ]}
          showsVerticalScrollIndicator={false}>
          <View style={styles.brandRow}>
            <View style={styles.mark}>
              <Ionicons name="film" size={14} color={colors.ink} />
            </View>
            <Text style={styles.brand}>CINEYRA</Text>
          </View>

          <View style={styles.hero}>
            <Text style={styles.eyebrow}>Your film diary</Text>
            <Text accessibilityRole="header" style={styles.title}>{title}</Text>
            <Text style={styles.subtitle}>{subtitle}</Text>

            {bullets?.length ? (
              <View style={styles.bullets}>
                {bullets.map((bullet) => (
                  <View key={bullet} style={styles.bulletRow}>
                    <View style={styles.bulletDot}>
                      <Ionicons name="checkmark" size={11} color={colors.gold} />
                    </View>
                    <Text style={styles.bulletText}>{bullet}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Create your account"
              haptic="selection"
              hitSlop={4}
              onPress={() => router.push('/sign-in?mode=signup')}
              style={styles.cta}>
              <Text style={styles.ctaText}>Create your account</Text>
              <Ionicons name="arrow-forward" size={16} color={colors.ink} />
            </PressScale>

            <PressScale
              accessibilityRole="button"
              accessibilityLabel="I already have an account. Sign in"
              haptic="selection"
              hitSlop={4}
              onPress={() => router.push('/sign-in?mode=signin')}
              containerStyle={styles.secondaryWrap}
              style={styles.secondary}>
              <Text style={styles.secondaryText}>I already have an account · Sign in</Text>
            </PressScale>

            <View style={styles.legalRow}>
              <PressScale
                accessibilityRole="link"
                haptic="selection"
                onPress={() => router.push('/legal/privacy')}
                style={styles.legalLink}>
                <Text style={styles.legalText}>Privacy</Text>
              </PressScale>
              <Text style={styles.legalDot}>·</Text>
              <PressScale
                accessibilityRole="link"
                haptic="selection"
                onPress={() => router.push('/legal/terms')}
                style={styles.legalLink}>
                <Text style={styles.legalText}>Terms</Text>
              </PressScale>
              <Text style={styles.legalDot}>·</Text>
              <PressScale
                accessibilityRole="link"
                haptic="selection"
                onPress={() => router.push('/legal/about')}
                style={styles.legalLink}>
                <Text style={styles.legalText}>About & support</Text>
              </PressScale>
            </View>
          </View>
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.ink,
    overflow: 'hidden',
  },
  safe: { flex: 1 },
  poster: {
    position: 'absolute',
    width: 190,
    height: 285,
    borderRadius: radius.lg,
    opacity: 0.3,
  },
  posterA: { top: -40, left: -40 },
  posterB: { top: -20, right: -60, opacity: 0.24 },
  posterC: { top: 150, left: 90, opacity: 0.12 },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 500,
    alignSelf: 'center',
    paddingHorizontal: spacing.xl,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingTop: 8,
  },
  mark: {
    width: 24,
    height: 24,
    borderRadius: 7,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brand: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 12,
    letterSpacing: 1.2,
  },
  hero: {
    flex: 1,
    justifyContent: 'flex-end',
    gap: spacing.md,
    marginTop: spacing.xxxl,
  },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.bold,
    fontSize: 11,
    letterSpacing: 1.8,
    textTransform: 'uppercase',
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 42,
    lineHeight: 44,
  },
  subtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 23,
    maxWidth: 340,
  },
  bullets: {
    gap: 10,
    marginVertical: spacing.sm,
  },
  bulletRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  bulletDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.goldTint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bulletText: {
    flex: 1,
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 20,
  },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.gold,
    minHeight: 48,
    padding: spacing.md,
    borderRadius: radius.pill,
    marginTop: spacing.sm,
  },
  ctaText: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 14,
  },
  secondaryWrap: { alignSelf: 'center' },
  secondary: {
    minHeight: 44,
    paddingVertical: 8,
    paddingHorizontal: 8,
    justifyContent: 'center',
  },
  secondaryText: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  legalRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  legalLink: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.sm },
  legalText: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 11,
    textDecorationLine: 'underline',
  },
  legalDot: { color: colors.textFaint, fontFamily: fonts.body, fontSize: 11 },
});
