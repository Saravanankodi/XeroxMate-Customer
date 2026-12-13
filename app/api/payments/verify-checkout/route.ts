import { NextResponse } from "next/server";

import { getSessionUser } from "@/server/auth/session";
import {
  CheckoutServiceError,
  verifyCheckoutAndCreateOrder,
} from "@/server/payment/checkout-service";
import { verifyCheckoutRequestSchema } from "@/server/order/order-validation";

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

  const parsed = verifyCheckoutRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid verify checkout request." },
      { status: 400 }
    );
  }

  try {
    const result = await verifyCheckoutAndCreateOrder({
      uid: user.uid,
      checkoutId: parsed.data.checkoutId,
      razorpayOrderId: parsed.data.razorpayOrderId,
      razorpayPaymentId: parsed.data.razorpayPaymentId,
      razorpaySignature: parsed.data.razorpaySignature,
    });

    return NextResponse.json({
      ok: true,
      order: result.order,
      payment: result.payment,
    });
  } catch (error) {
    if (error instanceof CheckoutServiceError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }

    console.error("POST /api/payments/verify-checkout failed", error);
    return NextResponse.json({ error: "Unable to verify payment." }, { status: 500 });
  }
}
