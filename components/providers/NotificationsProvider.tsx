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
  collection,
  limit,
  onSnapshot,
  orderBy,
  query,
  type FirestoreError,
} from "firebase/firestore";

import { getFirebaseFirestore } from "@/lib/firebase/client";
import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "@/lib/notifications-api";
import { useAuth } from "@/components/providers/AuthProvider";
import type { CustomerNotificationApi } from "@/server/notification/notification-types";

type NotificationsContextValue = {
  notifications: CustomerNotificationApi[];
  unreadCount: number;
  loading: boolean;
  error: string | null;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
  refresh: () => Promise<void>;
};

type SubscriptionState = {
  uid: string;
  items: CustomerNotificationApi[];
  error: string | null;
};

const NotificationsContext = createContext<NotificationsContextValue | null>(null);

function toApi(id: string, data: Record<string, unknown>): CustomerNotificationApi {
  const createdAt = data.createdAt;
  return {
    id,
    type: typeof data.type === "string" ? data.type : "general",
    title: typeof data.title === "string" ? data.title : "",
    message: typeof data.message === "string" ? data.message : "",
    orderId: typeof data.orderId === "string" ? data.orderId : null,
    orderCode: typeof data.orderCode === "string" ? data.orderCode : null,
    deepLink: typeof data.deepLink === "string" ? data.deepLink : null,
    read: data.read === true,
    createdAt:
      createdAt && typeof (createdAt as { toDate?: () => Date }).toDate === "function"
        ? (createdAt as { toDate: () => Date }).toDate().toISOString()
        : typeof createdAt === "string"
          ? createdAt
          : null,
  };
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [state, setState] = useState<SubscriptionState | null>(null);

  useEffect(() => {
    if (!user) return;

    let unsubscribe: (() => void) | undefined;
    try {
      const ref = collection(getFirebaseFirestore(), "customer", user.uid, "notification");
      const q = query(ref, orderBy("createdAt", "desc"), limit(30));
      unsubscribe = onSnapshot(
        q,
        (snapshot) => {
          setState({
            uid: user.uid,
            items: snapshot.docs.map((doc) =>
              toApi(doc.id, doc.data() as Record<string, unknown>)
            ),
            error: null,
          });
        },
        (err: FirestoreError) => {
          console.error("Notifications subscription failed", err);
          setState({ uid: user.uid, items: [], error: "Unable to load notifications." });
        }
      );
    } catch (err) {
      console.error("Notifications subscription failed", err);
      setState({ uid: user.uid, items: [], error: "Unable to load notifications." });
    }

    return () => {
      unsubscribe?.();
    };
  }, [user]);

  const active = state?.uid === user?.uid ? state : null;
  const notifications = useMemo(() => active?.items ?? [], [active]);
  const loading = Boolean(user) && !active;
  const error = active?.error ?? null;

  const refresh = useCallback(async () => {
    if (!user) return;
    try {
      const result = await fetchNotifications();
      setState({ uid: user.uid, items: result.notifications, error: null });
    } catch (err) {
      setState((current) => ({
        uid: user.uid,
        items: current?.uid === user.uid ? current.items : [],
        error: err instanceof Error ? err.message : "Unable to load notifications.",
      }));
    }
  }, [user]);

  const markRead = useCallback(async (id: string) => {
    await markNotificationRead(id);
    setState((current) =>
      current
        ? {
            ...current,
            items: current.items.map((item) =>
              item.id === id ? { ...item, read: true } : item
            ),
          }
        : current
    );
  }, []);

  const markAllRead = useCallback(async () => {
    await markAllNotificationsRead();
    setState((current) =>
      current
        ? {
            ...current,
            items: current.items.map((item) => ({ ...item, read: true })),
          }
        : current
    );
  }, []);

  const unreadCount = useMemo(
    () => notifications.filter((item) => !item.read).length,
    [notifications]
  );

  const value = useMemo(
    () => ({
      notifications,
      unreadCount,
      loading,
      error,
      markRead,
      markAllRead,
      refresh,
    }),
    [notifications, unreadCount, loading, error, markRead, markAllRead, refresh]
  );

  return <NotificationsContext value={value}>{children}</NotificationsContext>;
}

export function useNotifications() {
  const context = useContext(NotificationsContext);
  if (!context) {
    throw new Error("useNotifications must be used within a NotificationsProvider.");
  }
  return context;
}
