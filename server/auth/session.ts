import "server-only";

import { cache } from "react";
import { io } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
} from "@/lib/auth/constants";
import { getAdminAuth } from "@/server/firebase/admin";

export { SESSION_COOKIE_NAME, SESSION_MAX_AGE_SECONDS };

export async function createSessionCookie(idToken: string) {
  const auth = getAdminAuth();
  const [decodedToken, sessionCookie] = await Promise.all([
    auth.verifyIdToken(idToken, true),
    auth.createSessionCookie(idToken, {
      expiresIn: SESSION_MAX_AGE_SECONDS * 1000,
    }),
  ]);

  return { decodedToken, sessionCookie };
}

export async function setSessionCookie(
  sessionCookie: string,
  secure = process.env.NODE_ENV === "production"
) {
  const cookieStore = await cookies();

  cookieStore.set({
    name: SESSION_COOKIE_NAME,
    value: sessionCookie,
    httpOnly: true,
    secure,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

export const getSessionUser = cache(async () => {
  const sessionCookie = (await cookies()).get(SESSION_COOKIE_NAME)?.value;

  if (!sessionCookie) {
    return null;
  }

  await io();

  try {
    return await getAdminAuth().verifySessionCookie(sessionCookie, true);
  } catch {
    return null;
  }
});

export async function requireUser(nextPath = "/profile") {
  const user = await getSessionUser();

  if (!user) {
    redirect(`/sign-in?next=${encodeURIComponent(nextPath)}`);
  }

  return user;
}
