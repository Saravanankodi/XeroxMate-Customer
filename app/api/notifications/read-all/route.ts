import { NextResponse } from "next/server";

import { getSessionUser } from "@/server/auth/session";
import { markAllCustomerNotificationsRead } from "@/server/notification/notification-service";

export async function POST() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const updatedCount = await markAllCustomerNotificationsRead(user.uid);
    return NextResponse.json({ ok: true, updatedCount });
  } catch (error) {
    console.error("POST /api/notifications/read-all failed", error);
    return NextResponse.json({ error: "Unable to update notifications." }, { status: 500 });
  }
}
