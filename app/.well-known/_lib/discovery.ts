// Published discovery constants. Tests import these instead of touching the
// network, so a value change shows up as a failing assertion, not a green run.
export const origin = "https://startfund.app";

// The public REST API lives on its own host; /v1 is the base path for every
// published endpoint.
export const apiOrigin = "https://api.startfund.app";
export const apiBaseUrl = `${apiOrigin}/v1`;

// The public agent-facing entrypoint, served by the gateway in app/mcp/route.ts.
// It is also the OAuth audience. proxy.ts also serves /v1 on mcp.startfund.app.
export const mcpEndpoint = "https://startfund.app/mcp";
export const mcpCanonicalResource = "https://startfund.app/mcp";

// Health stays on the internal server. The gateway only proxies /mcp.
export const mcpHealthUrl = "https://mcp-production-e2dfd411.up.railway.app/health";

// /SKILL.md is the canonical skill document. /SKILLS.md serves the same bytes
// for hosts that expect the plural name. docs/mcp.md is the long-form guide.
export const guideUrl = "https://startfund.app/SKILL.md";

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
