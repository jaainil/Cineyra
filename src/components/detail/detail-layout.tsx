import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DiscoveryBackButton } from '@/components/ui/discovery-screen';
import { EmptyState } from '@/components/ui/empty-state';
import { colors, fonts, radius, spacing, touchTarget } from '@/constants/tokens';
import { isNotFoundMessage } from '@/hooks/use-api';

const DETAIL_WIDTH = 1040;
const DETAIL_GUTTER = 20;
const POSTER_GAP = 12;

export function detailPosterGrid(width: number) {
  const columns = width >= 980 ? 5 : width >= 680 ? 4 : width >= 360 ? 3 : 2;
  return {
    columns,
    gap: POSTER_GAP,
    cardWidth: (Math.min(width, DETAIL_WIDTH) - 2 * DETAIL_GUTTER - POSTER_GAP * (columns - 1)) / columns,
  };
}

export function DetailBackButton({ fallback = '/' }: { fallback?: Href }) {
  return <DiscoveryBackButton onPress={() => (router.canGoBack() ? router.back() : router.replace(fallback))} />;
}

export function DetailUnavailable({
  error,
  onRetry,
  fallback,
  retryTitle,
  missingTitle,
  missingBody,
  icon,
}: {
  error: string | null;
  onRetry: () => void;
  fallback?: Href;
  retryTitle: string;
  missingTitle: string;
  missingBody: string;
  icon: keyof typeof Ionicons.glyphMap;
}) {
  const { top, bottom } = useSafeAreaInsets();
  const failed = Boolean(error && !isNotFoundMessage(error));

  return (
    <View style={[detailStyles.root, { paddingTop: top + spacing.sm, paddingBottom: bottom }]}>
      <View style={[detailStyles.frame, styles.stateBar]}>
        <DetailBackButton fallback={fallback} />
      </View>
      <ScrollView contentContainerStyle={[detailStyles.frame, styles.stateBody]}>
        <View style={detailStyles.panel}>
          <EmptyState
            icon={failed ? 'cloud-offline-outline' : icon}
            title={failed ? retryTitle : missingTitle}
            body={failed && error ? error : missingBody}
            actionLabel={failed ? 'Retry' : undefined}
            onAction={failed ? onRetry : undefined}
          />
        </View>
      </ScrollView>
    </View>
  );
}

export const detailStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  frame: {
    width: '100%',
    maxWidth: DETAIL_WIDTH,
    alignSelf: 'center',
    paddingHorizontal: DETAIL_GUTTER,
  },
  panel: {
    backgroundColor: colors.panel,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
  },
  iconButton: {
    width: touchTarget,
    height: touchTarget,
    borderRadius: radius.md,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.bold,
    fontSize: 10.5,
    lineHeight: 16,
    letterSpacing: 1.7,
    textTransform: 'uppercase',
  },
  heading: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 44,
    lineHeight: 46,
  },
  sectionTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 32,
  },
  body: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 23,
  },
});

const styles = StyleSheet.create({
  stateBar: { alignItems: 'flex-start' },
  stateBody: { flexGrow: 1, justifyContent: 'center', maxWidth: 540, paddingVertical: spacing.lg },
});