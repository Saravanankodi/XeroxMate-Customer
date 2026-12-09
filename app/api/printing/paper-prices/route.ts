import { NextResponse } from "next/server";

import { getSessionUser } from "@/server/auth/session";
import { isPrintingError } from "@/server/printing/errors";
import { listActivePaperPrices } from "@/server/printing/paper-pricing";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  try {
    const prices = await listActivePaperPrices();
    return NextResponse.json({ prices });
  } catch (error) {
    if (isPrintingError(error)) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error("Unable to load paper prices", error);
    return NextResponse.json(
      { error: "Unable to load paper prices. Please try again.", code: "PRICING_FAILED" },
      { status: 500 }
    );
  }
}
