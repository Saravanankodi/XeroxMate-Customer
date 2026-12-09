import { NextResponse } from "next/server";

import { getSessionUser } from "@/server/auth/session";
import { uploadCompleteRequestSchema } from "@/server/order/order-validation";
import { detectPageCount } from "@/server/storage/page-count";
import {
  getUploadedObjectBytes,
  verifyUploadedObject,
} from "@/server/storage/storage-service";

const MAX_PAGE_COUNT_PARSE_BYTES = 60 * 1024 * 1024;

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

    let pageCount = parsed.data.pageCount ?? null;
    if (!pageCount) {
      if (verified.fileSize <= MAX_PAGE_COUNT_PARSE_BYTES) {
        try {
          const bytes = await getUploadedObjectBytes({
            uid: user.uid,
            fileKey: verified.fileKey,
          });
          pageCount = await detectPageCount(verified.fileType, bytes);
        } catch (error) {
          console.error("Unable to detect uploaded page count", error);
        }
      }
      pageCount = pageCount ?? 1;
    }

    return NextResponse.json({
      ok: true,
      document: {
        ...verified,
        pageCount,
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
