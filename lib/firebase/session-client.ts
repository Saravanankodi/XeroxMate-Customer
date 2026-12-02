type SessionProfile = {
  name?: string;
  phone?: string;
};

type SessionResponse = {
  error?: string;
  ok?: boolean;
  uid?: string;
};

export async function createServerSession(
  idToken: string,
  profile?: SessionProfile
) {
  const response = await fetch("/api/auth/session", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ idToken, profile }),
  });

  const payload = (await response.json().catch(() => ({}))) as SessionResponse;

  if (!response.ok || !payload.ok) {
    throw new Error(payload.error ?? "Unable to start your session.");
  }

  return payload;
}

export async function clearServerSession() {
  await fetch("/api/auth/sign-out", {
    method: "POST",
  });
}
