import { NextResponse } from "next/server";

import { getSessionUser } from "@/server/auth/session";
import { CheckoutServiceError, createCheckoutForCustomer } from "@/server/payment/checkout-service";
import { createCheckoutRequestSchema } from "@/server/order/order-validation";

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

  const parsed = createCheckoutRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid checkout request." },
      { status: 400 }
    );
  }

  try {
    const result = await createCheckoutForCustomer({
      uid: user.uid,
      userName: user.name,
      userPhone: user.phone,
      userEmail: user.email ?? undefined,
      input: parsed.data.order,
      mode: parsed.data.mode,
    });

    return NextResponse.json({
      ok: true,
      checkoutId: result.checkoutId,
      razorpayOrderId: result.razorpayOrderId,
      amount: result.amount,
      amountMinor: result.amountMinor,
      currency: result.currency,
      keyId: result.keyId,
      orderTotal: result.orderTotal,
    });
  } catch (error) {
    if (error instanceof CheckoutServiceError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }

    console.error("POST /api/payments/checkout failed", error);
    return NextResponse.json({ error: "Unable to start checkout." }, { status: 500 });
  }
}
