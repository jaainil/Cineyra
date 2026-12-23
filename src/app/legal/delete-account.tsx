import { router, useLocalSearchParams } from 'expo-router';
import { Linking } from 'react-native';

import { LegalLink, LegalPage, LegalSection, LegalText } from '@/components/ui/legal-page';
import { LEGAL } from '@/constants/legal';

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
          “Delete account”. Both ask for your password.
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

      <LegalSection title="Privacy & support">
        <LegalLink label="Privacy Policy" onPress={() => router.push('/legal/privacy')} />
        <LegalLink
          label={`Email ${LEGAL.privacyEmail}`}
          onPress={() => void Linking.openURL(`mailto:${LEGAL.privacyEmail}`).catch(() => undefined)}
        />
        <LegalLink
          label={`Email ${LEGAL.supportEmail}`}
          onPress={() => void Linking.openURL(`mailto:${LEGAL.supportEmail}`).catch(() => undefined)}
        />
      </LegalSection>
    </LegalPage>
  );
}

