import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AuthButton, AuthFeedback, AuthField, AuthLink } from '@/components/ui/auth-page';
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

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const { user, signOut, isLoading: authLoading } = useAuth();
  const settingsQuery = useApi<{ settings: UserSettings }>(user ? '/api/settings' : null);
  const blocksQuery = useApi<{ users: BlockedUser[] }>(user ? '/api/blocks' : null);
  const settings = settingsQuery.data?.settings;
  const [saving, setSaving] = useState(false);
  const [exportError, setExportError] = useState('');
  const [confirming, setConfirming] = useState<'export' | 'delete' | null>(null);
  const [settingsError, setSettingsError] = useState('');
  const [savingSettings, setSavingSettings] = useState(false);
  const settingsWrite = useRef(false);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState('');
  const [unblockError, setUnblockError] = useState('');
  const [unblockingId, setUnblockingId] = useState<string | null>(null);
  const contentInsets = {
    paddingTop: insets.top + spacing.lg,
    paddingBottom: insets.bottom + spacing.xxxl,
    paddingLeft: Math.max(spacing.xl, insets.left),
    paddingRight: Math.max(spacing.xl, insets.right),
  };

  async function update(patch: Partial<UserSettings>) {
    if (settingsWrite.current || !settings) return;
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

  function askPassword(action: 'export' | 'delete') {
    setExportError('');
    setActionError('');
    setConfirming((current) => (current === action ? null : action));
  }

  async function exportData(password: string) {
    if (saving) return;
    setSaving(true);
    setExportError('');
    try {
      const data = await api<Record<string, unknown>>('/api/account/export', {
        method: 'POST',
        body: { password },
        freshAuth: true,
      });
      setConfirming(null);
      await saveAccountExport(JSON.stringify(data, null, 2));
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Could not export. Try again in a moment.');
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete(password: string) {
    if (deleting) return;
    setActionError('');
    // Keep the destructive confirmation behind an explicit alert dialog.
    const confirmed = await confirmAction({
      title: 'Delete your account?',
      message: 'This removes your profile, library, reviews, likes, tags and settings. It cannot be undone.',
      confirmLabel: 'Delete account',
      destructive: true,
    });
    if (confirmed) void deleteAccount(password);
  }

  async function deleteAccount(password: string) {
    if (deleting) return;
    setDeleting(true);
    try {
      const result = await api<{ authDeleted: boolean }>('/api/account', {
        method: 'DELETE',
        body: { password },
        freshAuth: true,
      });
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
    setUnblockError('');
    try {
      await api('/api/blocks', { method: 'POST', body: { userId: person.id, blocked: false } });
      blocksQuery.setData({
        users: (blocksQuery.data?.users ?? []).filter((item) => item.id !== person.id),
      });
      triggerHaptic('success');
    } catch (error) {
      setUnblockError(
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
          <ActivityIndicator accessibilityLabel="Checking your account" color={colors.gold} />
        </View>
      );
    }
    return (
      <View style={styles.root}>
        <ScrollView contentContainerStyle={[styles.content, contentInsets]}>
          <SettingsHeader />
          <View style={styles.signedOutCard}>
            <Text style={styles.subtitle}>Sign in to manage your account, privacy and notifications.</Text>
            <PressScale
              accessibilityRole="button"
              accessibilityLabel="Sign in"
              haptic="selection"
              onPress={() => router.push('/sign-in')}
              style={styles.primaryButton}>
              <Text style={styles.primaryButtonText}>Sign in</Text>
            </PressScale>
          </View>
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
        </ScrollView>
      </View>
    );
  }

  if (settingsQuery.isLoading && !settingsQuery.data) {
    return (
      <View style={styles.root}>
        <ScrollView
          contentContainerStyle={[styles.content, contentInsets]}
          showsVerticalScrollIndicator={false}>
          <SettingsHeader subtitle="Manage what you share, how you’re notified, and your account data." />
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
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, contentInsets]}
        showsVerticalScrollIndicator={false}>
        <SettingsHeader
          subtitle="Manage what you share, how you’re notified, and your account data."
          saving={savingSettings}
        />

        {settingsQuery.error || settingsError ? (
          <View style={styles.feedback}>
            <AuthFeedback message={settingsQuery.error ?? settingsError} />
            {settingsQuery.error ? (
              <PressScale
                accessibilityRole="button"
                accessibilityLabel="Retry loading privacy settings"
                haptic="selection"
                onPress={settingsQuery.refresh}
                style={styles.ghostButton}>
                <Text style={styles.ghostButtonText}>Retry loading privacy settings</Text>
              </PressScale>
            ) : null}
          </View>
        ) : null}

        {settings ? (
          <>
            <Section title="Privacy">
              <ToggleRow
                icon="globe-outline"
                label="Public profile"
                hint="Anyone can see your profile and reviews"
                value={settings.profileVisibility === 'public'}
                disabled={savingSettings}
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
                disabled={savingSettings}
                onValueChange={(value) => void update({ allowTagging: value })}
              />
              <Divider />
              <ToggleRow
                icon="time-outline"
                label="Show watch time"
                hint="Display your total watch time on your profile"
                value={settings.showWatchTime}
                disabled={savingSettings}
                onValueChange={(value) => void update({ showWatchTime: value })}
              />
            </Section>

            <Section title="Notifications">
              <ToggleRow
                icon="chatbubble-ellipses-outline"
                label="Tag notifications"
                hint="In-app alerts when someone tags you in a review"
                value={settings.taggingNotifications}
                disabled={savingSettings}
                onValueChange={(value) => void update({ taggingNotifications: value })}
              />
              <Divider />
              <ToggleRow
                icon="notifications-outline"
                label="Release reminders"
                hint="In-app alerts before titles you follow are released"
                value={settings.releaseReminders}
                disabled={savingSettings}
                onValueChange={(value) => void update({ releaseReminders: value })}
              />
              <Divider />
              <ToggleRow
                icon="mail-outline"
                label="Email notifications"
                hint="Account and security emails only"
                value={settings.emailNotifications}
                disabled={savingSettings}
                onValueChange={(value) => void update({ emailNotifications: value })}
              />
            </Section>
          </>
        ) : null}

        <Section title="Blocked people">
          {unblockError ? <View style={styles.insetFeedback}><AuthFeedback message={unblockError} /></View> : null}
          {blocksQuery.error && !blocksQuery.data ? (
            <View style={styles.insetFeedback}>
              <AuthFeedback message={`Couldn’t load blocked people. ${blocksQuery.error}`} />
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
            onPress={() => askPassword('export')}
            busy={saving}
          />
          {confirming === 'export' ? (
            <PasswordConfirm
              label="Download"
              busy={saving}
              onConfirm={(password) => void exportData(password)}
              onCancel={() => askPassword('export')}
            />
          ) : null}
          {exportError ? <View style={styles.insetFeedback}><AuthFeedback message={exportError} /></View> : null}
          <Divider />
          <ActionRow
            icon="trash-outline"
            label="Delete account"
            hint="Permanently remove your account and content"
            danger
            onPress={() => askPassword('delete')}
            busy={deleting}
          />
          {confirming === 'delete' ? (
            <PasswordConfirm
              label="Continue"
              busy={deleting}
              onConfirm={(password) => void confirmDelete(password)}
              onCancel={() => askPassword('delete')}
            />
          ) : null}
          {actionError ? <View style={styles.insetFeedback}><AuthFeedback message={actionError} /></View> : null}
        </Section>

        <Section title="Support & legal">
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

function SettingsHeader({ subtitle, saving }: { subtitle?: string; saving?: boolean }) {
  return (
    <View style={styles.heading}>
      <View style={styles.topBar}>
        <PressScale
          accessibilityRole="button"
          accessibilityLabel="Go back"
          haptic="selection"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/profile'))}
          style={styles.back}>
          <Ionicons name="arrow-back" size={19} color={colors.text} />
        </PressScale>
        {saving ? (
          <ActivityIndicator accessibilityLabel="Saving settings" color={colors.gold} size="small" />
        ) : null}
      </View>
      <Text accessibilityRole="header" style={styles.title}>Settings</Text>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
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
        accessibilityHint={hint}
        disabled={disabled}
        value={value}
        onValueChange={(next) => {
          if (!disabled) onValueChange(next);
        }}
        trackColor={{ false: colors.panelRaised, true: colors.goldBorderStrong }}
        thumbColor={Platform.OS !== 'web' && value ? colors.gold : colors.textFaint}
        {...(Platform.OS === 'web' ? { activeThumbColor: colors.gold } : undefined)}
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

function PasswordConfirm({
  label,
  busy,
  onConfirm,
  onCancel,
}: {
  label: string;
  busy: boolean;
  onConfirm: (password: string) => void;
  onCancel: () => void;
}) {
  const [password, setPassword] = useState('');
  return (
    <View style={styles.passwordConfirm}>
      <AuthField
        label="Confirm your password"
        value={password}
        onChangeText={setPassword}
        autoCapitalize="none"
        autoComplete="current-password"
        autoCorrect={false}
        autoFocus
        editable={!busy}
        maxLength={256}
        returnKeyType="done"
        secureTextEntry
        onSubmitEditing={() => {
          if (password && !busy) onConfirm(password);
        }}
      />
      <AuthButton label={label} busy={busy} disabled={!password} onPress={() => onConfirm(password)} />
      <AuthLink label="Cancel" disabled={busy} onPress={onCancel} />
    </View>
  );
}

function Divider() {
  return <View style={styles.divider} />;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.ink },
  content: { width: '100%', maxWidth: 680, alignSelf: 'center', gap: spacing.xl },
  center: { flex: 1, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center', gap: 12 },
  heading: { gap: spacing.sm },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.lg,
  },
  back: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.panel,
  },
  title: { color: colors.text, fontFamily: fonts.display, fontSize: 42, lineHeight: 44 },
  subtitle: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 15, lineHeight: 22 },
  section: { gap: spacing.sm },
  sectionTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 25,
    lineHeight: 30,
  },
  sectionBody: {
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    minHeight: 62,
  },
  rowText: { flex: 1, gap: 2 },
  rowLabel: { color: colors.text, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 19 },
  rowHint: { color: colors.textSecondary, fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
  dangerText: { color: colors.danger },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.border,
    marginHorizontal: spacing.lg,
  },
  emptyRow: {
    color: colors.textSecondary,
    fontFamily: fonts.body,
    fontSize: 14,
    lineHeight: 21,
    padding: spacing.lg,
  },
  feedback: { alignItems: 'flex-start', gap: spacing.sm },
  passwordConfirm: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, gap: spacing.md },
  insetFeedback: { padding: spacing.md, gap: spacing.sm, alignItems: 'flex-start' },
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
    minHeight: 44,
    borderRadius: radius.pill,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.panelRaised,
  },
  ghostButtonText: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 12 },
  signOut: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minHeight: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.dangerTint,
  },
  signOutText: { color: colors.danger, fontFamily: fonts.semibold, fontSize: 13 },
  primaryButton: {
    minHeight: 48,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gold,
  },
  primaryButtonText: { color: colors.ink, fontFamily: fonts.bold, fontSize: 13 },
  signedOutCard: {
    gap: spacing.lg,
    padding: spacing.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
  },
  signedOutLegal: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  signedOutLegalLink: {
    paddingHorizontal: 11,
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: radius.pill,
    backgroundColor: colors.panelRaised,
  },
  signedOutLegalText: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 13 },
  footer: {
    color: colors.textFaint,
    fontFamily: fonts.body,
    fontSize: 12,
    textAlign: 'center',
  },
  busy: { opacity: 0.6 },
  rowDisabled: { opacity: 0.55 },
  skeletonCard: {
    borderRadius: radius.lg,
    backgroundColor: colors.panel,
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
