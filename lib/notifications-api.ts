import type { CustomerNotificationApi } from "@/server/notification/notification-types";

export type NotificationListResponse = {
  notifications: CustomerNotificationApi[];
  unreadCount: number;
};

async function readJson(response: Response) {
  return (await response.json().catch(() => ({}))) as Record<string, unknown>;
}

export async function fetchNotifications(signal?: AbortSignal): Promise<NotificationListResponse> {
  const response = await fetch("/api/notifications?limit=30", {
    cache: "no-store",
    signal,
  });
  const data = await readJson(response);
  if (!response.ok) {
    throw new Error(typeof data.error === "string" ? data.error : "Unable to load notifications.");
  }
  return {
    notifications: (data.notifications ?? []) as CustomerNotificationApi[],
    unreadCount: typeof data.unreadCount === "number" ? data.unreadCount : 0,
  };
}

export async function markNotificationRead(id: string): Promise<void> {
  const response = await fetch(`/api/notifications/${encodeURIComponent(id)}/read`, {
    method: "POST",
  });
  if (!response.ok) {
    const data = await readJson(response);
    throw new Error(typeof data.error === "string" ? data.error : "Unable to mark notification as read.");
  }
}

export async function markAllNotificationsRead(): Promise<void> {
  const response = await fetch("/api/notifications/read-all", { method: "POST" });
  if (!response.ok) {
    const data = await readJson(response);
    throw new Error(typeof data.error === "string" ? data.error : "Unable to mark notifications as read.");
  }
}
