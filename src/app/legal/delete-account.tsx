import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { LegalPage, LegalSection, LegalText } from '@/components/ui/legal-page';
import { PressScale } from '@/components/ui/press-scale';
import { LEGAL } from '@/constants/legal';
import { colors, fonts, radius } from '@/constants/tokens';

/**
 * Public account-deletion instructions. This page is reachable signed out
 * (it is the web URL declared in the Play Console listing) and mirrors the
 * in-app flow in Settings, so it stays correct without an account.
 */
export default function DeleteAccountScreen() {
  const { result } = useLocalSearchParams<{ result?: string }>();
  return (
    <LegalPage
      title="Delete your account"
      updated={LEGAL.effectiveDate}
      intro={
        <LegalText>
          {result === 'complete'
            ? 'Your account and app data were deleted. You have been signed out.'
            : result === 'pending'
              ? `Your app data was deleted and this account can no longer access Cineyra. Email ${LEGAL.privacyEmail} to finish removing the sign-in identity.`
              : `You can permanently delete your ${LEGAL.product} account in the app. If you cannot sign in or no longer have the app, use the email route below.`}
        </LegalText>
      }>
      <LegalSection title="In the app">
        <LegalText>1. Sign in to {LEGAL.product}.</LegalText>
        <LegalText>2. Open Profile → Settings.</LegalText>
        <LegalText>
          3. Under “Your data”, tap “Download my data” first if you want a copy (JSON), then tap
          “Delete account” and confirm.
        </LegalText>
        <LegalText>
          Deletion is permanent and cannot be undone. You will be signed out on this device.
        </LegalText>
      </LegalSection>

      <LegalSection title="By email (no app needed)">
        <LegalText>
          Email {LEGAL.privacyEmail} from the address on your account with the subject “Delete my{' '}
          {LEGAL.product} account”, and include your account email address or username so we can
          verify ownership. We confirm identity before deleting and will reply once it is done.
        </LegalText>
        <LegalText>
          Uninstalling the app alone does not delete your account or its data.
        </LegalText>
      </LegalSection>

      <LegalSection title="What gets deleted">
        <LegalText>
          Your sign-in identity, profile, library entries, watchlist, ratings, reviews, likes,
          tags, notifications, release reminders, preferences and privacy settings are removed,
          including your public reviews. Limited backups, security logs and a minimal deletion
          audit record may persist briefly before they expire, as described in our Privacy Policy.
        </LegalText>
      </LegalSection>

      <View style={styles.links}>
        <Link label="Privacy Policy" onPress={() => router.push('/legal/privacy')} />
        <Link
          label={`Email ${LEGAL.privacyEmail}`}
          onPress={() => void Linking.openURL(`mailto:${LEGAL.privacyEmail}`).catch(() => undefined)}
        />
        <Link
          label={`Email ${LEGAL.supportEmail}`}
          onPress={() => void Linking.openURL(`mailto:${LEGAL.supportEmail}`).catch(() => undefined)}
        />
      </View>
    </LegalPage>
  );
}

function Link({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <PressScale
      accessibilityRole="link"
      accessibilityLabel={label}
      haptic="selection"
      onPress={onPress}
      style={styles.link}>
      <Text style={styles.linkText}>{label}</Text>
      <Ionicons name="chevron-forward" size={14} color={colors.textFaint} />
    </PressScale>
  );
}

const styles = StyleSheet.create({
  links: { gap: 8 },
  link: {
    minHeight: 44,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: colors.panel,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
  },
  linkText: {
    flex: 1,
    color: colors.text,
    fontFamily: fonts.medium,
    fontSize: 12.5,
  },
});
