import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/ui/empty-state';
import { ReviewCard } from '@/components/ui/review-card';
import { colors, fonts, radius, spacing } from '@/constants/tokens';
import { useApi } from '@/hooks/use-api';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import type { Review } from '@/types/movie';

export default function FeedScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const feed = useApi<{ reviews: Review[] }>('/api/reviews?feed=1&limit=30');
  const [refreshing, setRefreshing] = useState(false);
  const [unread, setUnread] = useState(0);
  const [hidden, setHidden] = useState<Set<number>>(new Set());

  useFocusEffect(
    useCallback(() => {
      feed.refresh();
      if (user) {
        void api<{ count: number }>('/api/notifications?unread=1')
          .then((result) => setUnread(result.count))
          .catch(() => setUnread(0));
      } else {
        setUnread(0);
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user])
  );

  async function onRefresh() {
    setRefreshing(true);
    feed.refresh();
    await new Promise((resolve) => setTimeout(resolve, 500));
    setRefreshing(false);
  }

  const reviews = (feed.data?.reviews ?? []).filter((review) => !hidden.has(review.id));

  return (
    <View style={styles.root}>
      <FlatList
        data={reviews}
        keyExtractor={(review) => String(review.id)}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 10, paddingBottom: 140 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void onRefresh()}
            tintColor={colors.gold}
            colors={[colors.gold]}
            progressBackgroundColor={colors.panel}
          />
        }
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <View>
                <Text style={styles.eyebrow}>COMMUNITY REVIEWS</Text>
                <Text style={styles.title}>The Reel</Text>
              </View>
              <View style={styles.headerActions}>
                {user ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Notifications"
                    onPress={() => router.push('/notifications')}
                    style={({ pressed }) => [styles.refresh, pressed && styles.pressed]}>
                    <Ionicons name="notifications-outline" size={17} color={colors.gold} />
                    {unread > 0 ? <View style={styles.unreadDot} /> : null}
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={() => feed.refresh()}
                  style={({ pressed }) => [styles.refresh, pressed && styles.pressed]}>
                  <Ionicons name="refresh" size={17} color={colors.gold} />
                </Pressable>
              </View>
            </View>
            <Text style={styles.subtitle}>
              Honest takes, quiet favourites and the films people can’t stop thinking about.
            </Text>

            {!user ? (
              <Pressable
                onPress={() => router.push('/sign-in')}
                style={({ pressed }) => [styles.joinCard, pressed && styles.pressed]}>
                <View style={styles.joinIcon}>
                  <Ionicons name="sparkles" size={18} color={colors.gold} />
                </View>
                <View style={styles.joinText}>
                  <Text style={styles.joinTitle}>Have something to say?</Text>
                  <Text style={styles.joinBody}>
                    Join the community and put your take on the record.
                  </Text>
                </View>
                <Ionicons name="arrow-forward" size={16} color={colors.gold} />
              </Pressable>
            ) : (
              <Pressable
                onPress={() => router.push('/discover')}
                style={({ pressed }) => [styles.writeButton, pressed && styles.pressed]}>
                <Ionicons name="create-outline" size={16} color={colors.ink} />
                <Text style={styles.writeText}>Find a film to review</Text>
              </Pressable>
            )}

            {reviews.length > 0 ? (
              <View style={styles.listLabelRow}>
                <Text style={styles.listLabel}>Latest reviews</Text>
                <Text style={styles.listCount}>{reviews.length}</Text>
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <ReviewCard
            review={item}
            onHidden={(id) => setHidden((previous) => new Set(previous).add(id))}
          />
        )}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListEmptyComponent={
          feed.isLoading ? (
            <View style={styles.loading}>
              <ActivityIndicator color={colors.gold} />
            </View>
          ) : (
            <EmptyState
              icon="chatbubble-ellipses-outline"
              title="The reel is quiet"
              body="No reviews yet. Watch something tonight and be the first voice here."
              actionLabel="Find a film"
              onAction={() => router.push('/discover')}
            />
          )
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  content: { paddingHorizontal: 20 },
  header: { gap: 14, paddingBottom: 18 },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 9,
    letterSpacing: 1.7,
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
    fontSize: 13,
    lineHeight: 20,
    maxWidth: 350,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  unreadDot: {
    position: 'absolute',
    top: 9,
    right: 10,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.crimson,
  },
  refresh: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  joinCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: radius.lg,
    backgroundColor: 'rgba(233,182,76,0.07)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.25)',
  },
  joinIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(233,182,76,0.12)',
  },
  joinText: { flex: 1, gap: 2 },
  joinTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
  },
  joinBody: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 11.5,
    lineHeight: 16,
  },
  writeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 46,
    borderRadius: radius.md,
    backgroundColor: colors.gold,
  },
  writeText: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 12.5,
  },
  listLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingTop: spacing.sm,
  },
  listLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 11,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  listCount: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 11,
  },
  separator: { height: 12 },
  loading: { paddingVertical: 60, alignItems: 'center' },
  pressed: { opacity: 0.7 },
});
