import { NextResponse } from "next/server";

import {
  createSessionCookie,
  setSessionCookie,
} from "@/server/auth/session";
import { ensureCustomer } from "@/server/customer/customer-service";

type SessionRequest = {
  idToken?: unknown;
  profile?: {
    name?: unknown;
    phone?: unknown;
  };
};

function isSecureRequest(request: Request) {
  const forwardedProto = request.headers.get("x-forwarded-proto");
  const proto = forwardedProto?.split(",")[0]?.trim();

  if (proto) {
    return proto === "https";
  }

  return new URL(request.url).protocol === "https:";
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as SessionRequest;
    const idToken = typeof body.idToken === "string" ? body.idToken : "";

    if (!idToken) {
      return NextResponse.json(
        { error: "A valid ID token is required." },
        { status: 400 }
      );
    }

    const { decodedToken, sessionCookie } = await createSessionCookie(idToken);

    await ensureCustomer(decodedToken.uid, {
      name:
        typeof body.profile?.name === "string"
          ? body.profile.name
          : decodedToken.name,
      phone:
        typeof body.profile?.phone === "string"
          ? body.profile.phone
          : decodedToken.phone_number,
      email: decodedToken.email,
    });

    await setSessionCookie(sessionCookie, isSecureRequest(request));

    return NextResponse.json({
      ok: true,
      uid: decodedToken.uid,
    });
  } catch (error) {
    console.error("Unable to create Firebase session", error);

    return NextResponse.json(
      { error: "Unable to start your session. Please try again." },
      { status: 401 }
    );
  }
}
