import { NextResponse } from "next/server";

import { getSessionUser } from "@/server/auth/session";
import { listCustomerNotifications } from "@/server/notification/notification-service";

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const url = new URL(request.url);
  const limitParam = Number(url.searchParams.get("limit") ?? "30");
  const limit = Number.isFinite(limitParam) ? limitParam : 30;

  try {
    const result = await listCustomerNotifications({ uid: user.uid, limit });
    return NextResponse.json(result);
  } catch (error) {
    console.error("GET /api/notifications failed", error);
    return NextResponse.json({ error: "Unable to load notifications." }, { status: 500 });
  }
}
