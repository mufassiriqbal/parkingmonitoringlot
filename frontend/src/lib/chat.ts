import { apiBase } from "./api";

export type ParkingChatResult = {
  answer: string;
  tools_used: string[];
  model: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function askParking(question: string): Promise<ParkingChatResult> {
  let response: Response;
  try {
    response = await fetch(`${apiBase()}/api/chat`, {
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