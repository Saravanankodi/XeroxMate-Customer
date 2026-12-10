import { NextResponse } from "next/server";

import { getSessionUser } from "@/server/auth/session";
import { isPrintingError } from "@/server/printing/errors";
import { calculatePrint } from "@/server/printing/print-estimator";
import { calculatePrintRequestSchema } from "@/server/printing/validation";
import { getShopForCustomer } from "@/server/shop/shop-service";

// May regenerate an expired document analysis (image rendering + PDF analysis).
export const maxDuration = 60;

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = calculatePrintRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid printing calculation request.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const shop = await getShopForCustomer(parsed.data.shopId);
    if (!shop) {
      return NextResponse.json(
        { error: "This print shop is not available for orders.", code: "SHOP_UNAVAILABLE" },
        { status: 409 }
      );
    }

    const estimate = await calculatePrint({ uid: user.uid, ...parsed.data });
    return NextResponse.json(estimate);
  } catch (error) {
    if (isPrintingError(error)) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error("Unable to calculate printing cost", error);
    return NextResponse.json(
      { error: "Unable to calculate printing cost. Please try again.", code: "CALCULATION_FAILED" },
      { status: 500 }
    );
  }
}
