import { LegalPage, LegalSection, LegalText } from '@/components/ui/legal-page';
import { LEGAL } from '@/constants/legal';

export default function TermsScreen() {
  return (
    <LegalPage
      title="Terms of Use"
      updated={LEGAL.effectiveDate}
      intro={
        <LegalText>
          These terms govern your use of {LEGAL.product}, operated by {LEGAL.entity}. By creating
          an account or using the app, you agree to them. If you do not agree, do not use the
          service.
        </LegalText>
      }>
      <LegalSection title="Eligibility and accounts">
        <LegalText>
          You must be at least {LEGAL.minimumAge} years old. If you are under 18, you need a parent
          or guardian’s consent. Keep your credentials secure and tell us if your account is
          compromised. You are responsible for activity under your account.
        </LegalText>
      </LegalSection>

      <LegalSection title="Your content">
        <LegalText>
          You keep ownership of the reviews, ratings, profile text, and images you post. You grant{' '}
          {LEGAL.product} a worldwide, non-exclusive, royalty-free licence to host, display,
          reproduce, and moderate that content to operate and promote the service. You confirm you
          have the rights to post it.
        </LegalText>
      </LegalSection>

      <LegalSection title="Acceptable use">
        <LegalText>
          Do not post harassment, hate speech, sexual content involving minors, non-consensual
          intimate content, threats, or illegal material. Do not spam, impersonate others, scrape
          the service, probe security, reverse engineer the app, or use it to distribute malware.
          Do not upload content you do not have permission to share.
        </LegalText>
      </LegalSection>

      <LegalSection title="Moderation">
        <LegalText>
          We may hide or remove content, limit features, or suspend accounts that break these
          terms or harm the community. You can report reviews and block people from the review
          menu. Repeatedly reported content may be hidden automatically while it is reviewed.
        </LegalText>
      </LegalSection>

      <LegalSection title="Film data and attribution">
        <LegalText>
          Film and series metadata, images, and availability come from TMDB. This product uses the
          TMDB API but is not endorsed or certified by TMDB. Streaming availability can change and
          is provided for convenience, not as a guarantee.
        </LegalText>
      </LegalSection>

      <LegalSection title="AI features">
        <LegalText>
          AI transcription, taste suggestions, and review prompts are assistive. They can be
          incomplete or wrong. You are responsible for confirming details before saving them and
          for the content you submit for processing.
        </LegalText>
      </LegalSection>

      <LegalSection title="Payments">
        <LegalText>
          {LEGAL.product} is currently free. We do not sell subscriptions or in-app purchases, and
          there is nothing to refund. If paid features are ever introduced, their price, billing
          and refund terms will be shown before you pay and governed by the store you bought them
          from where applicable.
        </LegalText>
      </LegalSection>

      <LegalSection title="Intellectual property and takedowns">
        <LegalText>
          The {LEGAL.product} name, branding and app design belong to {LEGAL.entity} or its
          licensors; film artwork and metadata belong to their respective owners, principally
          TMDB and rights holders. If you believe content in {LEGAL.product} infringes your
          rights, contact {LEGAL.supportEmail} with the title or page, the content concerned and
          evidence of your rights, and we will review and remove unlawful content where
          appropriate.
        </LegalText>
      </LegalSection>

      <LegalSection title="Availability and disclaimers">
        <LegalText>
          The service is provided “as is” and “as available”. We do not guarantee uninterrupted
          access, accuracy, or fitness for a particular purpose. To the extent permitted by law, we
          are not liable for indirect or consequential loss arising from your use of the service.
        </LegalText>
      </LegalSection>

      <LegalSection title="Termination">
        <LegalText>
          You can delete your account at any time from Settings. We may suspend or terminate access
          for serious or repeated breaches. On termination, your licence to use the app ends, and
          we may remove your content in line with our retention policy.
        </LegalText>
      </LegalSection>

      <LegalSection title="Governing law">
        <LegalText>
          These terms are governed by the laws of {LEGAL.governingLaw}. Disputes are subject to the
          courts of {LEGAL.governingLaw}, unless local consumer law requires otherwise.
        </LegalText>
      </LegalSection>

      <LegalSection title="Changes and contact">
        <LegalText>
          We may update these terms; material changes will be announced in the app. Questions: {' '}
          {LEGAL.supportEmail}. Privacy requests: {LEGAL.privacyEmail}.
        </LegalText>
      </LegalSection>
    </LegalPage>
  );
}
