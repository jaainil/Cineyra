import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  FadeIn,
  FadeInDown,
  FadeOut,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { AuthWall } from '@/components/ui/auth-wall';
import { Avatar } from '@/components/ui/avatar';
import { EmptyState } from '@/components/ui/empty-state';
import { MovieRail } from '@/components/ui/movie-rail';
import { PressScale, triggerHaptic } from '@/components/ui/press-scale';
import { ReviewCard } from '@/components/ui/review-card';
import { SectionHeader } from '@/components/ui/section-header';
import { Skeleton } from '@/components/ui/skeleton';
import { INDUSTRY_BY_KEY } from '@/constants/industries';
import { countryLabel } from '@/constants/countries';
import { DURATION, EASE_OUT } from '@/constants/motion';
import { colors, fonts, radius, spacing } from '@/constants/tokens';
import { useAccountData } from '@/lib/account-data';
import { api } from '@/lib/api';
import { confirmAction } from '@/lib/confirm';
import { useAuth } from '@/lib/auth-context';
import { formatWatchTime } from '@/lib/format';
import { entryToMovie } from '@/lib/movie-utils';
import { useLibraryActions } from '@/lib/library-context';
import { useTabScrollToTop } from '@/lib/tab-scroll';
import type { Review, TasteDnaBar } from '@/types/movie';

