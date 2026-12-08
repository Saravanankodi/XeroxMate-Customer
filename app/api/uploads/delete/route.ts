import { NextResponse } from "next/server";
import { z } from "zod";

import { getSessionUser } from "@/server/auth/session";
import { deleteUploadedObject } from "@/server/storage/storage-service";

const schema = z.object({
  fileKey: z.string().trim().min(3).max(1024),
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
      { error: "Invalid delete request.", issues: parsed.error.flatten() },
      { status: 400 }
    );
  }

  try {
    await deleteUploadedObject({ uid: user.uid, fileKey: parsed.data.fileKey });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Unable to delete uploaded object", error);
    const forbidden =
      error instanceof Error && /does not belong|Invalid upload key/i.test(error.message);
    return NextResponse.json(
      { error: forbidden ? "Access denied." : "Unable to delete file." },
      { status: forbidden ? 403 : 400 }
    );
  }
}
