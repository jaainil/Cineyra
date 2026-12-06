import { LegalPage, LegalSection, LegalText } from '@/components/ui/legal-page';
import { LEGAL } from '@/constants/legal';

export default function PrivacyScreen() {
  return (
    <LegalPage
      title="Privacy Policy"
      updated={LEGAL.effectiveDate}
      intro={
        <LegalText>
          {LEGAL.product} is a film diary and community. This policy explains what we collect,
          why we collect it, and the controls you have. It applies to the {LEGAL.product} app and
          website at {LEGAL.appUrl}.
        </LegalText>
      }>
      <LegalSection title="Who we are">
        <LegalText>
          {LEGAL.product} is operated by {LEGAL.entity}. For privacy requests, contact{' '}
          {LEGAL.privacyEmail}. For general support, contact {LEGAL.supportEmail}.
        </LegalText>
      </LegalSection>

      <LegalSection title="What we collect">
        <LegalText>
          Account details: your email address, display name, and authentication credentials.
          Passwords are handled by our authentication provider and are never stored by {LEGAL.product}.
        </LegalText>
        <LegalText>
          Profile and activity: username, bio, avatar URL, library entries, watchlist, ratings,
          favourites, reviews, vibes, verdicts, tags, likes, notifications, and privacy settings.
        </LegalText>
        <LegalText>
          AI inputs: a short taste description you write, and ticket or film-list screenshots and
          recordings you choose to upload for transcription. Do not upload identity documents,
          payment cards, or other sensitive information.
        </LegalText>
        <LegalText>
          Region: your country, either chosen during onboarding or inferred from a one-time device
          location lookup when you allow location access. The location coordinates stay on your
          device; we store only the country.
        </LegalText>
        <LegalText>
          Diagnostics and security: crash and error reports, app version, device platform, and an
          approximate IP address used only for rate limiting and abuse prevention. We do not run
          advertising trackers.
        </LegalText>
      </LegalSection>

      <LegalSection title="Device permissions">
        <LegalText>
          Camera and photos: only when you choose to photograph a ticket or pick a screenshot or
          recording to import, on that device. We do not access your photo library in the
          background.
        </LegalText>
        <LegalText>
          Location: only when you tap “use my location” during onboarding. We request a rough,
          low-accuracy position to detect your country; the coordinates stay on your device and
          only the country is saved. You can always pick your country manually instead.
        </LegalText>
        <LegalText>
          Notifications: only when you set a release reminder, to schedule a local device alert
          for that title. In-app alerts do not need notification permission.
        </LegalText>
      </LegalSection>

      <LegalSection title="How we use it">
        <LegalText>
          To create and secure your account, save your library and reviews, show public profiles
          and the community feed, generate recommendations, show streaming availability and
          release dates for your country, process AI features you request, moderate content,
          prevent abuse, provide support, and meet legal obligations.
        </LegalText>
      </LegalSection>

      <LegalSection title="AI processing">
        <LegalText>
          AI features send only the content you submit (for example, a taste description or a
          ticket image) to our server and then to an AI model provider. We do not use your private
          content to train models. AI output can be wrong; always confirm ticket details and film
          matches before saving.
        </LegalText>
      </LegalSection>

      <LegalSection title="Who we share with">
        <LegalText>
          We share data only with the service providers needed to run {LEGAL.product}: Neon
          (database and authentication hosting), our web and API hosting provider, our email
          delivery provider (for verification, password-reset and account emails), and Bugsink
          (crash and error diagnostics — only error tracking is enabled, with no tracing, replay
          or advertising). When you use an AI feature, the content you submit goes to our AI
          provider (OpenRouter, or the configured model provider behind it) and nowhere else.
        </LegalText>
        <LegalText>
          Film metadata and poster/backdrop images come from TMDB, and images are loaded from
          TMDB directly, so TMDB may see your IP address when your device requests them. Public
          reviews, your public profile and other items you choose to make public are visible to
          other users. We do not sell personal data, and we do not share data for third-party
          advertising. Providers may process data in countries other than yours. We may disclose
          information if required by law or to protect users.
        </LegalText>
      </LegalSection>

      <LegalSection title="Cookies and local storage">
        <LegalText>
          We use authentication cookies and local storage to keep you signed in and to cache your
          staged recommendations. Clearing app data signs you out and removes that cache.
        </LegalText>
      </LegalSection>

      <LegalSection title="Retention">
        <LegalText>
          We keep account data until you delete your account. Deleted accounts are removed from
          the live service; limited backups, security logs and a minimal deletion audit record
          (your user id and the deletion date, with no content) may persist for a short period
          before they expire. If the sign-in identity cannot be removed immediately, the app
          retains the deletion record to block access until removal is completed. Rate-limit
          counters are short-lived.
        </LegalText>
      </LegalSection>

      <LegalSection title="Your rights">
        <LegalText>
          You can access, correct, export, or delete your data from Settings (Profile → Settings).
          Instructions for deleting your account with or without the app are on the “Delete your
          account” page linked from Settings and About. You can also object to processing,
          restrict certain features, or contact {LEGAL.privacyEmail}. If you are in
          India, you may contact our grievance officer through the same address. If you are in the
          EEA or UK, you may complain to your local data protection authority.
        </LegalText>
      </LegalSection>

      <LegalSection title="Children">
        <LegalText>
          {LEGAL.product} is not intended for children under {LEGAL.minimumAge}. If you are under
          18, use it only with the consent of a parent or guardian. Contact us if you believe a
          child has created an account.
        </LegalText>
      </LegalSection>

      <LegalSection title="Security">
        <LegalText>
          We use HTTPS in transit, restricted database credentials, and access controls. No system
          is perfectly secure; use a unique password and tell us promptly if you suspect misuse.
        </LegalText>
      </LegalSection>

      <LegalSection title="Changes">
        <LegalText>
          We may update this policy as the product changes. Material changes will be announced in
          the app or by email before they take effect.
        </LegalText>
      </LegalSection>

      <LegalSection title="Contact">
        <LegalText>
          {LEGAL.entity} · {LEGAL.privacyEmail} · {LEGAL.appUrl}
        </LegalText>
      </LegalSection>
    </LegalPage>
  );
}
