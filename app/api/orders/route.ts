import { NextResponse } from "next/server";

import { getSessionUser } from "@/server/auth/session";
import { OrderServiceError, createOrderForCustomer } from "@/server/order/order-service";
import { createOrderRequestSchema } from "@/server/order/order-validation";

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

  const parsed = createOrderRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid order request." },
      { status: 400 }
    );
  }

  try {
    const result = await createOrderForCustomer({
      uid: user.uid,
      userName: user.name,
      userPhone: user.phone,
      userEmail: user.email ?? undefined,
      input: parsed.data,
    });

    return NextResponse.json(
      { ok: true, order: result.order, reused: result.reused },
      { status: result.reused ? 200 : 201 }
    );
  } catch (error) {
    if (error instanceof OrderServiceError) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }

    console.error("POST /api/orders failed", error);
    return NextResponse.json({ error: "Unable to create order." }, { status: 500 });
  }
}
