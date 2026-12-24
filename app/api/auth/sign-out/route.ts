import { NextResponse } from "next/server";

import {
  clearSessionCookie,
  getSessionUser,
} from "@/server/auth/session";
import { getAdminAuth } from "@/server/firebase/admin";

export async function POST() {
  const user = await getSessionUser();

  if (user) {
    await getAdminAuth()
      .revokeRefreshTokens(user.uid)
      .catch(() => undefined);
  }

  await clearSessionCookie();

  return NextResponse.json({ ok: true });
}
