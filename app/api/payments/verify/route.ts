import { NextResponse } from "next/server";

import { getSessionUser } from "@/server/auth/session";
import {
  PaymentServiceError,
  verifyPaymentAndCreateOrder,
  verifyPaymentAndUpdateOrder,
} from "@/server/payment/payment-service";
import { verifyPaymentRequestSchema } from "@/server/order/order-validation";

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = verifyPaymentRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid verify payment request." },
      { status: 400 }
    );
  }

  try {
    const result = parsed.data.orderPayload
      ? await verifyPaymentAndCreateOrder({
          uid: user.uid,
          userName: user.name,
          userPhone: user.phone,
          userEmail: user.email ?? undefined,
          input: parsed.data.orderPayload,
          razorpayOrderId: parsed.data.razorpayOrderId,
          razorpayPaymentId: parsed.data.razorpayPaymentId,
          razorpaySignature: parsed.data.razorpaySignature,
        })
      : await verifyPaymentAndUpdateOrder({
          uid: user.uid,
          orderId: parsed.data.orderId!,
          razorpayOrderId: parsed.data.razorpayOrderId,
          razorpayPaymentId: parsed.data.razorpayPaymentId,
          razorpaySignature: parsed.data.razorpaySignature,
        });

    return NextResponse.json({
      ok: true,
      payment: result.payment,
      order: result.order,
    });
  } catch (error) {
    if (error instanceof PaymentServiceError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }

    console.error("POST /api/payments/verify failed", error);
    return NextResponse.json({ error: "Unable to verify payment." }, { status: 500 });
  }
}
