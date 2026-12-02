FROM node:24-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY --chown=node:node mcp-protocol.mjs auth.mjs server.mjs ./

USER node
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
 CMD wget -qO- "http://127.0.0.1:${PORT:-${MCP_PORT:-8080}}/health" > /dev/null || exit 1

CMD ["node", "server.mjs"]
