import { NextResponse } from "next/server";

import { getSessionUser } from "@/server/auth/session";
import { OrderServiceError, cancelMyOrder } from "@/server/order/order-service";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ orderId: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { orderId } = await params;

  try {
    const order = await cancelMyOrder({ uid: user.uid, orderId });
    return NextResponse.json({ ok: true, order });
  } catch (error) {
    if (error instanceof OrderServiceError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }

    console.error(`POST /api/orders/${orderId}/cancel failed`, error);
    return NextResponse.json({ error: "Unable to cancel order." }, { status: 500 });
  }
}
