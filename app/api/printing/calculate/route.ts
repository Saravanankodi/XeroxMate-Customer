import { NextResponse } from "next/server";

import { getSessionUser } from "@/server/auth/session";
import { isPrintingError } from "@/server/printing/errors";
import { calculatePrint } from "@/server/printing/print-estimator";
import { calculatePrintRequestSchema } from "@/server/printing/validation";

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
    const estimate = await calculatePrint({ uid: user.uid, selection: parsed.data });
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
