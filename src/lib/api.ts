import { requireIdentity, type VerifiedIdentity } from "../../cursor/identity";

const JSON_HEADERS = {
  "content-type": "application/json",
  "cache-control": "private, no-store",
} as const;

export function json(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { ...JSON_HEADERS } });
}

export function corsHeaders(request: Request): HeadersInit {
  const origin = request.headers.get("origin") ?? "";
  const allow =
    origin.startsWith("chrome-extension://") ||
    origin.startsWith("http://localhost:") ||
    origin.startsWith("http://127.0.0.1:")
      ? origin
      : "";
  return {
    ...(allow
      ? {
          "access-control-allow-origin": allow,
          vary: "Origin",
        }
      : {}),
    "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
    "access-control-allow-headers": "Authorization, Content-Type, x-cursor-identity, x-cursor-identity-v2",
    "access-control-max-age": "86400",
  };
}

export function withCors(request: Request, response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(corsHeaders(request))) {
    headers.set(k, v);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function requireViewer(
  request: Request,
): Promise<VerifiedIdentity | Response> {
  return requireIdentity(request);
}

export function optionsResponse(request: Request): Response {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}
