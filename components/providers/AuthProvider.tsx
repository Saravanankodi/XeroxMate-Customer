"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  onIdTokenChanged,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth";

import { getFirebaseAuth } from "@/lib/firebase/client";
import {
  clearServerSession,
  createServerSession,
} from "@/lib/firebase/session-client";

type AuthContextValue = {
  user: User | null;
  loading: boolean;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;

    try {
      const unsubscribe = onIdTokenChanged(getFirebaseAuth(), (nextUser) => {
        if (!active) {
          return;
        }

        setUser(nextUser);
        setLoading(false);

        if (!nextUser) {
          return;
        }

        nextUser
          .getIdToken()
          .then((idToken) => createServerSession(idToken))
          .catch(() => undefined);
      });

      return () => {
        active = false;
        unsubscribe();
      };
    } catch {
      const timeout = window.setTimeout(() => {
        if (active) {
          setLoading(false);
        }
      }, 0);

      return () => {
        active = false;
        window.clearTimeout(timeout);
      };
    }
  }, []);

  const signOut = useCallback(async () => {
    try {
      await firebaseSignOut(getFirebaseAuth());
    } finally {
      await clearServerSession().catch(() => undefined);
      setUser(null);
    }
  }, []);

  const value = useMemo(
    () => ({ user, loading, signOut }),
    [user, loading, signOut]
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider.");
  }

  return context;
}
