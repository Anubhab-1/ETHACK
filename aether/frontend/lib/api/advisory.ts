import { apiFetch } from "./client";
import type { AdvisoryResponse } from "./types";

export const advisoryApi = {
  advisory: (
    question: string,
    language: string,
    lat?: number,
    lon?: number,
    sessionId?: string
  ) =>
    apiFetch<AdvisoryResponse>(
      "/api/advisory/ask",
      {
        method: "POST",
        body: JSON.stringify({ question, language, lat, lon, session_id: sessionId }),
      },
      15000
    ),

  askAdvisory: (question: string, language = "en", lat?: number, lon?: number) =>
    apiFetch<AdvisoryResponse>(
      "/api/advisory/ask",
      {
        method: "POST",
        body: JSON.stringify({ question, language, lat, lon }),
      },
      15000
    ),

  advisoryHistory: (sessionId: string) =>
    apiFetch<
      Array<{
        id: number;
        session_id: string;
        question: string;
        answer: string;
        language: string;
      }>
    >(`/api/advisory/history?session_id=${encodeURIComponent(sessionId)}`),

  briefing: (city = "Kolkata") =>
    apiFetch<{ city: string; briefing: string }>(
      `/api/advisory/briefing?city=${encodeURIComponent(city)}`
    ),
};
