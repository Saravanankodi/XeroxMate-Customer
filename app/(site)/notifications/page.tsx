import { NotificationList } from "@/components/notifications/NotificationList";

export default function NotificationsPage() {
  return (
    <div className="flex flex-1 flex-col bg-[#FAF8FF]">
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-6 sm:px-6">
        <h1 className="font-heading text-xl font-bold text-[#00236F] sm:text-2xl">
          Notifications
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Updates on your orders, payments, and pickups.
        </p>
        <div className="mt-5 overflow-hidden rounded-2xl bg-white shadow-sm">
          <NotificationList
            emptyMessage="You have no notifications yet."
            showAllLink={false}
            maxHeightClass="max-h-[70vh]"
          />
        </div>
      </main>
    </div>
  );
}
