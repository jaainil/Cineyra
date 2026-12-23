import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PropsWithChildren,
} from 'react';
import { Platform } from 'react-native';

import {
  adoptAuthSession,
  authClient,
  AUTH_ORIGIN,
  endAuthSession,
  finishPendingSignOut,
  friendlyAuthError,
  hydrateAuthStorage,
  isSignOutPending,
  requestPasswordResetCode,
  resetPasswordWithEmailCode,
  sendEmailVerificationCode,
  verifyEmailVerificationCode,
  type AuthUser,
} from '@/lib/auth-client';
import { api, ApiError } from '@/lib/api';

export type AuthResult =
  | { ok: true }
  | { ok: false; error: string; needsVerification?: boolean; email?: string };

type AuthContextValue = {
  user: AuthUser | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  signUp: (input: { name: string; email: string; password: string }) => Promise<AuthResult>;
  signIn: (input: { identifier: string; password: string }) => Promise<AuthResult>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  resendVerification: (email: string) => Promise<AuthResult>;
  verifyEmailCode: (input: { email: string; code: string }) => Promise<AuthResult & { signedIn?: boolean }>;
  requestPasswordReset: (email: string) => Promise<AuthResult>;
  resetPasswordWithCode: (input: { email: string; code: string; password: string }) => Promise<AuthResult>;
  resetPassword: (input: { token: string; password: string }) => Promise<AuthResult>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: PropsWithChildren) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  // Bumped by sign-out: a session lookup that started before sign-out must
  // not resurrect the signed-in UI when it resolves afterwards.
  const authGeneration = useRef(0);

  const refresh = useCallback(async () => {
    const generation = authGeneration.current;
    if (isSignOutPending()) {
      // The last sign-out never reached the server. Stay signed out and retry.
      setUser(null);
      setIsLoading(false);
      await finishPendingSignOut();
      return;
    }
    try {
      await hydrateAuthStorage();
      const { data, error } = await authClient.getSession();
      if (generation !== authGeneration.current) return;
      if (!error) setUser((data?.user as AuthUser | undefined) ?? null);
    } catch {
      // A transient error should not sign out an already displayed account.
    } finally {
      if (generation === authGeneration.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    // Restore the persisted Neon session once on mount. `refresh` is async,
    // so no state is set synchronously inside this effect.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  const signUp = useCallback<AuthContextValue['signUp']>(async ({ name, email, password }) => {
    const normalizedEmail = email.trim().toLowerCase();
    await finishPendingSignOut();
    const result = await authClient.signUp.email({
      name: name.trim(),
      email: normalizedEmail,
      password,
      callbackURL: `${AUTH_ORIGIN}/verify-email`,
    });

    if (result.error) {
      return { ok: false, error: friendlyAuthError(result.error) };
    }

    // Managed Auth can require email verification. In that mode sign-up returns
    // a user but no session token, so the app must not pretend to be signed in.
    if (!result.data?.token) {
      setUser(null);
      return {
        ok: false,
        needsVerification: true,
        email: normalizedEmail,
        error: 'Check your email to verify your account, then sign in.',
      };
    }

    if (result.data.user) {
      setUser(result.data.user as AuthUser);
    }
    void refresh();
    return { ok: true };
  }, [refresh]);

  const signIn = useCallback<AuthContextValue['signIn']>(async ({ identifier, password }) => {
    const trimmed = identifier.trim().replace(/^@/, '');
    const normalized = trimmed.toLowerCase();
    await finishPendingSignOut();

    // Email sign-in stays on the Better Auth client. Usernames need a server
    // lookup, so those go through our own route (the email stays server-side).
    if (!trimmed.includes('@')) {
      type RouteResult = {
        token?: string;
        jwt?: string | null;
        user?: AuthUser | null;
        email?: string;
      };
      let result: RouteResult;
      try {
        result = await api<RouteResult>('/api/auth/sign-in', {
          method: 'POST',
          body: { identifier: trimmed, password },
          auth: false,
        });
      } catch (error) {
        if (error instanceof ApiError) {
          if (error.status === 403 && error.data?.needsVerification) {
            return {
              ok: false,
              needsVerification: true,
              email: error.data.email ?? '',
              error: error.message,
            };
          }
          return { ok: false, error: error.message };
        }
        return { ok: false, error: 'Could not sign in. Check your connection and try again.' };
      }

      if (!result.token) {
        return { ok: false, error: 'Could not start a session. Try again.' };
      }

      // On web the browser must receive the auth cookie itself. The route has
      // already checked the password, so sign in through the client with the
      // resolved email. Native has no cookie jar for this and adopts the token.
      if (Platform.OS === 'web' && result.email) {
        const webResult = await authClient.signIn.email({
          email: result.email,
          password,
        });
        if (webResult.error) {
          return { ok: false, error: friendlyAuthError(webResult.error) };
        }
        if (webResult.data?.user) setUser(webResult.data.user as AuthUser);
        void refresh();
        return { ok: true };
      }

      await adoptAuthSession(result.token, result.jwt ?? null);
      if (result.user) setUser(result.user);
      void refresh();
      return { ok: true };
    }

    const result = await authClient.signIn.email({
      email: normalized,
      password,
    });

    if (result.error) {
      const code = (result.error.code ?? '').toUpperCase();
      if (code.includes('EMAIL_NOT_VERIFIED') || /not verified/i.test(result.error.message ?? '')) {
        return {
          ok: false,
          needsVerification: true,
          email: normalized,
          error: 'Verify your email before signing in.',
        };
      }
      return { ok: false, error: friendlyAuthError(result.error) };
    }

    if (!result.data?.token) {
      return {
        ok: false,
        needsVerification: true,
        email: normalized,
        error: 'Verify your email before signing in.',
      };
    }

    if (result.data.user) {
      setUser(result.data.user as AuthUser);
    }
    void refresh();
    return { ok: true };
  }, [refresh]);

  const resendVerification = useCallback<AuthContextValue['resendVerification']>(async (email) => {
    const normalizedEmail = email.trim().toLowerCase();
    // The branch may use email codes or links. Try a fresh code first; if the
    // OTP plugin is off, fall back to the link endpoint.
    const otp = await sendEmailVerificationCode(normalizedEmail);
    if (otp.ok) return { ok: true };
    if (!otp.disabled) {
      return { ok: false, error: otp.error ?? 'Could not send a verification email right now.' };
    }
    try {
      const result = await authClient.sendVerificationEmail({
        email: normalizedEmail,
        callbackURL: `${AUTH_ORIGIN}/verify-email`,
      });
      if (result.error) {
        return {
          ok: false,
          error:
            'We could not send the verification email right now. Check your connection or contact support.',
        };
      }
      return { ok: true };
    } catch {
      return {
        ok: false,
        error:
          'We could not send the verification email right now. Check your connection or contact support.',
      };
    }
  }, []);

  const verifyEmailCode =
    useCallback<AuthContextValue['verifyEmailCode']>(async ({ email, code }) => {
      await finishPendingSignOut();
      const result = await verifyEmailVerificationCode(
        email.trim().toLowerCase(),
        code.replace(/\s/g, '')
      );
      if (!result.ok) {
        return { ok: false, error: result.error ?? 'That code is invalid or has expired.' };
      }
      // autoSignInAfterVerification gives us a session; otherwise the user
      // still signs in with their password.
      if (result.signedIn) {
        if (result.user) setUser(result.user);
        void refresh();
      }
      return { ok: true, signedIn: !!result.signedIn };
    }, [refresh]);

  const requestPasswordReset = useCallback<AuthContextValue['requestPasswordReset']>(async (email) => {
    const result = await requestPasswordResetCode(email.trim().toLowerCase());
    if (!result.ok) {
      return { ok: false, error: result.error ?? 'Could not send a reset code.' };
    }
    return { ok: true };
  }, []);

  const resetPasswordWithCode = useCallback<AuthContextValue['resetPasswordWithCode']>(
    async ({ email, code, password }) => {
      const result = await resetPasswordWithEmailCode({
        email: email.trim().toLowerCase(),
        code: code.replace(/\s/g, ''),
        password,
      });
      if (!result.ok) {
        return { ok: false, error: result.error ?? 'Could not reset the password.' };
      }
      return { ok: true };
    },
    []
  );

  const resetPassword = useCallback<AuthContextValue['resetPassword']>(
    async ({ token, password }) => {
      try {
        const result = await authClient.resetPassword({ newPassword: password, token });
        if (result.error) {
          return { ok: false, error: friendlyAuthError(result.error) };
        }
        return { ok: true };
      } catch {
        return { ok: false, error: 'This reset link is invalid or has expired.' };
      }
    },
    []
  );

  const signOut = useCallback(async () => {
    authGeneration.current += 1;
    try {
      await endAuthSession();
    } finally {
      setUser(null);
      setIsLoading(false);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      isAuthenticated: !!user,
      signUp,
      signIn,
      signOut,
      refresh,
      resendVerification,
      verifyEmailCode,
      requestPasswordReset,
      resetPasswordWithCode,
      resetPassword,
    }),
    [
      user,
      isLoading,
      signUp,
      signIn,
      signOut,
      refresh,
      resendVerification,
      verifyEmailCode,
      requestPasswordReset,
      resetPasswordWithCode,
      resetPassword,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) {
    throw new Error('useAuth must be used inside <AuthProvider>');
  }
  return value;
}
