import ExpoConstants from 'expo-constants';
import { router } from 'expo-router';
import { Linking } from 'react-native';

import { LegalLink, LegalPage, LegalSection, LegalText } from '@/components/ui/legal-page';
import { TmdbAttribution } from '@/components/ui/tmdb-attribution';
import { LEGAL } from '@/constants/legal';

export default function AboutScreen() {
  const version = ExpoConstants.expoConfig?.version ?? '1.0.0';
  return (
    <LegalPage
      title="About Cineyra"
      intro={
        <LegalText>
          A cinematic film diary for people who stay for the credits. Track what you watch, rate
          films out of 10, keep a private watchlist, and publish reviews to a community.
        </LegalText>
      }>
      <LegalSection title="The product">
        <LegalText>
          {LEGAL.product} is made by {LEGAL.entity}. Version {version}. Website: {LEGAL.appUrl}.
        </LegalText>
      </LegalSection>

      <LegalSection title="Film data">
        <TmdbAttribution />
        <LegalText>
          Poster and backdrop images are served from TMDB. Streaming availability is regional and
          may change.
        </LegalText>
      </LegalSection>

      <LegalSection title="AI suggestions">
        <LegalText>
          Taste suggestions and review prompts are processed by a third-party AI provider. Output
          can be wrong; review before saving. Do not include sensitive documents.
        </LegalText>
      </LegalSection>

      <LegalSection title="Support">
        <LegalText>
          Questions, account problems or reports about a review: email {LEGAL.supportEmail}.
          Privacy requests (access, correction, export or deletion): {LEGAL.privacyEmail}. To
          report a review or block someone, use the menu on the review itself. Signed out, you
          can still reset a forgotten password from the sign-in screen.
        </LegalText>
        <LegalLink
          label={LEGAL.supportEmail}
          onPress={() => void Linking.openURL(`mailto:${LEGAL.supportEmail}`).catch(() => undefined)}
        />
        <LegalLink
          label={LEGAL.privacyEmail}
          onPress={() => void Linking.openURL(`mailto:${LEGAL.privacyEmail}`).catch(() => undefined)}
        />
      </LegalSection>

      <LegalSection title="Policies & account access">
        <LegalLink label="Privacy Policy" onPress={() => router.push('/legal/privacy')} />
        <LegalLink label="Terms of Use" onPress={() => router.push('/legal/terms')} />
        <LegalLink label="Delete your account" onPress={() => router.push('/legal/delete-account')} />
      </LegalSection>
    </LegalPage>
  );
}

