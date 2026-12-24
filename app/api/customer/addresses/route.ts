import { NextResponse } from "next/server";

import { getSessionUser } from "@/server/auth/session";
import { getAddresses } from "@/server/customer/customer-service";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const addresses = await getAddresses(user.uid);
    return NextResponse.json({ addresses });
  } catch (error) {
    console.error("GET /api/customer/addresses failed", error);
    return NextResponse.json(
      { error: "Unable to load saved addresses." },
      { status: 500 }
    );
  }
}
