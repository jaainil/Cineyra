import { Platform } from 'react-native';

import { authSessionVersion, getAuthToken, refreshAuthToken } from '@/lib/auth-client';

const API_ORIGIN = process.env.EXPO_PUBLIC_API_URL ?? '';
const REQUEST_TIMEOUT_MS = 15_000;

if (!API_ORIGIN && Platform.OS !== 'web' && !__DEV__) {
  console.warn(
    '[api] EXPO_PUBLIC_API_URL is missing. Native API calls will fail until it is set at build time.'
  );
}

export type ApiErrorBody = {
  error?: string;
  code?: string;
  needsVerification?: boolean;
  email?: string;
};

export class ApiError extends Error {
  status: number;
  data: ApiErrorBody | null;

  constructor(message: string, status: number, data: ApiErrorBody | null = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

type ApiOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  auth?: boolean;
  /** Per-request override (the recommendations build can legitimately take >15s). */
  timeoutMs?: number;
  signal?: AbortSignal;
  /** Force a freshly minted session JWT (required by step-up account routes). */
  freshAuth?: boolean;
};

type MutationListener = (path: string, result: unknown) => void;
const mutationListeners = new Set<MutationListener>();

export function subscribeToApiMutations(listener: MutationListener) {
  mutationListeners.add(listener);
  return () => { mutationListeners.delete(listener); };
}

async function fetchWithTimeout(
  path: string,
  method: string,
  headers: Record<string, string>,
  body: string | undefined,
  timeoutMs: number = REQUEST_TIMEOUT_MS,
  signal?: AbortSignal,
) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener('abort', cancel, { once: true });
  if (signal?.aborted) cancel();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${API_ORIGIN}${path}`, {
      method,
      headers,
      body,
      signal: controller.signal,
    });
    // fetch resolves at the headers; keep the deadline active for the body.
    const content = await response.text();
    return { status: response.status, ok: response.ok, content };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', cancel);
  }
}

export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const sessionVersion = authSessionVersion();
  const checkSession = () => {
    if (options.auth !== false && sessionVersion !== authSessionVersion()) {
      throw new ApiError('Your session changed. Please try again.', 401);
    }
  };
  const listeners = method === 'GET' ? [] : [...mutationListeners];
  const headers: Record<string, string> = { accept: 'application/json' };
  if (options.body !== undefined) headers['content-type'] = 'application/json';

  let response: Awaited<ReturnType<typeof fetchWithTimeout>>;
  const body = options.body === undefined ? undefined : JSON.stringify(options.body);
  // Separate retry budgets per failure class: a network failure followed by
  // a 401 (or vice versa) must still get its own retry instead of sharing
  // one counter and giving up.
  let authRetried = false;
  let transientRetried = false;
  let forceFresh = options.freshAuth === true;

  while (true) {
    if (options.auth !== false && !options.signal?.aborted) {
      checkSession();
      let token: string | null;
      if (forceFresh) {
        forceFresh = false;
        token = (await refreshAuthToken()) ?? (await getAuthToken());
      } else {
        token = await getAuthToken();
      }
      checkSession();
      if (token) headers.authorization = `Bearer ${token}`;
      else delete headers.authorization;
    }

    try {
      response = await fetchWithTimeout(
        path,
        method,
        headers,
        body,
        options.timeoutMs,
        options.signal,
      );
    } catch {
      if (options.signal?.aborted) throw new ApiError('The request was cancelled.', 0);
      if (method === 'GET' && !transientRetried) {
        transientRetried = true;
        continue;
      }
      throw new ApiError('You appear to be offline or the request timed out.', 0);
    }

    checkSession();
    if (response.status === 401 && headers.authorization && !authRetried && !options.signal?.aborted) {
      authRetried = true;
      const refreshed = await refreshAuthToken();
      if (refreshed) {
        continue;
      }
    }

    if (method === 'GET' && response.status >= 500 && !transientRetried) {
      transientRetried = true;
      continue;
    }

    break;
  }

  let payload: unknown;
  try {
    payload = JSON.parse(response.content);
  } catch {
    if (response.ok && response.status !== 204) {
      throw new ApiError('The server returned an unreadable response. Please try again.', response.status);
    }
  }
  // A relative /api request in development can hit the Expo dev server's
  // manifest endpoint instead of the API. Never treat that manifest as data.
  if (
    payload && typeof payload === 'object' &&
    'launchAsset' in payload && 'runtimeVersion' in payload
  ) {
    throw new ApiError(
      'The API server is not configured. Set EXPO_PUBLIC_API_URL to your Cineyra API origin.',
      0,
    );
  }
  if (!response.ok) {
    const error = payload && typeof payload === 'object' ? payload as ApiErrorBody : null;
    throw new ApiError(
      typeof error?.error === 'string' ? error.error : 'Something went wrong. Please try again.',
      response.status,
      error,
    );
  }

  const result = payload as T;
  for (const listener of listeners) {
    if (mutationListeners.has(listener)) listener(path, result);
  }
  return result;
}
