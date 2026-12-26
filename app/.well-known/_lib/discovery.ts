// Published discovery constants. Tests import these instead of touching the
// network, so a value change shows up as a failing assertion, not a green run.
export const origin = "https://startfund.ironvale.llc";

// The public agent-facing entrypoint: the MCP subdomain, gateway-served by this
// app (path routing is host-agnostic). The OAuth audience stays the canonical
// app URL until MCP_RESOURCE_URL/OAUTH_AUDIENCE are retargeted together; proxy.ts rewrites /v1 to the gateway on that host.
export const mcpEndpoint = "https://mcp.startfund.ironvale.llc/v1";
export const mcpCanonicalResource = "https://startfund.ironvale.llc/mcp";

// Health stays on the internal server. The gateway only proxies /mcp.
export const mcpHealthUrl = "https://mcp-production-e2dfd411.up.railway.app/health";

// /SKILL.md is the canonical skill document. /SKILLS.md serves the same bytes
// for hosts that expect the plural name. docs/mcp.md is the long-form guide.
export const guideUrl = "https://startfund.ironvale.llc/SKILL.md";

export const serverCardPath = "/.well-known/mcp/server-card.json";
export const apiCatalogPath = "/.well-known/api-catalog";
export const skillsIndexPath = "/.well-known/agent-skills/index.json";
export const aiCatalogPath = "/.well-known/ai-catalog.json";
export const serverCardUrl = `${origin}${serverCardPath}`;
export const skillsIndexUrl = `${origin}${skillsIndexPath}`;
export const aiCatalogUrl = `${origin}${aiCatalogPath}`;

export const skillName = "startfund-funding-report";
export const skillPath = `/.well-known/agent-skills/${skillName}/SKILL.md`;
export const skillUrl = `${origin}${skillPath}`;

export const cacheControl = "public, max-age=300";

// Server Card identity. The schema requires a reverse-DNS name with exactly one
// forward slash, so it is not the bare runtime serverInfo.name.
export const serverCardName = "llc.ironvale/startfund";
export const serverCardVersion = "0.1.0";

// Protocol versions the remote endpoint negotiates. scripts/mcp-protocol.mjs
// echoes a requested version only when it is in its supported set.
export const protocolVersions = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

// The Server Card schema has no field for primitives. The tool names live under
// this publisher-namespaced _meta key, which is how the schema's MetaObject
// carries extra metadata without inventing a top-level field.
export const serverCardToolsKey = "llc.ironvale.startfund/tools";
