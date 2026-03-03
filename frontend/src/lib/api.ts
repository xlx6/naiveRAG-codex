import axios, { AxiosError } from "axios";

import { tokenStorage } from "./storage";
import type { QaDebugTrace } from "../types";

const baseURL = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000/api/v1";

export const api = axios.create({
  baseURL,
  timeout: 45000,
});

api.interceptors.request.use((config) => {
  const token = tokenStorage.getAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

let refreshing = false;
let pending: Array<(token: string | null) => void> = [];

const flushQueue = (token: string | null) => {
  pending.forEach((cb) => cb(token));
  pending = [];
};

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config;
    if (
      error.response?.status !== 401 ||
      !originalRequest ||
      originalRequest.url?.includes("/auth/login") ||
      originalRequest.url?.includes("/auth/refresh")
    ) {
      throw error;
    }

    const refreshToken = tokenStorage.getRefreshToken();
    if (!refreshToken) {
      tokenStorage.clear();
      throw error;
    }

    if (!refreshing) {
      refreshing = true;
      try {
        const resp = await axios.post(`${baseURL}/auth/refresh`, { refresh_token: refreshToken });
        const accessToken = resp.data.access_token as string;
        tokenStorage.setTokens(accessToken, resp.data.refresh_token as string);
        flushQueue(accessToken);
      } catch (refreshError) {
        flushQueue(null);
        tokenStorage.clear();
        throw refreshError;
      } finally {
        refreshing = false;
      }
    }

    return new Promise((resolve, reject) => {
      pending.push((token) => {
        if (!token) {
          reject(error);
          return;
        }
        originalRequest.headers.Authorization = `Bearer ${token}`;
        resolve(api(originalRequest));
      });
    });
  },
);

export const streamQa = async (
  kbId: string,
  body: { question: string; conversation_id?: string; top_k?: number; stream?: boolean; debug?: boolean },
  onDelta: (delta: string) => void,
  onTrace: (trace: QaDebugTrace) => void,
  onDone: (payload: {
    conversation_id: string;
    trace_id: string;
    citations: Array<Record<string, unknown>>;
    debug_trace?: QaDebugTrace | null;
  }) => void,
) => {
  const token = tokenStorage.getAccessToken();
  const response = await fetch(`${baseURL}/kbs/${kbId}/qa`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ ...body, stream: true }),
  });
  if (!response.ok || !response.body) {
    throw new Error(`stream request failed: ${response.status}`);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() ?? "";
    for (const rawChunk of chunks) {
      if (!rawChunk.startsWith("data: ")) continue;
      const raw = rawChunk.slice(6);
      const payload = JSON.parse(raw) as Record<string, unknown>;
      if (payload.type === "delta") {
        onDelta(String(payload.delta ?? ""));
      } else if (payload.type === "trace") {
        if (payload.trace) {
          onTrace(payload.trace as QaDebugTrace);
        }
      } else if (payload.type === "done") {
        onDone({
          conversation_id: String(payload.conversation_id),
          trace_id: String(payload.trace_id),
          citations: (payload.citations as Array<Record<string, unknown>>) ?? [],
          debug_trace: (payload.debug_trace as QaDebugTrace) ?? null,
        });
      }
    }
  }
};
