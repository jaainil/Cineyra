import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/ui/avatar';
import { PressScale, triggerHaptic } from '@/components/ui/press-scale';
import { Skeleton } from '@/components/ui/skeleton';
import { colors, fonts, radius, spacing } from '@/constants/tokens';
import { LEGAL } from '@/constants/legal';
import { useApi } from '@/hooks/use-api';
import { api } from '@/lib/api';
import { confirmAction } from '@/lib/confirm';
import { useAuth } from '@/lib/auth-context';
import { saveAccountExport } from '@/lib/save-account-export';
import type { BlockedUser, UserSettings } from '@/types/movie';

const DEFAULT_SETTINGS: UserSettings = {
  profileVisibility: 'public',
  allowTagging: true,
  showWatchTime: true,
  emailNotifications: true,
  taggingNotifications: true,
  releaseReminders: true,
};

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const { user, signOut, isLoading: authLoading } = useAuth();
  const settingsQuery = useApi<{ settings: UserSettings }>(user ? '/api/settings' : null);
  const blocksQuery = useApi<{ users: BlockedUser[] }>(user ? '/api/blocks' : null);
  const settings = settingsQuery.data?.settings ?? DEFAULT_SETTINGS;
  const [saving, setSaving] = useState(false);
  const [exportError, setExportError] = useState('');
  const [settingsError, setSettingsError] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const settingsWrite = useRef(false);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState('');
  const [unblockingId, setUnblockingId] = useState<string | null>(null);

  async function update(patch: Partial<UserSettings>) {
    if (settingsWrite.current || !settingsQuery.data) return;
    settingsWrite.current = true;
    setSavingSettings(true);
    setSettingsError('');
    const previous = settings;
    settingsQuery.setData({ settings: { ...previous, ...patch } });
    try {
      const result = await api<{ settings: UserSettings }>('/api/settings', {
        method: 'PATCH',
        body: patch,
      });
      settingsQuery.setData({ settings: result.settings });
      triggerHaptic('selection');
    } catch (error) {
      settingsQuery.setData({ settings: previous });
      setSettingsError(error instanceof Error ? error.message : 'Could not save. Try again in a moment.');
      triggerHaptic('error');
    } finally {
      settingsWrite.current = false;
      setSavingSettings(false);
    }
  }

  async function exportData() {
    setSaving(true);
    setExportError('');
    try {
      const data = await api<Record<string, unknown>>('/api/account/export', { freshAuth: true });
      await saveAccountExport(JSON.stringify(data, null, 2));
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Could not export. Try again in a moment.');
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    setActionError('');
    // Keep the destructive confirmation behind an explicit alert dialog.
    const confirmed = await confirmAction({
      title: 'Delete your account?',
      message: 'This removes your profile, library, reviews, likes, tags and settings. It cannot be undone.',
      confirmLabel: 'Delete account',
      destructive: true,
    });
    if (confirmed) void deleteAccount();
  }

  async function deleteAccount() {
    if (deleting) return;
    setDeleting(true);
    try {
      const result = await api<{ authDeleted: boolean }>('/api/account', { method: 'DELETE', freshAuth: true });
      await signOut();
      router.replace({
        pathname: '/legal/delete-account',
        params: { result: result.authDeleted ? 'complete' : 'pending' },
      });
    } catch (error) {
      setActionError(
        error instanceof Error ? `Could not delete account: ${error.message}` : 'Could not delete account. Try again or contact support.',
      );
    } finally {
      setDeleting(false);
    }
  }

  async function unblock(person: BlockedUser) {
    if (unblockingId !== null) return;
    setUnblockingId(person.id);
    try {
      await api('/api/blocks', { method: 'POST', body: { userId: person.id, blocked: false } });
      blocksQuery.setData({
        users: (blocksQuery.data?.users ?? []).filter((item) => item.id !== person.id),
      });
      triggerHaptic('success');
    } catch (error) {
      setActionError(
        error instanceof Error ? `Could not unblock: ${error.message}` : 'Could not unblock. Try again.',
      );
      triggerHaptic('error');
    } finally {
      setUnblockingId(null);
    }
  }

  if (!user) {
    if (authLoading) {
      return (
        <View style={[styles.center, { paddingTop: insets.top }]}>
          <ActivityIndicator color={colors.gold} />
        </View>
      );
    }
    return (
      <View style={[styles.center, { paddingTop: insets.top }]}>
        <Text style={styles.emptyText}>Sign in to manage your account.</Text>
        <PressScale
          accessibilityRole="button"
          accessibilityLabel="Sign in"
          haptic="selection"
          hitSlop={4}
          onPress={() => router.push('/sign-in')}
          style={styles.primaryButton}>
          <Text style={styles.primaryButtonText}>Sign in</Text>
        </PressScale>
        <View style={styles.signedOutLegal}>
          <PressScale
            accessibilityRole="link"
            haptic="selection"
            onPress={() => router.push('/legal/privacy')}
            style={styles.signedOutLegalLink}>
            <Text style={styles.signedOutLegalText}>Privacy Policy</Text>
          </PressScale>
          <PressScale
            accessibilityRole="link"
            haptic="selection"
            onPress={() => router.push('/legal/terms')}
            style={styles.signedOutLegalLink}>
            <Text style={styles.signedOutLegalText}>Terms of Use</Text>
          </PressScale>
          <PressScale
            accessibilityRole="link"
            haptic="selection"
            onPress={() => router.push('/legal/about')}
            style={styles.signedOutLegalLink}>
            <Text style={styles.signedOutLegalText}>About & support</Text>
          </PressScale>
          <PressScale
            accessibilityRole="link"
            haptic="selection"
            onPress={() => router.push('/legal/delete-account')}
            style={styles.signedOutLegalLink}>
            <Text style={styles.signedOutLegalText}>Delete your account</Text>
          </PressScale>
        </View>
      </View>
    );
  }

  if (settingsQuery.isLoading && !settingsQuery.data) {
    return (
      <View style={styles.root}>
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 48 },
          ]}
          showsVerticalScrollIndicator={false}>
          <View style={styles.topBar}>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Go back"
              haptic="selection"
              hitSlop={4}
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}
              style={styles.back}>
              <Ionicons name="arrow-back" size={19} color={colors.text} />
            </PressScale>
            <Text style={styles.topTitle}>Settings</Text>
            <View style={styles.placeholder} />
          </View>
          <Skeleton width="72%" height={28} />
          {[0, 1, 2].map((section) => (
            <View key={section} style={styles.section}>
              <Skeleton width={82} height={10} />
              <View style={styles.skeletonCard}>
                {[0, 1, 2].map((row) => (
                  <View key={row} style={styles.skeletonSettingRow}>
                    <Skeleton width={18} height={18} radius={9} />
                    <View style={styles.skeletonSettingText}>
                      <Skeleton width="46%" height={11} />
                      <Skeleton width="72%" height={9} />
                    </View>
                    <Skeleton width={36} height={20} radius={10} />
                  </View>
                ))}
              </View>
            </View>
          ))}
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 48 },
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.topBar}>
          <PressScale
            accessibilityRole="button"
            accessibilityLabel="Go back"
            haptic="selection"
            hitSlop={4}
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}
            style={styles.back}>
            <Ionicons name="arrow-back" size={19} color={colors.text} />
          </PressScale>
          <Text style={styles.topTitle}>Settings</Text>
          <View style={styles.placeholder}>
            {savingSettings ? (
              <ActivityIndicator accessibilityLabel="Saving settings" color={colors.gold} size="small" />
            ) : null}
          </View>
        </View>

        <Text accessibilityRole="header" style={styles.title}>Your account,{'\n'}your rules.</Text>

        <Section title="Privacy">
          {settingsQuery.error || settingsError ? (
            <Text accessibilityLiveRegion="polite" style={styles.emptyRow}>{settingsQuery.error ?? settingsError}</Text>
          ) : null}
          {settingsQuery.error ? (
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Retry loading privacy settings"
              haptic="selection"
              hitSlop={4}
              onPress={settingsQuery.refresh}
              style={styles.ghostButton}>
              <Text style={styles.ghostButtonText}>Retry loading privacy settings</Text>
            </PressScale>
          ) : null}
          <ToggleRow
            icon="globe-outline"
            label="Public profile"
            hint="Anyone can see your profile and reviews"
            value={settings.profileVisibility === 'public'}
            disabled={savingSettings || !settingsQuery.data}
            onValueChange={(value) =>
              void update({ profileVisibility: value ? 'public' : 'private' })
            }
          />
          <Divider />
          <ToggleRow
            icon="pricetag-outline"
            label="Allow tagging"
            hint="People can invite you to review a film"
            value={settings.allowTagging}
            disabled={savingSettings || !settingsQuery.data}
            onValueChange={(value) => void update({ allowTagging: value })}
          />
          <Divider />
          <ToggleRow
            icon="time-outline"
            label="Show watch time"
            hint="Display your total watch time on your profile"
            value={settings.showWatchTime}
            disabled={savingSettings || !settingsQuery.data}
            onValueChange={(value) => void update({ showWatchTime: value })}
          />
          <Divider />
          <ToggleRow
            icon="chatbubble-ellipses-outline"
            label="Tag notifications"
            hint="In-app alerts when someone tags you in a review"
            value={settings.taggingNotifications}
            disabled={savingSettings || !settingsQuery.data}
            onValueChange={(value) => void update({ taggingNotifications: value })}
          />
          <Divider />
          <ToggleRow
            icon="notifications-outline"
            label="Release reminders"
            hint="In-app alerts before titles you follow are released"
            value={settings.releaseReminders}
            disabled={savingSettings || !settingsQuery.data}
            onValueChange={(value) => void update({ releaseReminders: value })}
          />
          <Divider />
          <ToggleRow
            icon="mail-outline"
            label="Email notifications"
            hint="Account and security emails only"
            value={settings.emailNotifications}
            disabled={savingSettings || !settingsQuery.data}
            onValueChange={(value) => void update({ emailNotifications: value })}
          />
        </Section>

        <Section title="Blocked people">
          {blocksQuery.error && !blocksQuery.data ? (
            <View>
              <Text accessibilityLiveRegion="polite" style={styles.emptyRow}>
                Couldn’t load blocked people. {blocksQuery.error}
              </Text>
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Retry loading blocked people"
                haptic="selection"
                hitSlop={4}
                onPress={blocksQuery.refresh}
                style={styles.ghostButton}>
                <Text style={styles.ghostButtonText}>Retry</Text>
              </PressScale>
            </View>
           ) : blocksQuery.isLoading ? (
             <View>
               {[0, 1].map((index) => (
                 <View key={index} style={styles.personRow}>
                   <Skeleton width={34} height={34} radius={17} />
                   <View style={styles.personText}>
                     <Skeleton width="44%" height={11} />
                     <Skeleton width="30%" height={9} />
                   </View>
                   <Skeleton width={64} height={28} radius={14} />
                 </View>
               ))}
             </View>
           ) : blocksQuery.data?.users.length ? (
            blocksQuery.data.users.map((person, index) => (
              <View key={person.id}>
                {index > 0 ? <Divider /> : null}
                <View style={styles.personRow}>
                  <Avatar
                    name={person.displayName}
                    uri={person.avatarUrl}
                    seed={person.id}
                    size={34}
                  />
                  <View style={styles.personText}>
                    <Text style={styles.rowLabel} numberOfLines={1}>
                      {person.displayName}
                    </Text>
                    <Text style={styles.rowHint} numberOfLines={1}>
                      @{person.username}
                    </Text>
                  </View>
                   <PressScale
                     accessibilityRole="button"
                     accessibilityLabel={`Unblock ${person.displayName}`}
                     accessibilityState={{ busy: unblockingId === person.id, disabled: unblockingId !== null }}
                     haptic="selection"
                     hitSlop={4}
                     disabled={unblockingId !== null}
                     onPress={() => void unblock(person)}
                     style={styles.ghostButton}>
                     {unblockingId === person.id ? (
                       <ActivityIndicator size="small" color={colors.textSecondary} />
                     ) : (
                       <Text style={styles.ghostButtonText}>Unblock</Text>
                     )}
                   </PressScale>
                </View>
              </View>
            ))
          ) : (
            <Text style={styles.emptyRow}>
              You haven’t blocked anyone. Use the review menu to block someone.
            </Text>
          )}
        </Section>

        <Section title="Your data">
          <ActionRow
            icon="download-outline"
            label="Download my data"
            hint="Download your account and activity as a JSON file"
            onPress={() => void exportData()}
            busy={saving}
          />
          {exportError ? <Text accessibilityLiveRegion="polite" style={styles.emptyRow}>{exportError}</Text> : null}
          <Divider />
          <ActionRow
            icon="trash-outline"
            label="Delete account"
            hint="Permanently remove your account and content"
            danger
            onPress={() => void confirmDelete()}
            busy={deleting}
          />
          {actionError ? <Text accessibilityLiveRegion="polite" style={styles.emptyRow}>{actionError}</Text> : null}
        </Section>

        <Section title="Legal">
          <ActionRow
            icon="shield-checkmark-outline"
            label="Privacy Policy"
            onPress={() => router.push('/legal/privacy')}
          />
          <Divider />
          <ActionRow
            icon="document-text-outline"
            label="Terms of Use"
            onPress={() => router.push('/legal/terms')}
          />
          <Divider />
          <ActionRow
            icon="information-circle-outline"
            label="About Cineyra"
            hint="Version, support, TMDB attribution and AI disclosure"
            onPress={() => router.push('/legal/about')}
          />
          <Divider />
          <ActionRow
            icon="trash-outline"
            label="Delete your account"
            hint="How deletion works, with or without the app"
            onPress={() => router.push('/legal/delete-account')}
          />
        </Section>

         <PressScale
           accessibilityRole="button"
           accessibilityLabel="Sign out"
           haptic="selection"
           onPress={() => void signOut()}
           style={styles.signOut}>
          <Ionicons name="log-out-outline" size={17} color={colors.danger} />
          <Text style={styles.signOutText}>Sign out</Text>
        </PressScale>

        <Text style={styles.footer}>
          {LEGAL.product} · {LEGAL.entity} · {LEGAL.supportEmail}
        </Text>
      </ScrollView>
    </View>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  );
}

