# WorkOS MCP

Connects the WorkOS management MCP server so the agent can read and change
WorkOS dashboard data on your behalf: organizations, users, SSO and directory
connections, branding, and API keys.

The MCP server acts as your WorkOS account. It inherits your dashboard role and
can do only what your account is allowed to do. Destructive changes require
confirmation in the WorkOS consent flow and in the agent conversation.

## How the connection works

DSH speaks stdio to the local bridge `mcp-remote`, which speaks Streamable HTTP
to `https://mcp.workos.com/mcp`. The bridge holds the OAuth session and stores it
under `~/.mcp-auth`, not in this bundle and not in the profile.

The server requires OAuth, so the first connection opens a WorkOS consent screen.
The authorization URL is printed by the bridge when a browser cannot be opened.
To sign in again, delete the cached session for this server URL under
`~/.mcp-auth/mcp-remote-v1/` and let the next tool call re-run the flow.

## Removing access

Revoke the connection in the WorkOS dashboard, then disable this plugin. The
cached token is useless after revocation.
