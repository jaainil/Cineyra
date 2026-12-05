import { Platform } from 'react-native';

import { ERROR_DSN } from '@/constants/monitoring';

let started = false;

/** Error tracking only: no tracing, replay, profiling or session traffic. */
export async function startErrorTracking() {
  if (started || !ERROR_DSN) return;
  // Expo web renders the root layout on the server; never load the RN SDK there.
  if (Platform.OS === 'web' && typeof window === 'undefined') return;
  try {
    const Sentry = await import('@sentry/react-native');
    Sentry.init({
      dsn: ERROR_DSN,
      environment: __DEV__ ? 'development' : 'production',
      tracesSampleRate: 0,
      enableAutoSessionTracking: false,
      enableNativeNagger: false,
      sendDefaultPii: false,
      enableLogs: false,
      beforeSend(event) {
        // Never attach the signed-in email; IDs are enough to debug an issue.
        if (event.user) {
          event.user = { id: event.user.id };
        }
        return event;
      },
    });
    // Only mark started after init succeeds; a transient import failure
    // previously disabled tracking for the whole process lifetime.
    started = true;
  } catch {
    // Monitoring must never block the app from starting.
  }
}

/** Report a caught render error (e.g. from the root ErrorBoundary). */
export async function captureError(error: unknown) {
  if (!started || !ERROR_DSN) return;
  try {
    const Sentry = await import('@sentry/react-native');
    Sentry.captureException(error);
  } catch {
    // Reporting must never crash the fallback UI.
  }
}
