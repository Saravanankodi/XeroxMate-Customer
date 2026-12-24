import { NextResponse } from "next/server";

import { getSessionUser } from "@/server/auth/session";
import { uploadPresignRequestSchema } from "@/server/order/order-validation";
import { createPresignedUploadUrl } from "@/server/storage/storage-service";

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

  const parsed = uploadPresignRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid upload request.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const result = await createPresignedUploadUrl({
      uid: user.uid,
      fileName: parsed.data.fileName,
      fileType: parsed.data.fileType,
      fileSize: parsed.data.fileSize,
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error("Unable to create presigned upload URL", error);
    return NextResponse.json(
      { error: "Unable to prepare file upload. Please try again." },
      { status: 500 }
    );
  }
}
