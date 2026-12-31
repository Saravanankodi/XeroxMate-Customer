"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { useNotifications } from "@/components/providers/NotificationsProvider";
import { useAuth } from "@/components/providers/AuthProvider";
import type { CustomerNotificationApi } from "@/server/notification/notification-types";

type NotificationListProps = {
  onNavigate?: () => void;
  emptyMessage?: string;
  showAllLink?: boolean;
  maxHeightClass?: string;
};

function formatTime(createdAt: string | null) {
  if (!createdAt) return "";
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function NotificationList({
  onNavigate,
  emptyMessage = "No notifications yet.",
  showAllLink = true,
  maxHeightClass = "max-h-80",
}: NotificationListProps) {
  const router = useRouter();
  const { user } = useAuth();
  const { notifications, loading, error, markRead, markAllRead, unreadCount } = useNotifications();

  async function openNotification(item: CustomerNotificationApi) {
    onNavigate?.();
    if (!item.read) {
      try {
        await markRead(item.id);
      } catch (err) {
        console.error("Failed to mark notification as read", err);
      }
    }
    if (item.deepLink) {
      router.push(item.deepLink);
    }
  }

  if (!user) {
    return (
      <div className="px-4 py-6 text-center text-sm text-slate-500">
        Sign in to see your notifications.
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2">
        <span className="text-xs font-semibold text-slate-500">
          {unreadCount > 0 ? `${unreadCount} unread` : "All caught up"}
        </span>
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={() => void markAllRead().catch((err) => console.error(err))}
            className="text-xs font-semibold text-blue-700 hover:underline"
          >
            Mark all read
          </button>
        )}
      </div>

      {error && (
        <div className="px-4 py-3 text-sm text-red-600">{error}</div>
      )}

      {loading && notifications.length === 0 ? (
        <div className="px-4 py-6 text-center text-sm text-slate-500">Loading...</div>
      ) : notifications.length === 0 ? (
        <div className="px-4 py-6 text-center text-sm text-slate-500">{emptyMessage}</div>
      ) : (
        <ul className={`${maxHeightClass} divide-y divide-slate-100 overflow-y-auto`}>
          {notifications.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => void openNotification(item)}
                className={`flex w-full flex-col gap-0.5 px-4 py-3 text-left transition hover:bg-slate-50 ${
                  item.read ? "bg-white" : "bg-sky-50/60"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900">{item.title}</span>
                  {!item.read && <span className="size-2 shrink-0 rounded-full bg-sky-500" />}
                </div>
                <span className="text-xs text-slate-600">{item.message}</span>
                {item.createdAt && (
                  <span className="text-[11px] text-slate-400">{formatTime(item.createdAt)}</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}

      {showAllLink && (
        <div className="border-t border-slate-100 px-4 py-2 text-center">
          <Link
            href="/notifications"
            onClick={onNavigate}
            className="text-xs font-semibold text-blue-700 hover:underline"
          >
            View all notifications
          </Link>
        </div>
      )}
    </div>
  );
}
