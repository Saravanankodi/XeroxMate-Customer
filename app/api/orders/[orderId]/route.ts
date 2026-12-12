import { NextResponse } from "next/server";

import { getSessionUser } from "@/server/auth/session";
import { OrderServiceError, getMyOrderDetail } from "@/server/order/order-service";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ orderId: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const { orderId } = await params;

  try {
    const result = await getMyOrderDetail({ uid: user.uid, orderId });
    if (!result) {
      return NextResponse.json({ error: "Order not found." }, { status: 404 });
    }

    return NextResponse.json({
      ok: true,
      order: result.order,
      documents: result.documents,
    });
  } catch (error) {
    if (error instanceof OrderServiceError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }

    console.error(`GET /api/orders/${orderId} failed`, error);
    return NextResponse.json({ error: "Unable to load order." }, { status: 500 });
  }
}
