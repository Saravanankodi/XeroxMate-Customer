import { NextResponse } from "next/server";

import { getSessionUser } from "@/server/auth/session";
import {
  PaymentServiceError,
  createRazorpayOrderForCheckout,
  createRazorpayOrderForCustomer,
} from "@/server/payment/payment-service";
import { createPaymentOrderRequestSchema } from "@/server/order/order-validation";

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

  const parsed = createPaymentOrderRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid payment order request." },
      { status: 400 }
    );
  }

  try {
    if (parsed.data.orderPayload) {
      const result = await createRazorpayOrderForCheckout({
        uid: user.uid,
        input: parsed.data.orderPayload,
        mode: parsed.data.mode,
      });
      return NextResponse.json({ ok: true, ...result });
    }

    const result = await createRazorpayOrderForCustomer({
      uid: user.uid,
      orderId: parsed.data.orderId!,
      mode: parsed.data.mode,
    });

    return NextResponse.json({
      ok: true,
      razorpayOrderId: result.razorpayOrderId,
      amount: result.amount,
      amountMinor: result.amountMinor,
      currency: result.currency,
      keyId: result.keyId,
      paymentId: result.paymentId,
    });
  } catch (error) {
    if (error instanceof PaymentServiceError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }

    console.error("POST /api/payments/create-order failed", error);
    return NextResponse.json({ error: "Unable to create payment order." }, { status: 500 });
  }
}
