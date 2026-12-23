import type { NextFunction, Request, Response } from "express";
import * as fs from "node:fs";

// Public chat runs only on the local model on io.
const PG_IO_URL = (
  process.env.PUBLIC_IO_OLLAMA_URL || "http://100.87.33.100:11434"
).replace(/\/$/, "");
const PG_MODEL = process.env.PUBLIC_CHAT_MODEL || "gemma4:12b-mlx";
const PG_DAILY_CAP = parseInt(process.env.PUBLIC_DAILY_CAP || "", 10) || 300;
const PG_VISITOR_DAY = parseInt(process.env.PUBLIC_VISITOR_DAY || "", 10) || 60;
const PG_VISITOR_MINUTE = parseInt(process.env.PUBLIC_VISITOR_MINUTE || "", 10) || 6;
const PG_MAX_INFLIGHT = parseInt(process.env.PUBLIC_MAX_INFLIGHT || "", 10) || 2;
const PG_MAX_BODY = 4 * 1024 * 1024;
const PG_MAX_MESSAGES = 40;
const PG_MAX_CHARS = 32_000;
const PG_MAX_IMAGES = 1;
const PG_MAX_PREDICT = 1024;
const PG_STREAM_TIMEOUT_MS = 180_000;
const PG_STATE_FILE =
  (process.env.STATE_DIRECTORY || "/tmp").split(":")[0] + "/public-limits.json";
const PG_OFF =
  "This feature is off on the public page. Chat here runs on a local model.";

interface DailyCounters {
  day: string;
  total: number;
  visitors: Record<string, number>;
}

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

let state: DailyCounters = { day: today(), total: 0, visitors: {} };
try {
  const saved: DailyCounters = JSON.parse(fs.readFileSync(PG_STATE_FILE, "utf8"));
  if (saved && saved.day === state.day) {
    state = { day: saved.day, total: saved.total | 0, visitors: saved.visitors || {} };
  }
} catch {
  // Start with empty counters if there is no readable state.
}

function saveCounters(): void {
  try {
    fs.writeFileSync(PG_STATE_FILE + ".tmp", JSON.stringify(state));
    fs.renameSync(PG_STATE_FILE + ".tmp", PG_STATE_FILE);
  } catch (error) {
    console.warn(
      "[public-guard] could not save counters:",
      error instanceof Error ? error.message : undefined
    );
  }
}

function visitor(req: Request): string {
  const peer = req.socket?.remoteAddress || "";
  let ip = peer;
  // Only the loopback reverse proxy can supply a forwarded address.
  if (peer === "127.0.0.1" || peer === "::1" || peer === "::ffff:127.0.0.1") {
    const forwarded = String(req.headers["x-forwarded-for"] || "")
      .split(",")
      .map(part => part.trim())
      .filter(Boolean);
    if (forwarded.length) ip = forwarded[forwarded.length - 1];
  }
  if (ip.includes(":") && !ip.startsWith("::ffff:")) {
    const [head, tail = ""] = ip.toLowerCase().split("::");
    const a = head ? head.split(":") : [];
    const b = tail ? tail.split(":") : [];
    const full = a.concat(Array(Math.max(0, 8 - a.length - b.length)).fill("0"), b);
    return full.slice(0, 4).join(":") + "::/64";
  }
  return ip.replace(/^::ffff:/, "") || "unknown";
}

const minute = new Map<string, number[]>();
let inflight = 0;

function deny(res: Response, status: number, error: string, retryAfter?: number): void {
  if (retryAfter) res.setHeader("Retry-After", String(retryAfter));
  res.status(status).json({ error, details: error });
}

function untilMidnight(): number {
  const now = new Date();
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.ceil((next - now.getTime()) / 1000);
}

function admit(req: Request, res: Response): boolean {
  const day = today();
  if (state.day !== day) state = { day, total: 0, visitors: {} };
  const who = visitor(req);
  const now = Date.now();
  const recent = (minute.get(who) || []).filter(t => now - t < 60_000);
  if (recent.length >= PG_VISITOR_MINUTE) {
    deny(res, 429, `Slow down: ${PG_VISITOR_MINUTE} messages a minute per visitor. Try again in a minute.`, 60);
    return false;
  }
  if ((state.visitors[who] || 0) >= PG_VISITOR_DAY) {
    deny(res, 429, `You have reached today's limit of ${PG_VISITOR_DAY} messages. It resets at midnight UTC.`, untilMidnight());
    return false;
  }
  if (state.total >= PG_DAILY_CAP) {
    deny(res, 429, `The public chat has reached its daily limit of ${PG_DAILY_CAP} messages for everyone. It resets at midnight UTC.`, untilMidnight());
    return false;
  }
  if (inflight >= PG_MAX_INFLIGHT) {
    deny(res, 503, "The chat is busy answering other visitors. Try again in a moment.", 5);
    return false;
  }

  recent.push(now);
  minute.set(who, recent);
  if (minute.size > 5000) {
    for (const [key, times] of minute) {
      if (!times.some(t => now - t < 60_000)) minute.delete(key);
    }
  }
  state.total += 1;
  state.visitors[who] = (state.visitors[who] || 0) + 1;
  saveCounters();

  inflight += 1;
  let done = false;
  const release = () => {
    if (done) return;
    done = true;
    inflight = Math.max(0, inflight - 1);
  };
  res.once("finish", release);
  res.once("close", release);
  const timer = setTimeout(() => {
    if (!res.writableEnded) res.destroy();
  }, PG_STREAM_TIMEOUT_MS);
  res.once("close", () => clearTimeout(timer));
  return true;
}