function ToggleRow({
  icon,
  label,
  hint,
  value,
  disabled,
  onValueChange,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  hint?: string;
  value: boolean;
  disabled: boolean;
  onValueChange: (value: boolean) => void;
}) {
  return (
    <View style={[styles.row, disabled && styles.rowDisabled]}>
      <Ionicons name={icon} size={18} color={colors.textSecondary} />
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        {hint ? <Text style={styles.rowHint}>{hint}</Text> : null}
      </View>
      <Switch
        accessibilityLabel={label}
        disabled={disabled}
        value={value}
        onValueChange={(next) => {
          if (!disabled) onValueChange(next);
        }}
        trackColor={{ false: colors.panelRaised, true: 'rgba(233,182,76,0.55)' }}
        thumbColor={value ? colors.gold : colors.textFaint}
        ios_backgroundColor={colors.panelRaised}
      />
    </View>
  );
}

function ActionRow({
  icon,
  label,
  hint,
  danger,
  onPress,
  busy,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  hint?: string;
  danger?: boolean;
  onPress: () => void;
  busy?: boolean;
}) {
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={hint ? `${label}. ${hint}` : label}
      accessibilityState={{ busy: !!busy, disabled: !!busy }}
      disabled={busy}
      haptic={danger ? 'medium' : 'selection'}
      onPress={onPress}
      style={[styles.row, busy && styles.busy]}>
      <Ionicons name={icon} size={18} color={danger ? colors.danger : colors.textSecondary} />
      <View style={styles.rowText}>
        <Text style={[styles.rowLabel, danger && styles.dangerText]}>{label}</Text>
        {hint ? <Text style={styles.rowHint}>{hint}</Text> : null}
      </View>
      {busy ? (
        <ActivityIndicator size="small" color={colors.gold} />
      ) : (
        <Ionicons name="chevron-forward" size={15} color={colors.textFaint} />
      )}
    </PressScale>
  );
}

