import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { colors, fonts, radius, spacing } from '@/constants/tokens';

const POSTERS = [
  'https://image.tmdb.org/t/p/w500/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg',
  'https://image.tmdb.org/t/p/w500/8Gxv8gSFCU0XGDykEGv7zR1n2ua.jpg',
  'https://image.tmdb.org/t/p/w500/9gk7adHYeDvHkCSEqAvQNLV5Uge.jpg',
];

type AuthWallProps = {
  eyebrow: string;
  title: string;
  subtitle: string;
  bullets?: string[];
};

export function AuthWall({ eyebrow, title, subtitle, bullets }: AuthWallProps) {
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
            transition={300}
          />
        ))}
        <LinearGradient
          colors={['rgba(8,8,11,0.6)', 'rgba(8,8,11,0.92)', colors.ink]}
          locations={[0, 0.55, 1]}
          style={StyleSheet.absoluteFill}
        />
      </View>

      <SafeAreaView style={styles.safe} edges={Platform.OS === 'web' ? ['top'] : []}>
        <ScrollView
          contentInsetAdjustmentBehavior="always"
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}>
          <View style={styles.brandRow}>
            <View style={styles.mark}>
              <Ionicons name="film" size={15} color={colors.ink} />
            </View>
            <Text style={styles.brand}>CINEYRA</Text>
          </View>

          <View style={styles.hero}>
            <Text style={styles.eyebrow}>{eyebrow}</Text>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.subtitle}>{subtitle}</Text>

            {bullets?.length ? (
              <View style={styles.bullets}>
                {bullets.map((bullet) => (
                  <View key={bullet} style={styles.bulletRow}>
                    <View style={styles.bulletDot}>
                      <Ionicons name="checkmark" size={11} color={colors.ink} />
                    </View>
                    <Text style={styles.bulletText}>{bullet}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            <Pressable
              onPress={() => router.push('/sign-in')}
              style={({ pressed }) => [styles.cta, pressed && styles.pressed]}>
              <Text style={styles.ctaText}>Create your account</Text>
              <Ionicons name="arrow-forward" size={18} color={colors.ink} />
            </Pressable>

            <Pressable
              onPress={() => router.push('/sign-in?mode=signin')}
              style={styles.secondary}>
              <Text style={styles.secondaryText}>I already have an account · Sign in</Text>
            </Pressable>

            <View style={styles.legalRow}>
              <Pressable
                accessibilityRole="link"
                hitSlop={8}
                onPress={() => router.push('/legal/privacy')}
                style={({ pressed }) => [styles.legalLink, pressed && styles.pressed]}>
                <Text style={styles.legalText}>Privacy</Text>
              </Pressable>
              <Text style={styles.legalDot}>·</Text>
              <Pressable
                accessibilityRole="link"
                hitSlop={8}
                onPress={() => router.push('/legal/terms')}
                style={({ pressed }) => [styles.legalLink, pressed && styles.pressed]}>
                <Text style={styles.legalText}>Terms</Text>
              </Pressable>
              <Text style={styles.legalDot}>·</Text>
              <Pressable
                accessibilityRole="link"
                hitSlop={8}
                onPress={() => router.push('/legal/about')}
                style={({ pressed }) => [styles.legalLink, pressed && styles.pressed]}>
                <Text style={styles.legalText}>About & support</Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.ink,
  },
  safe: { flex: 1 },
  poster: {
    position: 'absolute',
    width: 190,
    height: 285,
    borderRadius: radius.lg,
    opacity: 0.3,
  },
  posterA: { top: -40, left: -40, transform: [{ rotate: '-8deg' }] },
  posterB: { top: -20, right: -60, transform: [{ rotate: '7deg' }], opacity: 0.24 },
  posterC: { top: 150, left: 90, transform: [{ rotate: '3deg' }], opacity: 0.12 },
  content: {
    flexGrow: 1,
    paddingHorizontal: spacing.xl,
    paddingBottom: Platform.OS === 'web' ? 140 : spacing.xxl,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingTop: 8,
  },
  mark: {
    width: 26,
    height: 26,
    borderRadius: 8,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brand: {
    color: colors.text,
    fontFamily: fonts.bold,
    fontSize: 10.5,
    letterSpacing: 3,
  },
  hero: {
    flex: 1,
    justifyContent: 'flex-end',
    gap: spacing.md,
    marginTop: spacing.xxxl,
  },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 9.5,
    letterSpacing: 2,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 46,
    lineHeight: 48,
    letterSpacing: -0.4,
  },
  subtitle: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 22,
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
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bulletText: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 12.5,
  },
  cta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.gold,
    height: 54,
    borderRadius: radius.md,
    marginTop: spacing.sm,
  },
  ctaText: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 14.5,
  },
  secondary: {
    alignSelf: 'center',
    paddingVertical: 10,
  },
  secondaryText: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 11.5,
  },
  legalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: spacing.sm,
  },
  legalLink: { paddingVertical: 4, paddingHorizontal: 2 },
  legalText: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 11,
    textDecorationLine: 'underline',
  },
  legalDot: { color: colors.textFaint, fontFamily: fonts.body, fontSize: 11 },
  pressed: {
    opacity: 0.8,
    transform: [{ scale: 0.99 }],
  },
});
