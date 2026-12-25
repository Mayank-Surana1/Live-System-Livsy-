import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, authFetch, logOut, signInWithGoogle } from '../lib/firebase';
import type { HostUser, UserRole } from '../types';

interface AuthContextValue {
  firebaseUser: User | null;
  hostProfile: HostUser | null;
  loading: boolean;
  authError: string | null;
  signIn: (role?: UserRole) => Promise<HostUser | null>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  updateProfile: (patch: { name?: string; role?: UserRole }) => Promise<HostUser>;
  updateHostName: (name: string) => Promise<HostUser>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [hostProfile, setHostProfile] = useState<HostUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const syncWithBackend = useCallback(
    async (user: User | null, role?: UserRole): Promise<HostUser | null> => {
      if (!user) {
        setHostProfile(null);
        return null;
      }
      try {
        const res = await authFetch('/api/host/sync', {
          method: 'POST',
          body: role ? JSON.stringify({ role }) : undefined,
        });
        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errData.error || 'Failed to sync account');
        }
        const data = (await res.json()) as { user: HostUser };
        setHostProfile(data.user);
        setAuthError(null);
        return data.user;
      } catch (err) {
        console.error('Backend sync failed:', err);
        setAuthError(err instanceof Error ? err.message : 'Authentication sync failed');
        return null;
      }
    },
    [],
  );

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!active) return;
      setFirebaseUser(user);
      if (user) {
        await syncWithBackend(user);
      } else {
        setHostProfile(null);
      }
      if (active) setLoading(false);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [syncWithBackend]);

  const signIn = useCallback(
    async (role?: UserRole) => {
      setAuthError(null);
      const cred = await signInWithGoogle();
      return syncWithBackend(cred.user, role);
    },
    [syncWithBackend],
  );

  const signOut = useCallback(async () => {
    await logOut();
    setHostProfile(null);
    setFirebaseUser(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    if (auth.currentUser) {
      await syncWithBackend(auth.currentUser);
    }
  }, [syncWithBackend]);

  const updateProfile = useCallback(
    async (patch: { name?: string; role?: UserRole }): Promise<HostUser> => {
      const res = await authFetch('/api/host/profile', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as { user?: HostUser; error?: string };
      if (!res.ok || !data.user) {
        throw new Error(data.error || 'Failed to update profile');
      }
      setHostProfile(data.user);
      return data.user;
    },
    [],
  );

  const updateHostName = useCallback(
    async (name: string): Promise<HostUser> => updateProfile({ name }),
    [updateProfile],
  );

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        hostProfile,
        loading,
        authError,
        signIn,
        signOut,
        refreshProfile,
        updateProfile,
        updateHostName,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
