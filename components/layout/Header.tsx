"use client";

import Image from "next/image";
import Link from "next/link";
import { Bell, LogOut } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { useAuth } from "@/components/providers/AuthProvider";
import { useNotifications } from "@/components/providers/NotificationsProvider";
import { NotificationList } from "@/components/notifications/NotificationList";

const navItems = [
  { label: "Home", href: "/" },
  { label: "New Order", href: "/order" },
  { label: "My Orders", href: "/my-orders" },
  { label: "Support", href: "/support" },
  { label: "Profile", href: "/profile" },
];

export function Header() {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, signOut } = useAuth();
  const { unreadCount } = useNotifications();
  const [signingOut, setSigningOut] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const notificationsRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!notificationsOpen) return;
    function handleOutsideClick(event: MouseEvent) {
      if (!notificationsRef.current?.contains(event.target as Node)) {
        setNotificationsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [notificationsOpen]);

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  async function handleSignOut() {
    setSigningOut(true);

    try {
      await signOut();
      router.push("/");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <header className="relative z-10 mx-auto flex w-full max-w-screen items-center justify-between gap-4 px-4 py-1 sm:py-3 lg:px-8 bg-white">
      <Link
        href="/"
        className="shrink-0"
        aria-label="XeroxMate home"
      >
        <Image
          src="/images/xeroxmate-logo.png"
          alt="XeroxMate"
          width={155}
          height={52}
          priority
          className="h-auto w-34 object-contain max-w-40 sm:w-40"
        />
      </Link>

      <nav className="hidden items-center gap-1 md:flex">
        {navItems.map((item) => {
          const active = isActive(item.href);

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={[
                "rounded-full px-3 py-2 text-base font-medium",
                "transition-colors",
                  active
                    ? "bg-slate-700 text-white!"
                    : "text-slate-700 hover:bg-slate-200/70",
              ].join(" ")}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>

      <div className="flex shrink-0 items-center gap-3">
        <div className="relative" ref={notificationsRef}>
          <button
            type="button"
            aria-label="Notifications"
            aria-expanded={notificationsOpen}
            onClick={() => setNotificationsOpen((open) => !open)}
            className="relative rounded-lg p-2 text-slate-700 hover:bg-slate-200/70"
          >
            <Bell className="w-5 h-5 sm:w-4 sm:h-4" />
            {unreadCount > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-sky-500 px-1 text-[10px] font-bold text-white">
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </button>

          {notificationsOpen && (
            <div className="absolute right-0 top-full z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-lg">
              <NotificationList onNavigate={() => setNotificationsOpen(false)} />
            </div>
          )}
        </div>

        {loading ? (
          <span
            aria-hidden="true"
            className="h-9 w-24 animate-pulse rounded-lg bg-slate-100"
          />
        ) : user ? (
          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-slate-900 disabled:opacity-60"
          >
            <LogOut className="h-4 w-4" />
            <span className="hidden sm:block">
              {signingOut ? "Signing out..." : "Sign out"}
            </span>
          </button>
        ) : (
          <div className="flex items-center gap-2">
            <Link
              href="/sign-in"
              className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-200 px-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
            >
              Log in
            </Link>
            <Link
              href="/sign-up"
              className="inline-flex h-9 items-center justify-center rounded-lg bg-primary px-3 text-sm font-semibold text-white shadow-sm transition hover:brightness-110"
            >
              Sign up
            </Link>
          </div>
        )}
      </div>
    </header>
  );
}
