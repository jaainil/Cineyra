import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/ui/avatar';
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
  const { user, signOut } = useAuth();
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
    } catch (error) {
      settingsQuery.setData({ settings: previous });
      setSettingsError(error instanceof Error ? error.message : 'Could not save. Try again in a moment.');
    } finally {
      settingsWrite.current = false;
      setSavingSettings(false);
    }
  }

  async function exportData() {
    setSaving(true);
    setExportError('');
    try {
      const data = await api<Record<string, unknown>>('/api/account/export');
      await saveAccountExport(JSON.stringify(data, null, 2));
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Could not export. Try again in a moment.');
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    setActionError('');
    // confirmAction (not Alert.alert) so the confirmation also works on web,
    // where Alert.alert is a no-op and this button was previously dead.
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
      const result = await api<{ authDeleted: boolean }>('/api/account', { method: 'DELETE' });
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
    try {
      await api('/api/blocks', { method: 'POST', body: { userId: person.id, blocked: false } });
      blocksQuery.setData({
        users: (blocksQuery.data?.users ?? []).filter((item) => item.id !== person.id),
      });
    } catch (error) {
      setActionError(
        error instanceof Error ? `Could not unblock: ${error.message}` : 'Could not unblock. Try again.',
      );
    }
  }

  if (!user) {
    return (
      <View style={[styles.center, { paddingTop: insets.top }]}>
        <Text style={styles.emptyText}>Sign in to manage your account.</Text>
        <Pressable onPress={() => router.push('/sign-in')} style={styles.primaryButton}>
          <Text style={styles.primaryButtonText}>Sign in</Text>
        </Pressable>
        <View style={styles.signedOutLegal}>
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push('/legal/privacy')}
            style={({ pressed }) => [styles.signedOutLegalLink, pressed && styles.pressed]}>
            <Text style={styles.signedOutLegalText}>Privacy Policy</Text>
          </Pressable>
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push('/legal/terms')}
            style={({ pressed }) => [styles.signedOutLegalLink, pressed && styles.pressed]}>
            <Text style={styles.signedOutLegalText}>Terms of Use</Text>
          </Pressable>
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push('/legal/about')}
            style={({ pressed }) => [styles.signedOutLegalLink, pressed && styles.pressed]}>
            <Text style={styles.signedOutLegalText}>About & support</Text>
          </Pressable>
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push('/legal/delete-account')}
            style={({ pressed }) => [styles.signedOutLegalLink, pressed && styles.pressed]}>
            <Text style={styles.signedOutLegalText}>Delete your account</Text>
          </Pressable>
        </View>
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
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}
            style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
            <Ionicons name="arrow-back" size={19} color={colors.text} />
          </Pressable>
          <Text style={styles.topTitle}>Settings</Text>
          <View style={styles.placeholder}>
            {savingSettings ? (
              <ActivityIndicator accessibilityLabel="Saving settings" color={colors.gold} size="small" />
            ) : null}
          </View>
        </View>

        <Text style={styles.title}>Your account,{'\n'}your rules.</Text>

        <Section title="Privacy">
          {settingsQuery.error || settingsError ? (
            <Text accessibilityLiveRegion="polite" style={styles.emptyRow}>{settingsQuery.error ?? settingsError}</Text>
          ) : null}
          {settingsQuery.error ? (
            <Pressable accessibilityRole="button" onPress={settingsQuery.refresh} style={styles.ghostButton}>
              <Text style={styles.ghostButtonText}>Retry loading privacy settings</Text>
            </Pressable>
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
              <Pressable accessibilityRole="button" onPress={blocksQuery.refresh} style={styles.ghostButton}>
                <Text style={styles.ghostButtonText}>Retry</Text>
              </Pressable>
            </View>
          ) : blocksQuery.isLoading ? (
            <ActivityIndicator color={colors.gold} style={styles.loading} />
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
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void unblock(person)}
                    style={({ pressed }) => [styles.ghostButton, pressed && styles.pressed]}>
                    <Text style={styles.ghostButtonText}>Unblock</Text>
                  </Pressable>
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

        <Pressable
          accessibilityRole="button"
          onPress={() => void signOut()}
          style={({ pressed }) => [styles.signOut, pressed && styles.pressed]}>
          <Ionicons name="log-out-outline" size={17} color={colors.danger} />
          <Text style={styles.signOutText}>Sign out</Text>
        </Pressable>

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
      <Text style={styles.sectionTitle}>{title}</Text>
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
    <View style={styles.row}>
      <Ionicons name={icon} size={18} color={colors.textSecondary} />
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        {hint ? <Text style={styles.rowHint}>{hint}</Text> : null}
      </View>
      <Switch
        accessibilityLabel={label}
        disabled={disabled}
        value={value}
        onValueChange={onValueChange}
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
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed, busy && styles.busy]}>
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
    </Pressable>
  );
}

function Divider() {
  return <View style={styles.divider} />;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  content: { paddingHorizontal: spacing.xl, gap: spacing.xl },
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
    textTransform: 'uppercase',
  },
  title: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 40,
    lineHeight: 42,
    marginTop: spacing.sm,
  },
  section: { gap: 8 },
  sectionTitle: {
    color: colors.gold,
    fontFamily: fonts.semibold,
    fontSize: 9.5,
    letterSpacing: 1.5,
    textTransform: 'uppercase',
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
    gap: 11,
    paddingHorizontal: 14,
    paddingVertical: 13,
    minHeight: 58,
  },
  rowText: { flex: 1, gap: 2 },
  rowLabel: { color: colors.text, fontFamily: fonts.medium, fontSize: 12.5 },
  rowHint: { color: colors.textFaint, fontFamily: fonts.body, fontSize: 10.5, lineHeight: 14 },
  dangerText: { color: colors.danger },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginLeft: 43,
  },
  emptyRow: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 11.5,
    lineHeight: 17,
    padding: 14,
  },
  loading: { paddingVertical: 24 },
  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  personText: { flex: 1, gap: 1 },
  ghostButton: {
    paddingHorizontal: 11,
    height: 30,
    borderRadius: radius.pill,
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  ghostButtonText: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 10.5 },
  signOut: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,114,104,0.35)',
    backgroundColor: 'rgba(255,114,104,0.07)',
  },
  signOutText: { color: colors.danger, fontFamily: fonts.semibold, fontSize: 12.5 },
  primaryButton: {
    height: 44,
    paddingHorizontal: 20,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gold,
  },
  primaryButtonText: { color: colors.ink, fontFamily: fonts.bold, fontSize: 12.5 },
  signedOutLegal: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, paddingHorizontal: spacing.xl },
  signedOutLegalLink: {
    paddingHorizontal: 11,
    height: 30,
    justifyContent: 'center',
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderStrong,
  },
  signedOutLegalText: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 10.5 },
  footer: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 10,
    textAlign: 'center',
  },
  busy: { opacity: 0.6 },
  pressed: { opacity: 0.7 },
});
