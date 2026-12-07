import type { HTTPMethod } from "../../types/api_checks";

export type AuthType = "none" | "basic" | "bearer" | "apikey";
export type FormTab = "auth" | "headers" | "body" | "contract";

export interface KeyValuePair {
  key: string;
  value: string;
  masked?: boolean;
}

export const HTTP_METHODS: HTTPMethod[] = [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
];

export const ALERT_FAILURE_OPTIONS = [1, 2, 3, 5] as const;
export const REDACTED_MARKER = "••••••••";

export const RAW_BODY_PLACEHOLDER = `{
  "event": "healthcheck",
  "active": true
}`;

export function humanizeHttpFailure(statusCode: number | null): string {
  if (statusCode === 401) return "credencial rechazada";
  if (statusCode === 403) return "acceso denegado";
  if (statusCode === 404) return "ruta no encontrada";
  if (statusCode === 405) return "método no permitido";
  if (statusCode === 429) return "límite de velocidad";
  if (statusCode !== null && statusCode >= 500) return "error del servidor";
  return "";
}

export function parseInitialHeaders(headers?: Record<string, string>) {
  let authType: AuthType = "none";
  let authUser = "";
  let authPass = "";
  let authToken = "";
  let apiKeyHeader = "X-API-Key";
  let apiKeyValue = "";
  let hasStoredBearer = false;
  let hasStoredBasic = false;
  let hasStoredApiKey = false;
  const customHeaders: KeyValuePair[] = [];

  if (headers && typeof headers === "object") {
    for (const [rawKey, rawVal] of Object.entries(headers)) {
      const lower = rawKey.toLowerCase();
      const val = String(rawVal ?? "");
      if (lower === "authorization") {
        if (val.toLowerCase().startsWith("bearer ")) {
          authType = "bearer";
          const token = val.slice(7).trim();
          if (token.includes(REDACTED_MARKER)) {
            hasStoredBearer = true;
            authToken = "";
          } else {
            authToken = token;
          }
          continue;
        }
        if (val.toLowerCase().startsWith("basic ")) {
          authType = "basic";
          const b64 = val.slice(6).trim();
          if (b64.includes(REDACTED_MARKER)) {
            hasStoredBasic = true;
          } else {
            try {
              const decoded = atob(b64);
              const colonIdx = decoded.indexOf(":");
              if (colonIdx >= 0) {
                authUser = decoded.slice(0, colonIdx);
                authPass = decoded.slice(colonIdx + 1);
              }
            } catch {
              hasStoredBasic = true;
            }
          }
          continue;
        }
      }
      if (
        authType === "none" &&
        /^(x-api-key|api-key|x-auth-token)$/i.test(rawKey)
      ) {
        authType = "apikey";
        apiKeyHeader = rawKey;
        if (val.includes(REDACTED_MARKER)) {
          hasStoredApiKey = true;
          apiKeyValue = "";
        } else {
          apiKeyValue = val;
        }
        continue;
      }
      customHeaders.push({
        key: rawKey,
        value: val,
        masked: val.includes(REDACTED_MARKER),
      });
    }
  }

  return {
    authType,
    authUser,
    authPass,
    authToken,
    apiKeyHeader,
    apiKeyValue,
    hasStoredBearer,
    hasStoredBasic,
    hasStoredApiKey,
    customHeaders,
  };
}
