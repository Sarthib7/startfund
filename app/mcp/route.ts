import { NextResponse } from "next/server";

// The public MCP entrypoint. This route is a transparent gateway: the app domain
// carries the endpoint, and the container keeps the OAuth gate and the tools.
const upstreamUrl = () =>
  process.env.MCP_UPSTREAM_URL || "https://mcp-production-e2dfd411.up.railway.app/mcp";

// Exactly the MCP headers a client sets. Everything else, including cookies and
// the beta session, stays at the gateway.
const forwardedHeaders = [
  "authorization",
  "content-type",
  "accept",
  "origin",
  "mcp-protocol-version",
  "mcp-session-id",
];

// The upstream builds its RFC 9728 challenge URL and its origin-default audience
// from the request origin. Carry the trusted public origin, so a directly reachable
// upstream names this app domain. The deployed Railway edge overwrites
// x-forwarded-host with its own host, so the deployed challenge still names the
// Railway host; docs/mcp.md records that limit and the required audience setting.
const originHeaders = ["x-forwarded-host", "x-forwarded-proto"] as const;

// A proxied stream keeps its own framing. These describe the upstream transfer,
// not the body this response carries.
const hopByHop = ["connection", "keep-alive", "transfer-encoding", "content-length", "content-encoding"];

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// funding_report builds a full report from stored data and can run past 30 seconds. A
// shorter function limit would cut the streamed answer mid-response.
export const maxDuration = 60;

function unreachable() {
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      id: null,
      error: { code: -32000, message: "MCP gateway cannot reach the upstream server." },
    },
    {
      status: 503,
      headers: {
        "retry-after": "5",
        "cache-control": "no-store",
        "x-startfund-via": "gateway",
      },
    },
  );
}

async function gateway(request: Request) {
  const headers = new Headers();
  for (const name of forwardedHeaders) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  const gatewaySecret = process.env.MCP_GATEWAY_SECRET;
  if (gatewaySecret) headers.set("x-startfund-gateway", gatewaySecret);
  const publicUrl = new URL(request.url);
  const publicOrigin = {
    "x-forwarded-host": publicUrl.host,
    "x-forwarded-proto": publicUrl.protocol.replace(":", ""),
  };
  for (const name of originHeaders) headers.set(name, publicOrigin[name]);

  let upstream: Response;
  try {
    const init: RequestInit & { duplex: "half" } = {
      method: request.method,
      headers,
      body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
      duplex: "half",
      cache: "no-store",
      redirect: "manual",
    };
    upstream = await fetch(upstreamUrl(), init);
  } catch (error) {
    const { captureException } = await import("../../lib/monitoring");
    captureException(error, { tags: { area: "mcp_gateway" } });
    return unreachable();
  }

  const responseHeaders = new Headers(upstream.headers);
  for (const name of hopByHop) responseHeaders.delete(name);
  responseHeaders.set("x-startfund-via", "gateway");
  // Stream the body straight through. Auth challenges and JSON-RPC errors are
  // returned exactly as the upstream sent them.
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

export async function POST(request: Request) {
  return gateway(request);
}

export async function GET(request: Request) {
  return gateway(request);
}