const PG_TRPC_READ = new Set([
  "auth", "system", "artifacts", "collections", "prompts",
  "presets", "analytics", "favorites", "sharing",
]);

function trpcAllowed(req: Request): boolean {
  if (req.method !== "GET") return false;
  const tail = req.path.replace(/^.*\/api\/trpc\//, "");
  // tRPC decodes the path before splitting a batch, so an encoded comma would hide a
  // second procedure from the check below. The page only sends plain names.
  if (!/^[A-Za-z0-9_.,]+$/.test(tail)) return false;
  return tail.split(",").every(seg => PG_TRPC_READ.has(seg.split(".")[0].trim()));
}

let health = { at: 0, ok: false };

async function ioUp(): Promise<boolean> {
  if (Date.now() - health.at < 30_000) return health.ok;
  let ok = false;
  try {
    const response = await fetch(`${PG_IO_URL}/api/tags`, {
      signal: AbortSignal.timeout(4000),
    });
    ok = response.ok;
  } catch {
    // An unreachable model is reported as disconnected.
  }
  health = { at: Date.now(), ok };
  return ok;
}

function isChat(path: string): boolean {
  return path === "/api/ollama/chat" || path === "/api/ollama/chat/stream";
}

export function publicGuardPre(req: Request, res: Response, next: NextFunction) {
  const path = req.path;
  // Express routes are case-insensitive. Refuse alternate API prefixes before
  // they can reach the same handlers as the lower-case routes.
  if (!/^\/api\//i.test(path)) return next();
  if (!path.startsWith("/api/")) return deny(res, 403, PG_OFF);

  const length = parseInt(req.headers["content-length"] || "0", 10) || 0;
  if (length > PG_MAX_BODY) {
    return deny(res, 413, "That message is too large for the public page (4 MB at most, one image).");
  }
  delete req.headers["x-ollama-key"];
  if (path === "/api/ollama/config") {
    return res.json({ hasServerKey: true, defaultMode: "cloud" });
  }
  if (path === "/api/ollama/tags") {
    return res.json({
      models: [{ name: PG_MODEL, model: PG_MODEL, details: { family: PG_MODEL.split(":")[0] } }],
    });
  }
  if (path === "/api/ollama/health") {
    ioUp().then(ok => res.json({ connected: ok, status: ok ? 200 : 0 }));
    return;
  }
  if (path === "/api/tools") {
    return res.json({ categories: {}, tools: [], count: 0 });
  }
  if (path === "/api/tools/schemas") return res.json({ tools: [] });
  if (path === "/api/providers") {
    return res.json({
      providers: [{
        id: "ollama",
        name: "Local model on io",
        models: [PG_MODEL],
        defaultModel: PG_MODEL,
        available: true,
        supportsTools: false,
        capabilities: ["chat", "vision"],
        visionModels: [PG_MODEL],
        visionDefault: PG_MODEL,
      }],
    });
  }
  if (isChat(path)) {
    if (req.method !== "POST") return deny(res, 405, "Use POST.");
    if (!admit(req, res)) return;
    req.headers["x-ollama-url"] = PG_IO_URL;
    return next();
  }
  if (req.method === "GET" && (path === "/api/showcase" || path.startsWith("/api/share/"))) {
    return next();
  }
  if (path.startsWith("/api/trpc/") && trpcAllowed(req)) return next();
  return deny(res, 403, PG_OFF);
}

interface PublicMessage {
  role: "system" | "user" | "assistant";
  content: string;
  images?: string[];
}

function fields(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

export function publicGuardBody(req: Request, res: Response, next: NextFunction) {
  if (!isChat(req.path)) return next();
  const body = fields(req.body);
  const messages: unknown[] = Array.isArray(body.messages)
    ? body.messages.slice(-PG_MAX_MESSAGES)
    : [];
  let chars = 0;
  let images = 0;
  const clean: PublicMessage[] = [];
  for (const message of messages) {
    const { role, content, images: attachments } = fields(message);
    if (role !== "system" && role !== "user" && role !== "assistant") continue;
    if (typeof content !== "string") continue;
    chars += content.length;
    const out: PublicMessage = { role, content };
    if (Array.isArray(attachments) && attachments.length && images < PG_MAX_IMAGES) {
      out.images = attachments
        .filter((image): image is string => typeof image === "string")
        .slice(0, PG_MAX_IMAGES - images);
      images += out.images.length;
    }
    clean.push(out);
  }
  if (!clean.length) return deny(res, 400, "Send at least one message.");
  if (chars > PG_MAX_CHARS) {
    return deny(res, 413, `The conversation is too long for the public page (${PG_MAX_CHARS.toLocaleString("en-US")} characters at most). Start a new chat.`);
  }

  const options = fields(body.options);
  const temp = Number(options.temperature);
  const topP = Number(options.top_p);
  const predict = parseInt(String(options.num_predict), 10);
  req.body = {
    model: PG_MODEL,
    messages: clean,
    think: false,
    options: {
      temperature: Number.isFinite(temp) ? Math.min(Math.max(temp, 0), 1.5) : 0.7,
      top_p: Number.isFinite(topP) ? Math.min(Math.max(topP, 0), 1) : 0.9,
      num_predict: Number.isFinite(predict) && predict > 0
        ? Math.min(predict, PG_MAX_PREDICT)
        : PG_MAX_PREDICT,
      num_ctx: 8192,
    },
  };
  return next();
}
