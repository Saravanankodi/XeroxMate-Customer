import { NextRequest, NextResponse } from "next/server";

import { processWebhookEvent } from "@/server/payment/payment-service";

export async function POST(request: NextRequest) {
  const signature = request.headers.get("x-razorpay-signature");
  const rawBody = await request.text();

  if (!signature) {
    console.warn("Webhook received without x-razorpay-signature header");
    return NextResponse.json({ error: "Missing signature" }, { status: 400 });
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const eventType = payload.event as string | undefined;
  const eventId = (payload as { id?: string })?.id;

  if (!eventType || !eventId) {
    return NextResponse.json({ error: "Missing event type or ID" }, { status: 400 });
  }

  const result = await processWebhookEvent({
    rawBody,
    signature,
    eventType,
    eventId,
    payload,
  });

  if (!result.success) {
    console.error(`Webhook processing failed for ${eventId}:`, result.message);
    return NextResponse.json({ error: result.message }, { status: 400 });
  }

  return NextResponse.json({ ok: true, message: result.message });
}