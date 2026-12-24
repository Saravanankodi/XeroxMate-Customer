import { NextResponse } from "next/server";
import { z } from "zod";

import { getSessionUser } from "@/server/auth/session";
import { createPresignedDownloadUrl } from "@/server/storage/storage-service";

const schema = z.object({
  fileKey: z.string().trim().min(3).max(1024),
  fileName: z.string().trim().min(1).max(255).optional(),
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

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid download request.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    const result = await createPresignedDownloadUrl({
      uid: user.uid,
      fileKey: parsed.data.fileKey,
      fileName: parsed.data.fileName,
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error("Unable to create download URL", error);
    const forbidden =
      error instanceof Error && /does not belong|Invalid upload key/i.test(error.message);
    return NextResponse.json(
      { error: forbidden ? "Access denied." : "Unable to generate download link." },
      { status: forbidden ? 403 : 400 }
    );
  }
}
