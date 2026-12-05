import { Platform } from 'react-native';

import { getAuthToken, refreshAuthToken } from '@/lib/auth-client';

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
  body: string | undefined
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(`${API_ORIGIN}${path}`, {
      method,
      headers,
      body,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const listeners = method === 'GET' ? [] : [...mutationListeners];
  const headers: Record<string, string> = { accept: 'application/json' };
  if (options.body !== undefined) headers['content-type'] = 'application/json';

  let response: Response;
  let attempt = 0;

  while (true) {
    if (options.auth !== false) {
      const token = await getAuthToken();
      if (token) headers.authorization = `Bearer ${token}`;
      else delete headers.authorization;
    }

    try {
      response = await fetchWithTimeout(
        path,
        method,
        headers,
        options.body !== undefined ? JSON.stringify(options.body) : undefined
      );
    } catch {
      if (method === 'GET' && attempt === 0) {
        attempt += 1;
        continue;
      }
      throw new ApiError('You appear to be offline or the request timed out.', 0);
    }

    if (response.status === 401 && options.auth !== false && attempt === 0) {
      const refreshed = await refreshAuthToken();
      if (refreshed) {
        attempt += 1;
        continue;
      }
    }

    if (method === 'GET' && response.status >= 500 && attempt === 0) {
      attempt += 1;
      continue;
    }

    break;
  }

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as ApiErrorBody | null;
    throw new ApiError(
      payload?.error ?? 'Something went wrong. Please try again.',
      response.status,
      payload
    );
  }

  const result = (await response.json()) as T;
  for (const listener of listeners) {
    if (mutationListeners.has(listener)) listener(path, result);
  }
  return result;
}
