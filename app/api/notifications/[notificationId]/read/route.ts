import { NextResponse } from "next/server";

import { getSessionUser } from "@/server/auth/session";
import { markCustomerNotificationRead } from "@/server/notification/notification-service";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ notificationId: string }> },
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { notificationId } = await params;
  if (!notificationId) {
    return NextResponse.json({ error: "Notification id is required." }, { status: 400 });
  }

  try {
    const updated = await markCustomerNotificationRead(user.uid, notificationId);
    if (!updated) {
      return NextResponse.json({ error: "Notification not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error(`POST /api/notifications/${notificationId}/read failed`, error);
    return NextResponse.json({ error: "Unable to update notification." }, { status: 500 });
  }
}
