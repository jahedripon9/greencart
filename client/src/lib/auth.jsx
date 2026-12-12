import {
  ClerkProvider as RealClerkProvider,
  useAuth as useRealAuth,
  useSignIn as useRealSignIn,
  useSignUp as useRealSignUp,
  AuthenticateWithRedirectCallback as RealAuthenticateWithRedirectCallback,
} from '@clerk/clerk-react';

const PUBLISHABLE_KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

// Clerk is only enabled when a publishable key is actually configured.
// Without it (e.g. local dev with no Clerk instance), we fall back to a
// no-op implementation so email/password auth keeps working.
export const CLERK_ENABLED =
  typeof PUBLISHABLE_KEY === 'string' &&
  PUBLISHABLE_KEY.startsWith('pk_') &&
  import.meta.env.VITE_CLERK_ENABLED !== 'false';

export const CLERK_PUBLISHABLE_KEY = CLERK_ENABLED ? PUBLISHABLE_KEY : null;

const StubProvider = ({ children }) => children;

const noopAsync = async () => {};

export const useAuth = CLERK_ENABLED
  ? useRealAuth
  : () => ({
      isLoaded: true,
      isSignedIn: false,
      userId: null,
      getToken: async () => null,
      signOut: noopAsync,
    });

export const useSignIn = CLERK_ENABLED
  ? useRealSignIn
  : () => ({ isLoaded: true, signIn: null });

export const useSignUp = CLERK_ENABLED
  ? useRealSignUp
  : () => ({ isLoaded: true, signUp: null });

export const AuthenticateWithRedirectCallback = CLERK_ENABLED
  ? RealAuthenticateWithRedirectCallback
  : () => null;

export const ClerkProvider = CLERK_ENABLED ? RealClerkProvider : StubProvider;
