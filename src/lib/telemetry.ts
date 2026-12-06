import { Platform } from 'react-native';

import { ERROR_DSN } from '@/constants/monitoring';

let started = false;

const SENSITIVE_KEY = /authorization|cookie|token|password|secret|otp|email/i;
const EMAIL_PATTERN = /[\w.+-]+@[\w-]+\.[\w.]+/g;
const BEARER_PATTERN = /Bearer\s+[\w._~-]+/g;

/**
 * Scrub credentials and addresses out of free-form event data (breadcrumbs,
 * extras, contexts). Error messages collected in the wild can embed request
 * URLs or header values; Bugsink only needs enough to debug the crash.
 */
function scrubValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return value;
  if (typeof value === 'string') {
    return value.replace(EMAIL_PATTERN, '[redacted-email]').replace(BEARER_PATTERN, 'Bearer [redacted]');
  }
  if (Array.isArray(value)) return value.map((item) => scrubValue(item, depth + 1));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
        key,
        SENSITIVE_KEY.test(key) ? '[redacted]' : scrubValue(entry, depth + 1),
      ])
    );
  }
  return value;
}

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
        // Drop request headers/data wholesale (they can carry Authorization
        // and Cookie values) and scrub anything sensitive from the remaining
        // free-form payload before it leaves the device.
        if (event.request) {
          delete event.request.headers;
          delete event.request.data;
          if (event.request.query_string) {
            event.request.query_string = scrubValue(event.request.query_string) as string;
          }
        }
        if (event.extra) event.extra = scrubValue(event.extra) as typeof event.extra;
        if (event.contexts) event.contexts = scrubValue(event.contexts) as typeof event.contexts;
        if (event.breadcrumbs) {
          event.breadcrumbs = event.breadcrumbs.map((crumb) => ({
            ...crumb,
            message: crumb.message ? (scrubValue(crumb.message) as string) : crumb.message,
            data: crumb.data ? (scrubValue(crumb.data) as typeof crumb.data) : crumb.data,
          }));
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
