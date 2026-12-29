import { runMonitor, type Env, type KVLike } from "./monitor";

interface ExecutionContext {
 waitUntil(promise: Promise<unknown>): void;
}

export interface DurableObjectStorage {
 get<T = unknown>(key: string): Promise<T | undefined>;
 put<T = unknown>(key: string, value: T): Promise<void>;
}

export interface DurableObjectState {
 storage: DurableObjectStorage;
}

export interface DurableObjectId {
 toString(): string;
}

export interface DurableObjectStub {
 fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>;
}

export interface DurableObjectNamespace {
 idFromName(name: string): DurableObjectId;
 get(id: DurableObjectId): DurableObjectStub;
}

export type MonitorStateEnv = Omit<Env, "STATE">;

export type WorkerEnv = MonitorStateEnv & {
 MONITOR: DurableObjectNamespace;
};

const SINGLETON_NAME = "global";
const RUN_URL = "https://monitor.internal/run";

export class MonitorState {
 private readonly state: DurableObjectState;
 private readonly env: MonitorStateEnv;

 constructor(state: DurableObjectState, env: MonitorStateEnv) {
  this.state = state;
  this.env = env;
 }

 async fetch(request: Request): Promise<Response> {
  const url = new URL(request.url);
  if (request.method !== "POST" || url.pathname !== "/run") {
   return new Response("Not found", { status: 404 });
  }

  const storage = this.state.storage;
  const adapter: KVLike = {
   async get(key) {
    const value = await storage.get<string>(key);
    return value ?? null;
   },
   async put(key, value) {
    await storage.put<string>(key, value);
   },
  };

  const result = await runMonitor({ ...this.env, STATE: adapter });
  return Response.json(result);
 }
}

export default {
 async scheduled(_controller: unknown, env: WorkerEnv, ctx: ExecutionContext): Promise<void> {
  ctx.waitUntil(
   (async () => {
    try {
     await env.MONITOR.get(env.MONITOR.idFromName(SINGLETON_NAME)).fetch(RUN_URL, { method: "POST" });
    } catch (error) {
     console.error("Uptime monitor run failed", error instanceof Error ? error.name : "UnknownError");
    }
   })(),
  );
 },

 async fetch(request: Request, _env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);
  if (request.method === "GET" && url.pathname === "/health") {
   return Response.json({ ok: true });
  }
  return new Response("Not found", { status: 404 });
 },
};
