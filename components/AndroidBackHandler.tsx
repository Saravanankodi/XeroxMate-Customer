'use client';

import { useEffect } from 'react';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useRouter } from 'next/navigation';

/**
 * Android hardware/gesture back button handling for the Capacitor app.
 *
 * - Deep in the app  -> step back through the in-app history
 * - No history yet   -> go to the home page first
 * - Already on home  -> close the app (only when the user really means to)
 */
export default function AndroidBackHandler() {
  const router = useRouter();

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const subscription = App.addListener('backButton', ({ canGoBack }) => {
      const atHome = window.location.pathname === '/';

      if (atHome) {
        // Nothing left to navigate - the user wants to close the app.
        App.exitApp();
      } else if (canGoBack) {
        router.back();
      } else {
        // Opened directly on a deep link / fresh start: go home first.
        router.replace('/');
      }
    });

    return () => {
      subscription.then((handler) => handler.remove());
    };
  }, [router]);

  return null;
}
