import { runMonitor, type Env } from "./monitor";

interface ExecutionContext {
 waitUntil(promise: Promise<unknown>): void;
}

export default {
 async scheduled(_controller: unknown, env: Env, ctx: ExecutionContext): Promise<void> {
  ctx.waitUntil(
   (async () => {
    try {
     await runMonitor(env);
    } catch (error) {
     console.error("Uptime monitor run failed", error instanceof Error ? error.name : "UnknownError");
    }
   })(),
  );
 },

 async fetch(request: Request, _env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "GET" && url.pathname === "/health") {
   return Response.json({ ok: true });
  }
  return new Response("Not found", { status: 404 });
 },
};
