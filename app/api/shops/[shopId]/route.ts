import { NextResponse } from "next/server";

import { getShopForCustomer } from "@/server/shop/shop-service";

type RouteContext = {
  params: Promise<{ shopId: string }>;
};

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { shopId } = await context.params;
    const shop = await getShopForCustomer(shopId);

    if (!shop) {
      return NextResponse.json({ error: "Shop not found." }, { status: 404 });
    }

    return NextResponse.json({ shop });
  } catch (error) {
    console.error("GET /api/shops/[shopId] failed", error);
    return NextResponse.json(
      { error: "Unable to load print shop." },
      { status: 500 }
    );
  }
}
