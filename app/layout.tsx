import type { Metadata } from "next";

import { AuthProvider } from "@/components/providers/AuthProvider";
import { NotificationsProvider } from "@/components/providers/NotificationsProvider";
import AndroidBackHandler from "@/components/AndroidBackHandler";

import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "XeroxMate | Smart Campus Printing",
    template: "%s | XeroxMate",
  },
  description:
    "Upload documents, compare nearby print shops and collect your prints without the queue.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <AuthProvider>
          <NotificationsProvider>{children}</NotificationsProvider>
        </AuthProvider>
        <AndroidBackHandler />
      </body>
    </html>
  );
}