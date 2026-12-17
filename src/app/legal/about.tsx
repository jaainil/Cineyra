import { Ionicons } from '@expo/vector-icons';
import ExpoConstants from 'expo-constants';
import { router } from 'expo-router';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { LegalPage, LegalSection, LegalText } from '@/components/ui/legal-page';
import { PressScale } from '@/components/ui/press-scale';
import { TmdbAttribution } from '@/components/ui/tmdb-attribution';
import { LEGAL } from '@/constants/legal';
import { colors, fonts, radius } from '@/constants/tokens';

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

      <LegalSection title="AI">
        <LegalText>
          Ticket transcription, reel/screenshot import, taste suggestions and review prompts are
          processed by a third-party AI provider. Output can be wrong; confirm before saving. Do
          not upload sensitive documents.
        </LegalText>
      </LegalSection>

      <LegalSection title="Support">
        <LegalText>
          Questions, account problems or reports about a review: email {LEGAL.supportEmail}.
          Privacy requests (access, correction, export or deletion): {LEGAL.privacyEmail}. To
          report a review or block someone, use the menu on the review itself. Signed out, you
          can still reset a forgotten password from the sign-in screen.
        </LegalText>
      </LegalSection>

      <View style={styles.links}>
        <Link label="Privacy Policy" onPress={() => router.push('/legal/privacy')} />
        <Link label="Terms of Use" onPress={() => router.push('/legal/terms')} />
        <Link label="Delete your account" onPress={() => router.push('/legal/delete-account')} />
        <Link
          label={LEGAL.supportEmail}
          onPress={() => void Linking.openURL(`mailto:${LEGAL.supportEmail}`).catch(() => undefined)}
        />
        <Link
          label={LEGAL.privacyEmail}
          onPress={() => void Linking.openURL(`mailto:${LEGAL.privacyEmail}`).catch(() => undefined)}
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
