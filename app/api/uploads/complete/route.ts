import { NextResponse } from "next/server";

import { getSessionUser } from "@/server/auth/session";
import { uploadCompleteRequestSchema } from "@/server/order/order-validation";
import { verifyUploadedObject } from "@/server/storage/storage-service";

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

  const parsed = uploadCompleteRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid upload completion request.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const verified = await verifyUploadedObject({
      uid: user.uid,
      fileKey: parsed.data.fileKey,
      fileName: parsed.data.fileName,
      fileType: parsed.data.fileType,
      fileSize: parsed.data.fileSize,
    });

    return NextResponse.json({
      ok: true,
      document: {
        ...verified,
        pageCount: parsed.data.pageCount ?? null,
        verifiedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.error("Unable to verify uploaded object", error);
    const message =
      error instanceof Error && /does not belong|Invalid upload key|does not match|not found|NoSuchKey/i.test(error.message)
        ? error.message
        : "Unable to verify uploaded file. Please upload again.";
    const status =
      error instanceof Error && /does not belong|Invalid upload key/i.test(error.message)
        ? 403
        : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
