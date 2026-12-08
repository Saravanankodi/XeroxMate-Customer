import { NextResponse } from "next/server";

import { getSessionUser } from "@/server/auth/session";
import { OrderServiceError, listMyOrders } from "@/server/order/order-service";
import { orderListQuerySchema } from "@/server/order/order-validation";

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const url = new URL(request.url);
  const parsed = orderListQuerySchema.safeParse({
    limit: url.searchParams.get("limit") ?? undefined,
    cursor: url.searchParams.get("cursor") ?? undefined,
    status: url.searchParams.get("status") ?? undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid query." },
      { status: 400 }
    );
  }

  try {
    const result = await listMyOrders({ uid: user.uid, query: parsed.data });
    return NextResponse.json({
      orders: result.orders,
      nextCursor: result.nextCursor,
    });
  } catch (error) {
    if (error instanceof OrderServiceError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error("GET /api/orders/my-orders failed", error);
    return NextResponse.json({ error: "Unable to load orders." }, { status: 500 });
  }
}
