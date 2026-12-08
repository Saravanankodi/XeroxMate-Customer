import { NextResponse } from "next/server";

import { getActiveShopsForCustomer } from "@/server/shop/shop-service";

export async function GET() {
  try {
    const shops = await getActiveShopsForCustomer();
    return NextResponse.json({ shops });
  } catch (error) {
    console.error("GET /api/shops failed", error);
    return NextResponse.json(
      { error: "Unable to load print shops." },
      { status: 500 }
    );
  }
}
