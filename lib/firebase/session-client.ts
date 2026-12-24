type SessionProfile = {
  name?: string;
  phone?: string;
};

type SessionResponse = {
  error?: string;
  ok?: boolean;
  uid?: string;
};

const SESSION_REQUEST_TIMEOUT_MS = 60_000;

const inFlightSessions = new Map<string, Promise<SessionResponse>>();

function getSessionKey(profile?: SessionProfile) {
  return profile ? JSON.stringify(profile) : "";
}

async function requestServerSession(
  idToken: string,
  profile?: SessionProfile
): Promise<SessionResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    SESSION_REQUEST_TIMEOUT_MS
  );

  try {
    const response = await fetch("/api/auth/session", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ idToken, profile }),
      signal: controller.signal,
    });

    const payload = (await response
      .json()
      .catch(() => ({}))) as SessionResponse;

    if (!response.ok || !payload.ok) {
      throw new Error(payload.error ?? "Unable to start your session.");
    }

    return payload;
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new Error(
        "Signing in is taking too long. Check your connection and try again."
      );
    }

    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

export async function createServerSession(
  idToken: string,
  profile?: SessionProfile
) {
  const key = getSessionKey(profile);
  const existing = inFlightSessions.get(key);

  if (existing) {
    return existing;
  }

  const request = requestServerSession(idToken, profile).finally(() => {
    inFlightSessions.delete(key);
  });

  inFlightSessions.set(key, request);

  return request;
}

export async function clearServerSession() {
  await fetch("/api/auth/sign-out", {
    method: "POST",
  });
}
