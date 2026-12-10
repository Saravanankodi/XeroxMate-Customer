import { NextResponse } from "next/server";

import { getSessionUser } from "@/server/auth/session";
import { verifiedUploadSchema } from "@/server/order/order-validation";
import { isPrintingError } from "@/server/printing/errors";
import { analyzeUpload } from "@/server/printing/print-estimator";

// Office conversion + PDF analysis can take a while; allow the full serverless budget.
export const maxDuration = 60;

const analyzeRequestSchema = verifiedUploadSchema.pick({
  fileKey: true,
  fileName: true,
  fileType: true,
  fileSize: true,
});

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

  const parsed = analyzeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid analysis request.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const analysis = await analyzeUpload({ uid: user.uid, ...parsed.data });
    return NextResponse.json({ analysis });
  } catch (error) {
    if (isPrintingError(error)) {
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error("Unable to analyze uploaded document", error);
    return NextResponse.json(
      { error: "Unable to analyze this document. Please try again.", code: "ANALYSIS_FAILED" },
      { status: 500 }
    );
  }
}