export default function ProfileScreen() {
  const { user, signOut, isLoading: authLoading } = useAuth();
  const insets = useSafeAreaInsets();
  const { refresh: refreshLibrary } = useLibraryActions();
  const { profile, profileLoading, profileError, recommendations, refreshProfile } = useAccountData();
  const reducedMotion = useReducedMotion();
  const editEntering = useMemo(
    () => reducedMotion ? FadeIn.duration(DURATION.state) : FadeInDown.duration(DURATION.enter).easing(EASE_OUT),
    [reducedMotion]
  );
  const editExiting = useMemo(
    () => reducedMotion ? FadeOut.duration(140) : FadeOut.duration(DURATION.exit),
    [reducedMotion]
  );
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  useTabScrollToTop('profile', scrollRef);
  const [refreshing, setRefreshing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [focusedField, setFocusedField] = useState<'name' | 'username' | 'bio' | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [handle, setHandle] = useState('');
  const [bio, setBio] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const tasteDna = recommendations?.tasteDna;

  const movieFavorites = useMemo(
    () => (profile?.favorites ?? [])
      .filter((entry) => entry.mediaType === 'movie')
      .map(entryToMovie),
    [profile]
  );
  const seriesFavorites = useMemo(
    () => (profile?.favorites ?? [])
      .filter((entry) => entry.mediaType === 'tv')
      .map(entryToMovie),
    [profile]
  );
  const hasFavorites = movieFavorites.length > 0 || seriesFavorites.length > 0;

  const tasteSummary = useMemo(() => {
    if (!profile?.taste) return '';
    return [
      ...profile.taste.industries.map((key) => INDUSTRY_BY_KEY.get(key)?.label),
      ...profile.taste.genres.map((genre) => genre.name),
    ]
      .filter((label): label is string => !!label)
      .slice(0, 4)
      .join(' · ');
  }, [profile]);

  if (authLoading || (!profile && profileLoading)) {
    return (
      <View style={[styles.root, styles.loadingGate]} accessibilityLabel="Loading profile">
        <Skeleton width="55%" height={11} />
        <Skeleton width={72} height={72} radius={36} />
        <Skeleton width="45%" height={20} />
        <Skeleton width="35%" height={12} />
        <Skeleton width="100%" height={72} radius={radius.lg} />
        <Skeleton width="100%" height={72} radius={radius.lg} />
      </View>
    );
  }

  if (!user) {
    return (
      <AuthWall
        title="Your watchlist, ratings and reviews."
        subtitle="Sign in to keep a diary of films you have watched and rate them out of 10."
        bullets={[
          'Watchlist, ratings and reviews in one place',
          'A profile the community can discover',
          'Your favourite films and series saved as a canon',
        ]}
      />
    );
  }

  async function onRefresh() {
    setRefreshing(true);
    try {
      await Promise.all([refreshProfile(), refreshLibrary()]);
    } finally {
      setRefreshing(false);
    }
  }

  function startEditing() {
    setDisplayName(profile?.displayName ?? user?.name ?? '');
    setHandle(profile?.username ?? '');
    setBio(profile?.bio ?? '');
    setFocusedField(null);
    setEditing(true);
  }

  async function saveProfile() {
    if (saving) return;
    setSaving(true);
    setSaveError('');
    try {
      await api('/api/profile', {
        method: 'PATCH',
        body: {
          displayName: displayName.trim(),
          username: handle.trim().toLowerCase(),
          bio: bio.trim(),
        },
      });
      setEditing(false);
      triggerHaptic('success');
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not save profile. Try again in a moment.');
      triggerHaptic('error');
    } finally {
      setSaving(false);
    }
  }

  async function confirmSignOut() {
    const confirmed = await confirmAction({
      title: 'Sign out?',
      message: editing ? 'Your unsaved profile edits will be discarded.' : undefined,
      confirmLabel: 'Sign out',
      destructive: true,
    });
    if (confirmed) await signOut();
  }

  const stats = profile?.stats ?? {
    watched: 0,
    watchlist: 0,
    reviews: 0,
    favorites: 0,
    watchMinutes: 0,
  };
  const reviews: Review[] = profile?.reviews ?? [];
  const joinedDate = profile?.createdAt ? new Date(profile.createdAt) : null;
  const memberSince = joinedDate && !Number.isNaN(joinedDate.getTime())
    ? joinedDate.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
    : '';

  if (!profile && profileError) {
    return (
      <View style={[styles.root, styles.loadingGate]}>
        <EmptyState
          icon="cloud-offline-outline"
          title="Couldn’t load your profile"
          body={profileError}
          actionLabel="Retry"
          onAction={() => void refreshProfile()}
        />
      </View>
    );
  }

  return (
    <ScrollView
      ref={scrollRef}
      style={styles.root}
      automaticallyAdjustKeyboardInsets
      keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
      keyboardShouldPersistTaps="handled"
      contentInsetAdjustmentBehavior="always"
      contentContainerStyle={[
        styles.content,
        {
          paddingTop: (Platform.OS === 'web' ? insets.top : 0) + 10,
          paddingBottom: Platform.OS === 'web' ? 140 : spacing.xxl,
        },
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
      }>
      <View style={styles.headerRow}>
        <Text style={styles.eyebrow}>Your cinema diary</Text>
        <PressScale
          accessibilityRole="button"
          accessibilityLabel="Sign out"
          haptic="selection"
          hitSlop={6}
          onPress={() => void confirmSignOut()}
          style={styles.signOutTop}>
          <Ionicons name="log-out-outline" size={16} color={colors.textFaint} />
        </PressScale>
      </View>

      <View style={styles.identity}>
        <View style={styles.avatarWrap}>
          <Avatar
            name={profile?.displayName ?? user.name ?? user.email}
            seed={user.id}
            uri={profile?.avatarUrl}
            size={72}
          />
          <View style={styles.avatarBadge}>
            <Ionicons name="film" size={10} color={colors.ink} />
          </View>
        </View>

        <Text accessibilityRole="header" style={styles.name}>
          {profile?.displayName || user.name || 'Your profile'}
        </Text>
        <Text style={styles.handle}>
          @{profile?.username ?? 'setting up…'}
          {memberSince ? ` · joined ${memberSince}` : ''}
        </Text>
        {profile?.bio ? <Text style={styles.bio}>{profile.bio}</Text> : null}

        <View style={styles.identityActions}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="View your public profile"
            disabled={!profile}
            haptic="selection"
            hitSlop={4}
            onPress={() => profile && router.push(`/user/${profile.username}`)}
            style={[styles.ghostButton, !profile && styles.disabledHint]}>
            <Ionicons name="person-outline" size={14} color={colors.text} />
            <Text style={styles.ghostText}>Your profile</Text>
          </PressScale>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Edit profile"
            haptic="selection"
            hitSlop={4}
            onPress={startEditing}
            style={styles.ghostButton}>
            <Ionicons name="pencil-outline" size={13} color={colors.text} />
            <Text style={styles.ghostText}>Edit</Text>
          </PressScale>
        </View>
      </View>

      {editing ? (
        <Animated.View style={styles.editCard} entering={editEntering} exiting={editExiting}>
          <Text style={styles.editTitle}>Edit profile</Text>
          <Text style={styles.fieldLabel}>Display name</Text>
          <TextInput
            accessibilityLabel="Display name"
            value={displayName}
            onChangeText={setDisplayName}
            onFocus={() => setFocusedField('name')}
            onBlur={() => setFocusedField(null)}
            placeholder="Your name"
            placeholderTextColor={colors.textFaint}
            selectionColor={colors.gold}
            style={[styles.input, focusedField === 'name' && styles.inputFocused]}
          />
          <Text style={styles.fieldLabel}>Username</Text>
          <TextInput
            accessibilityLabel="Username"
            value={handle}
            onChangeText={(value) => setHandle(value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
            onFocus={() => setFocusedField('username')}
            onBlur={() => setFocusedField(null)}
            placeholder="yourhandle"
            placeholderTextColor={colors.textFaint}
            selectionColor={colors.gold}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={24}
            style={[styles.input, focusedField === 'username' && styles.inputFocused]}
          />
          <Text style={styles.fieldLabel}>Bio</Text>
          <TextInput
            accessibilityLabel="Bio"
            value={bio}
            onChangeText={setBio}
            onFocus={() => setFocusedField('bio')}
            onBlur={() => setFocusedField(null)}
            placeholder="A line about the films you love…"
            placeholderTextColor={colors.textFaint}
            selectionColor={colors.gold}
            multiline
            maxLength={280}
            style={[styles.input, styles.bioInput, focusedField === 'bio' && styles.inputFocused]}
          />
          {saveError ? (
            <Text accessibilityLiveRegion="polite" style={styles.saveErrorText}>{saveError}</Text>
          ) : null}
          <View style={styles.editActions}>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Cancel editing"
              haptic="selection"
              hitSlop={4}
              onPress={() => setEditing(false)}
              containerStyle={styles.cancelButtonWrap}
              style={styles.cancelButton}>
              <Text style={styles.cancelText}>Cancel</Text>
            </PressScale>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Save profile changes"
              accessibilityState={{ busy: saving, disabled: saving }}
              haptic="light"
              hitSlop={4}
              onPress={() => void saveProfile()}
              disabled={saving}
              containerStyle={styles.saveButtonWrap}
              style={styles.saveButton}>
              {saving ? (
                <ActivityIndicator size="small" color={colors.ink} />
              ) : (
                <Text style={styles.saveText}>Save changes</Text>
              )}
            </PressScale>
          </View>
        </Animated.View>
      ) : null}

      <View style={styles.stats}>
        <Stat
          value={stats.watched}
          label="Watched"
          onPress={() => router.push('/library-sheet?segment=watched')}
        />
        <View style={styles.statDivider} />
        <Stat
          value={stats.watchlist}
          label="Watchlist"
          onPress={() => router.push('/library-sheet?segment=watchlist')}
        />
        <View style={styles.statDivider} />
        <Stat
          value={stats.reviews}
          label="Reviews"
          onPress={() => router.push('/library-sheet?segment=reviews')}
        />
        <View style={styles.statDivider} />
        <Stat
          value={stats.favorites}
          label="Favourites"
          accent
          onPress={() => router.push('/library-sheet?segment=favorites')}
        />
      </View>

      <View style={styles.watchTimeCard}>
        <View style={styles.watchTimeIcon}>
          <Ionicons name="time-outline" size={18} color={colors.gold} />
        </View>
        <View style={styles.watchTimeText}>
          <Text style={styles.watchTimeLabel}>Watch time</Text>
          <Text style={styles.watchTimeValue}>{formatWatchTime(stats.watchMinutes)}</Text>
          <Text style={styles.watchTimeBody}>Films, series and episodes together.</Text>
        </View>
      </View>

      {tasteDna ? (
        <View style={styles.dnaCard}>
          <View style={styles.dnaHeader}>
            <View style={styles.dnaHeaderText}>
              <Text style={styles.dnaTitle}>Your Taste DNA</Text>
            </View>
            <View style={styles.dnaScore}>
              <Text style={styles.dnaScoreValue}>{Math.round(tasteDna.confidence * 100)}%</Text>
              <Text style={styles.dnaScoreLabel}>learned</Text>
            </View>
          </View>
          <View style={styles.dnaColumns}>
            <DnaColumn title="Genres" bars={tasteDna.genres.slice(0, 4)} />
            <DnaColumn title="Feelings" bars={tasteDna.emotions.slice(0, 4)} />
          </View>
          <View style={styles.dnaFooter}>
            <Text style={styles.dnaFooterText}>
              {tasteDna.sampleSize} signal{tasteDna.sampleSize === 1 ? '' : 's'} ·{' '}
              {tasteDna.industries.slice(0, 2).map((bar) => bar.label).join(' · ') || 'still learning'}
            </Text>
            <PressScale
              accessibilityRole="button"
              haptic="selection"
              hitSlop={8}
              onPress={() => router.push('/for-you')}
              style={styles.dnaMoodButton}>
              <Ionicons name="color-wand-outline" size={13} color={colors.gold} />
              <Text style={styles.dnaMoodText}>Mood Match</Text>
            </PressScale>
          </View>
        </View>
      ) : null}

      {profile?.taste ? (
        <View style={styles.tasteCard}>
          <View style={styles.tasteHeader}>
            <View style={styles.tasteHeaderText}>
              <Text style={styles.tasteSummary}>{tasteSummary || 'Genres and industries you rate highly'}</Text>
            </View>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Edit taste profile"
              haptic="selection"
              hitSlop={8}
              onPress={() => router.push('/onboarding?edit=1')}
              style={styles.tasteEditButton}>
              <Ionicons name="options-outline" size={14} color={colors.gold} />
              <Text style={styles.tasteEdit}>Edit taste</Text>
            </PressScale>
          </View>
          <View style={styles.tasteChips}>
            <View style={styles.tasteChip}>
              <Text style={styles.tasteChipText}>
                {countryLabel(profile.taste.country)}
              </Text>
            </View>
            {profile.taste.industries.map((key) => (
              <View key={key} style={styles.tasteChip}>
                <Text style={styles.tasteChipText}>
                  {INDUSTRY_BY_KEY.get(key)?.label ?? key}
                </Text>
              </View>
            ))}
            {profile.taste.genres.map((genre) => (
              <View key={genre.id} style={styles.tasteChip}>
                <Text style={styles.tasteChipText}>{genre.name}</Text>
              </View>
            ))}
          </View>
          {profile.taste.directors.length ? (
            <Text style={styles.tasteDirectors}>
              {profile.taste.directors.map((director) => director.name).join(' · ')}
            </Text>
          ) : null}
        </View>
      ) : (
        <PressScale
          accessibilityRole="button"
          accessibilityLabel="Build your taste profile"
          haptic="selection"
          onPress={() => router.push('/onboarding')}
          style={styles.tastePrompt}>
          <View style={styles.tastePromptIcon}>
            <Ionicons name="sparkles" size={17} color={colors.gold} />
          </View>
          <View style={styles.tastePromptText}>
            <Text style={styles.tastePromptTitle}>Build your taste profile</Text>
            <Text style={styles.tastePromptBody}>
              Tell us your country, industries and directors.
            </Text>
          </View>
          <Ionicons name="arrow-forward" size={16} color={colors.gold} />
        </PressScale>
      )}

      <SectionHeader title="Your favourites" />
      {hasFavorites ? (
        <>
          {movieFavorites.length > 0 ? (
            <MovieRail
              title="Favourite films"
              movies={movieFavorites}
              cardWidth={120}
              actionLabel="See all"
              onAction={() => router.push('/library-sheet?segment=favorites')}
            />
          ) : null}
          {seriesFavorites.length > 0 ? (
            <MovieRail
              title="Favourite series"
              movies={seriesFavorites}
              mediaType="tv"
              cardWidth={120}
              actionLabel="See all"
              onAction={() => router.push('/library-sheet?segment=favorites')}
            />
          ) : null}
        </>
      ) : (
        <View style={styles.promptCard}>
          <View style={styles.promptIcon}>
            <Ionicons name="heart-outline" size={17} color={colors.gold} />
          </View>
          <View style={styles.promptText}>
            <Text style={styles.promptTitle}>No favourites yet</Text>
            <Text style={styles.promptBody}>
              Tap the heart on a film or series to save it here.
            </Text>
          </View>
        </View>
      )}

      <View style={styles.reviewsSection}>
        <SectionHeader
          title="Your reviews"
          actionLabel={reviews.length ? 'See all' : undefined}
          onAction={() => router.push('/library-sheet?segment=reviews')}
        />
        {reviews.length ? (
          <View style={styles.reviewList}>
            {reviews.slice(0, 3).map((review) => (
              <ReviewCard key={review.id} review={review} compact />
            ))}
          </View>
        ) : (
          <EmptyState
            icon="create-outline"
            title="No reviews yet"
            body="Open a film or series to write your first review."
            actionLabel="Find a film"
            onAction={() => router.push('/discover')}
          />
        )}
      </View>

      <View style={styles.settings}>
        <Text style={styles.settingsTitle}>Account</Text>
        <SettingsRow
          icon="person-circle-outline"
          label="Profile"
          value={profile ? `@${profile.username}` : ''}
          onPress={profile ? () => router.push(`/user/${profile.username}`) : undefined}
        />
        <View style={styles.settingsDivider} />
        <SettingsRow
          icon="mail-outline"
          label="Email"
          value={user.email}
        />
        <View style={styles.settingsDivider} />
        <SettingsRow
          icon="settings-outline"
          label="Settings"
          value="Privacy, data, legal"
          onPress={() => router.push('/settings')}
        />
        <View style={styles.settingsDivider} />
        <SettingsRow
          icon="log-out-outline"
          label="Sign out"
          danger
          onPress={() => void confirmSignOut()}
        />
      </View>

      <Text style={styles.version}>Cineyra · a Juhenza product</Text>
    </ScrollView>
  );
}

function Stat({
  value,
  label,
  accent,
  onPress,
}: {
  value: number;
  label: string;
  accent?: boolean;
  onPress?: () => void;
}) {
  return (
    <PressScale
      onPress={onPress}
      disabled={!onPress}
      haptic={onPress ? 'selection' : 'none'}
      accessibilityRole={onPress ? 'button' : undefined}
      containerStyle={styles.statWrap}
      style={styles.stat}>
      <Text style={[styles.statValue, accent && styles.statValueAccent]}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </PressScale>
  );
}

function DnaColumn({ title, bars }: { title: string; bars: TasteDnaBar[] }) {
  return (
    <View style={styles.dnaColumn}>
      <Text style={styles.dnaColumnTitle}>{title}</Text>
      {bars.map((bar) => (
        <View key={bar.key} style={styles.dnaBarRow}>
          <View style={styles.dnaBarTop}>
            <Text style={styles.dnaBarLabel} numberOfLines={1}>{bar.label}</Text>
            <Text style={styles.dnaBarValue}>{Math.round(bar.affinity * 100)}</Text>
          </View>
          <View style={styles.dnaBarTrack}>
            <DnaBarFill affinity={bar.affinity} />
          </View>
        </View>
      ))}
    </View>
  );
}

function DnaBarFill({ affinity }: { affinity: number }) {
  const reducedMotion = useReducedMotion();
  const progress = useSharedValue(reducedMotion ? 1 : 0);

  useEffect(() => {
    if (reducedMotion) {
      progress.set(1);
      return;
    }
    progress.set(withTiming(1, { duration: DURATION.move, easing: EASE_OUT }));
  }, [progress, reducedMotion]);

  const fillStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: progress.get() }],
  }));

  return (
    <Animated.View
      style={[
        styles.dnaBarFill,
        { width: `${Math.round(Math.max(0.04, affinity) * 100)}%` },
        fillStyle,
      ]}
    />
  );
}

 function SettingsRow({
   icon,
   label,
   value,
   danger,
   onPress,
 }: {
   icon: keyof typeof Ionicons.glyphMap;
   label: string;
   value?: string;
   danger?: boolean;
   onPress?: () => void;
 }) {
   if (!onPress) {
     return (
       <View style={styles.settingsRow}>
         <Ionicons name={icon} size={17} color={danger ? colors.danger : colors.textSecondary} />
         <Text style={[styles.settingsLabel, danger && styles.settingsLabelDanger]}>{label}</Text>
         <Text style={styles.settingsValue} numberOfLines={1}>
           {value ?? ''}
         </Text>
       </View>
     );
   }
   return (
     <PressScale
       accessibilityRole="button"
       accessibilityLabel={value ? `${label}, ${value}` : label}
       haptic={danger ? 'medium' : 'selection'}
       onPress={onPress}
       style={styles.settingsRow}>
       <Ionicons name={icon} size={17} color={danger ? colors.danger : colors.textSecondary} />
       <Text style={[styles.settingsLabel, danger && styles.settingsLabelDanger]}>{label}</Text>
       <Text style={styles.settingsValue} numberOfLines={1}>
         {value ?? ''}
       </Text>
       <Ionicons name="chevron-forward" size={14} color={colors.textFaint} />
     </PressScale>
   );
 }

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  loadingGate: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    paddingHorizontal: 20,
  },
  saveErrorText: {
    color: colors.danger,
    fontFamily: fonts.body,
    fontSize: 12.5,
    lineHeight: 18,
  },
  disabledHint: {
    opacity: 0.45,
  },
  content: { paddingHorizontal: 20, gap: 20 },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eyebrow: {
    color: colors.gold,
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 1.8,
    textTransform: 'uppercase',
  },
  signOutTop: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  identity: {
    alignItems: 'center',
    gap: 4,
    marginTop: -2,
  },
  avatarWrap: {
    marginBottom: 6,
  },
  avatarBadge: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.gold,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: colors.ink,
  },
  name: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 36,
    lineHeight: 40,
    textAlign: 'center',
  },
  handle: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 12,
  },
  bio: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    maxWidth: 320,
    marginTop: 2,
  },
  identityActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  ghostButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: radius.pill,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  ghostText: {
    color: colors.text,
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  editCard: {
    backgroundColor: colors.panel,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: 14,
    gap: 8,
  },
  editTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 18,
    marginBottom: 2,
  },
  fieldLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 11.5,
    marginTop: 4,
  },
  input: {
    backgroundColor: colors.panelInset,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    color: colors.text,
    fontFamily: fonts.body,
    fontSize: 13.5,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  inputFocused: { borderColor: colors.goldBorderStrong },
  bioInput: {
    minHeight: 70,
    textAlignVertical: 'top',
  },
  editActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  cancelButtonWrap: { flex: 1 },
  cancelButton: {
    minHeight: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panelInset,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  cancelText: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 12,
  },
  saveButtonWrap: { flex: 1.4 },
  saveButton: {
    minHeight: 44,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gold,
  },
  saveText: {
    color: colors.ink,
    fontFamily: fonts.bold,
    fontSize: 12,
  },
  stats: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.panel,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    paddingVertical: 12,
  },
  statWrap: { flex: 1 },
  stat: { alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 44 },
  statValue: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 25,
    lineHeight: 28,
    fontVariant: ['tabular-nums'],
  },
  statValueAccent: { color: colors.gold },
  statLabel: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 10,
  },
  statDivider: {
    width: StyleSheet.hairlineWidth,
    height: 22,
    backgroundColor: colors.border,
  },
  watchTimeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  watchTimeIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(233,182,76,0.09)',
  },
  watchTimeText: { flex: 1, gap: 1 },
  watchTimeLabel: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 11.5,
  },
  watchTimeValue: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 20,
    lineHeight: 23,
  },
  watchTimeBody: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
  },
  dnaCard: {
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(233,182,76,0.28)',
    gap: 10,
  },
  dnaHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  dnaHeaderText: { flex: 1, gap: 2 },
  dnaTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 17,
    lineHeight: 20,
  },
  dnaScore: { alignItems: 'flex-end', gap: 0 },
  dnaScoreValue: {
    color: colors.gold,
    fontFamily: fonts.display,
    fontSize: 18,
    lineHeight: 20,
  },
  dnaScoreLabel: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 9.5,
  },
  dnaColumns: {
    flexDirection: 'row',
    gap: 14,
  },
  dnaColumn: { flex: 1, gap: 7 },
  dnaColumnTitle: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 11.5,
  },
  dnaBarRow: { gap: 3 },
  dnaBarTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  dnaBarLabel: {
    flex: 1,
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 10.5,
  },
  dnaBarValue: {
    color: colors.textFaint,
    fontFamily: fonts.medium,
    fontSize: 9.5,
  },
  dnaBarTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: colors.panelRaised,
  },
  dnaBarFill: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.gold,
    borderRadius: 2,
    transformOrigin: 'left',
  },
  dnaFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingTop: 2,
  },
  dnaFooterText: {
    flex: 1,
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
    lineHeight: 15,
  },
  dnaMoodButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    minHeight: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.goldWash,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.goldBorder,
  },
  dnaMoodText: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 10.5,
  },
  tasteCard: {
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    gap: 10,
  },
  tasteHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  tasteHeaderText: { flex: 1, gap: 2 },
  tasteSummary: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    lineHeight: 17,
  },
  tasteEditButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    minHeight: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.goldWash,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.goldBorder,
  },
  tasteEdit: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 10.5,
  },
  tasteChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  tasteChip: {
    height: 26,
    paddingHorizontal: 9,
    borderRadius: radius.pill,
    justifyContent: 'center',
    backgroundColor: colors.panelRaised,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  tasteChipText: {
    color: colors.textSecondary,
    fontFamily: fonts.medium,
    fontSize: 10,
  },
  tasteDirectors: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
  },
  tastePrompt: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  tastePromptIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(233,182,76,0.09)',
  },
  tastePromptText: { flex: 1, gap: 2 },
  tastePromptTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 13,
  },
  tastePromptBody: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
  },
  promptCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 12,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  promptIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(233,182,76,0.09)',
  },
  promptText: { flex: 1, gap: 2 },
  promptTitle: {
    color: colors.text,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
  },
  promptBody: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11,
    lineHeight: 16,
  },
  reviewsSection: { gap: 10 },
  reviewList: { gap: 10 },
  settings: { gap: 2 },
  loading: { paddingVertical: 30 },
  settingsTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 17,
    lineHeight: 21,
    paddingTop: 6,
    paddingBottom: 4,
  },
  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    height: 44,
  },
  settingsLabel: {
    color: colors.text,
    fontFamily: fonts.medium,
    fontSize: 13,
    flex: 1,
  },
  settingsLabelDanger: { color: colors.danger },
  settingsValue: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11.5,
    maxWidth: 160,
  },
  settingsDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
  },
  version: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10,
    textAlign: 'center',
    opacity: 0.7,
  },
});