function Divider() {
  return <View style={styles.divider} />;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  content: { paddingHorizontal: 20, gap: 18 },
  center: { flex: 1, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', gap: 12 },
  emptyText: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 13 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  back: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  placeholder: { width: 38 },
  topTitle: {
    color: colors.textSecondary,
    fontFamily: fonts.semibold,
    fontSize: 10,
    letterSpacing: 1.6,
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 28,
    lineHeight: 31,
    letterSpacing: -0.2,
    marginTop: spacing.xs,
  },
  section: { gap: 6 },
  sectionTitle: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 10,
    letterSpacing: 1.4,
  },
  sectionBody: {
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 52,
  },
  rowText: { flex: 1, gap: 2 },
  rowLabel: { color: colors.text, fontFamily: fonts.medium, fontSize: 13 },
  rowHint: { color: colors.textFaint, fontFamily: fonts.body, fontSize: 11, lineHeight: 15 },
  dangerText: { color: colors.danger },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginLeft: 40,
  },
  emptyRow: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11.5,
    lineHeight: 17,
    padding: 12,
  },
  loading: { paddingVertical: 24 },
  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  personText: { flex: 1, gap: 1 },
  ghostButton: {
    paddingHorizontal: 11,
    minHeight: 36,
    borderRadius: radius.pill,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  ghostButtonText: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 11.5 },
  signOut: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    height: 44,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,114,104,0.35)',
    backgroundColor: 'rgba(255,114,104,0.07)',
  },
  signOutText: { color: colors.danger, fontFamily: fonts.semibold, fontSize: 12.5 },
  primaryButton: {
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gold,
  },
  primaryButtonText: { color: colors.ink, fontFamily: fonts.bold, fontSize: 12.5 },
  signedOutLegal: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, paddingHorizontal: 20 },
  signedOutLegalLink: {
    paddingHorizontal: 11,
    minHeight: 36,
    justifyContent: 'center',
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  signedOutLegalText: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 10.5 },
  footer: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10.5,
    textAlign: 'center',
  },
  busy: { opacity: 0.6 },
  rowDisabled: { opacity: 0.55 },
  skeletonCard: {
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  skeletonSettingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 12,
    minHeight: 52,
  },
  skeletonSettingText: { flex: 1, gap: 5 },
});
