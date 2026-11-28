import type { HTTPMethod } from "../../types/api_checks";

export interface ParsedCurlRequest {
  method: HTTPMethod;
  url: string;
  headers: Record<string, string>;
  body: string | null;
  basicUser?: string;
  basicPass?: string;
}

const VALID_METHODS = new Set<HTTPMethod>([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
]);

export function looksLikeCurl(text: string): boolean {
  return /^\s*curl(\s|$)/i.test(text);
}

function tokenizeShell(input: string): string[] {
  const normalized = input.replace(/\\\r?\n/g, " ").trim();
  const tokens: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  let escape = false;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (escape) {
      current += ch;
      escape = false;
      continue;
    }
    if (ch === "\\" && quote !== "'") {
      escape = true;
      continue;
    }
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    current += ch;
  }
  if (current) tokens.push(current);
  return tokens;
}

export function parseCurlCommand(input: string): ParsedCurlRequest | null {
  if (!looksLikeCurl(input)) return null;
  const tokens = tokenizeShell(input);
  if (tokens.length < 2) return null;

  let explicitMethod: HTTPMethod | null = null;
  let url = "";
  const headers: Record<string, string> = {};
  const dataParts: string[] = [];
  let basicUser: string | undefined;
  let basicPass: string | undefined;

  for (let i = 1; i < tokens.length; i++) {
    const tok = tokens[i];
    const next = tokens[i + 1];

    if ((tok === "-X" || tok === "--request") && next) {
      const m = next.toUpperCase() as HTTPMethod;
      if (VALID_METHODS.has(m)) explicitMethod = m;
      i++;
      continue;
    }
    if (tok === "-I" || tok === "--head") {
      explicitMethod = "HEAD";
      continue;
    }
    if (tok === "--url" && next) {
      url = next;
      i++;
      continue;
    }
    if ((tok === "-H" || tok === "--header") && next) {
      const idx = next.indexOf(":");
      if (idx > 0) {
        const k = next.slice(0, idx).trim();
        const v = next.slice(idx + 1).trim();
        if (k) headers[k] = v;
      }
      i++;
      continue;
    }
    if ((tok === "-u" || tok === "--user") && next) {
      const idx = next.indexOf(":");
      if (idx >= 0) {
        basicUser = next.slice(0, idx);
        basicPass = next.slice(idx + 1);
      } else {
        basicUser = next;
        basicPass = "";
      }
      i++;
      continue;
    }
    if (
      (tok === "-d" ||
        tok === "--data" ||
        tok === "--data-raw" ||
        tok === "--data-binary" ||
        tok === "--data-urlencode" ||
        tok === "--json") &&
      next !== undefined
    ) {
      if (tok === "--json" && !Object.keys(headers).some((h) => h.toLowerCase() === "content-type")) {
        headers["Content-Type"] = "application/json";
      }
      dataParts.push(next);
      i++;
      continue;
    }
    if (!tok.startsWith("-") && /^https?:\/\//i.test(tok) && !url) {
      url = tok;
    }
  }

  if (!url) return null;

  const body = dataParts.length > 0 ? dataParts.join("&") : null;
  const method: HTTPMethod = explicitMethod ?? (body ? "POST" : "GET");

  return {
    method,
    url,
    headers,
    body,
    basicUser,
    basicPass,
  };
}

export function suggestEndpointNameFromUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";
  try {
    const normalized = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const parsed = new URL(normalized);
    const host = parsed.host;
    const path = parsed.pathname && parsed.pathname !== "/" ? parsed.pathname : "";
    if (!host) return "";
    return path ? `${host} · ${path}` : host;
  } catch {
    return "";
  }
}

export function isPrivateOrLocalUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  try {
    const normalized = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const { hostname } = new URL(normalized);
    const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (
      host === "localhost" ||
      host === "0.0.0.0" ||
      host === "::1" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host.endsWith(".localhost")
    ) {
      return true;
    }
    // IPv4 private / loopback / link-local / cloud metadata (169.254.169.254)
    const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4) {
      const a = Number(ipv4[1]);
      const b = Number(ipv4[2]);
      if (a === 10 || a === 127 || a === 0) return true;
      if (a === 192 && b === 168) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 169 && b === 254) return true;
      if (a === 100 && b >= 64 && b <= 127) return true;
    }
    // IPv6 ULA / link-local
    if (/^(fc|fd|fe8|fe9|fea|feb)/i.test(host)) return true;
    return false;
  } catch {
    return false;
  }
}

export function defaultExpectedStatusForMethod(method: HTTPMethod): number {
  if (method === "POST") return 201;
  if (method === "DELETE") return 204;
  return 200;
}
