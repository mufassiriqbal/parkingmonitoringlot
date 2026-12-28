export type ParkingChatResult = {
  answer: string;
  tools_used: string[];
  model: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function chatUrl(): URL {
  const configuredUrl = process.env.NEXT_PUBLIC_API_URL;
  if (!configuredUrl) {
    throw new Error("NEXT_PUBLIC_API_URL is not configured.");
  }
  try {
    return new URL("/api/chat", configuredUrl);
  } catch {
    throw new Error("The configured parking API URL is invalid.");
  }
}

export async function askParking(question: string): Promise<ParkingChatResult> {
  let url: URL;
  try {
    url = chatUrl();
  } catch (error) {
    throw error instanceof Error
      ? error
      : new Error("The configured parking API URL is invalid.");
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question }),
    });
  } catch {
    throw new Error("Parking assistant is offline. Check that the backend is running.");
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error("The backend returned an invalid assistant response.");
  }

  if (!response.ok) {
    const detail = isRecord(payload) ? payload.detail : undefined;
    if (typeof detail === "string") {
      throw new Error(detail);
    }
    throw new Error(`The assistant request failed (${response.status}).`);
  }

  if (
    !isRecord(payload) ||
    typeof payload.answer !== "string" ||
    !Array.isArray(payload.tools_used) ||
    !payload.tools_used.every((tool): tool is string => typeof tool === "string") ||
    typeof payload.model !== "string"
  ) {
    throw new Error("The backend returned an invalid assistant response.");
  }

  return {
    answer: payload.answer,
    tools_used: payload.tools_used,
    model: payload.model,
  };
}