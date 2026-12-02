import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import { registerOllamaProxy } from "./ollama-proxy";
import http from "http";

// Proxy integration tests use a local mock upstream.

function createMockOllama(handler: (req: http.IncomingMessage, res: http.ServerResponse) => void): Promise<{ url: string; close: () => void }> {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, () => {
      const port = (server.address() as any).port;
      const url = `http://127.0.0.1:${port}`;
      vi.stubEnv("OLLAMA_HOST", url);
      resolve({
        url,
        close: () => server.close(),
      });
    });
  });
}

function startProxy(): Promise<{ url: string; close: () => void }> {
  return new Promise((resolve) => {
    const app = express();
    app.use(express.json());
    registerOllamaProxy(app);
    const server = app.listen(0, () => {
      const port = (server.address() as any).port;
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: () => server.close(),
      });
    });
  });
}

describe("ollama-proxy", () => {
  let proxy: { url: string; close: () => void };
  beforeEach(async () => {
    vi.stubEnv("OLLAMA_HOST", "");
    vi.stubEnv("OLLAMA_URL", "");
    vi.stubEnv("OLLAMA_API_KEY", "");
    vi.stubEnv("OLLAMA_KEY_ID", "");
    vi.stubEnv("OLLAMA_KEY_SECRET", "");
    proxy = await startProxy();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    proxy.close();
  });

  describe("GET /api/ollama/tags", () => {
    it("proxies to the target server and returns models", async () => {
      const mockOllama = await createMockOllama((req, res) => {
        expect(req.url).toBe("/api/tags");
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
          models: [{ name: "glm4:9b", model: "glm4:9b", size: 5000000000 }],
        }));
      });

      try {
        const response = await fetch(`${proxy.url}/api/ollama/tags`, {
          headers: {
            "x-ollama-url": mockOllama.url,
            "Content-Type": "application/json",
          },
        });

        expect(response.ok).toBe(true);
        const data = await response.json();
        expect(data.models).toHaveLength(1);
        expect(data.models[0].name).toBe("glm4:9b");
      } finally {
        mockOllama.close();
      }
    });

    it("forwards Authorization header when API key is provided", async () => {
      let receivedAuth = "";
      const mockOllama = await createMockOllama((req, res) => {
        receivedAuth = req.headers.authorization || "";
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ models: [] }));
      });

      try {
        await fetch(`${proxy.url}/api/ollama/tags`, {
          headers: {
            "x-ollama-url": mockOllama.url,
            "x-ollama-key": "my-secret-key",
            "Content-Type": "application/json",
          },
        });

        expect(receivedAuth).toBe("Bearer my-secret-key");
      } finally {
        mockOllama.close();
      }
    });

    it("returns error when upstream returns non-ok", async () => {
      const mockOllama = await createMockOllama((req, res) => {
        res.writeHead(401, { "Content-Type": "text/plain" });
        res.end("Unauthorized");
      });

      try {
        const response = await fetch(`${proxy.url}/api/ollama/tags`, {
          headers: {
            "x-ollama-url": mockOllama.url,
            "Content-Type": "application/json",
          },
        });

        expect(response.status).toBe(401);
        const data = await response.json();
        expect(data.error).toContain("401");
      } finally {
        mockOllama.close();
      }
    });
  });

  describe("GET /api/ollama/health", () => {
    it("returns connected:true when upstream responds ok", async () => {
      const mockOllama = await createMockOllama((req, res) => {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ models: [] }));
      });

      try {
        const response = await fetch(`${proxy.url}/api/ollama/health`, {
          headers: {
            "x-ollama-url": mockOllama.url,
            "Content-Type": "application/json",
          },
        });

        const data = await response.json();
        expect(data.connected).toBe(true);
        expect(data.url).toBe(mockOllama.url);
      } finally {
        mockOllama.close();
      }
    });

    it("returns connected:false when upstream is unreachable", async () => {
      vi.stubEnv("OLLAMA_HOST", "http://127.0.0.1:19999");
      const response = await fetch(`${proxy.url}/api/ollama/health`, {
        headers: {
          "x-ollama-url": "http://127.0.0.1:19999", // nothing listening
          "Content-Type": "application/json",
        },
      });

      const data = await response.json();
      expect(data.connected).toBe(false);
    });
  });

  describe("POST /api/ollama/chat", () => {
    it("proxies chat request and returns response", async () => {
      const mockOllama = await createMockOllama((req, res) => {
        let body = "";
        req.on("data", (chunk: Buffer) => { body += chunk.toString(); });
        req.on("end", () => {
          const parsed = JSON.parse(body);
          expect(parsed.model).toBe("glm4:9b");
          expect(parsed.stream).toBe(false);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({
            model: "glm4:9b",
            message: { role: "assistant", content: "Hello!" },
            done: true,
          }));
        });
      });

      try {
        const response = await fetch(`${proxy.url}/api/ollama/chat`, {
          method: "POST",
          headers: {
            "x-ollama-url": mockOllama.url,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: "glm4:9b",
            messages: [{ role: "user", content: "Hi" }],
          }),
        });

        expect(response.ok).toBe(true);
        const data = await response.json();
        expect(data.message.content).toBe("Hello!");
      } finally {
        mockOllama.close();
      }
    });
  });

  describe("POST /api/ollama/chat/stream", () => {
    it("streams response chunks from upstream", async () => {
      // The proxy sends the request to /api/chat with stream:true in the body
      const mockOllama = await createMockOllama((req, res) => {
        if (req.method === "POST" && req.url === "/api/chat") {
          let body = "";
          req.on("data", (chunk: Buffer) => { body += chunk.toString(); });
          req.on("end", () => {
            const parsed = JSON.parse(body);
            // The proxy sets stream: true
            expect(parsed.stream).toBe(true);
            res.writeHead(200, { "Content-Type": "application/x-ndjson" });
            res.write(JSON.stringify({ model: "glm4:9b", message: { role: "assistant", content: "Hel" }, done: false }) + "\n");
            setTimeout(() => {
              res.write(JSON.stringify({ model: "glm4:9b", message: { role: "assistant", content: "lo!" }, done: true }) + "\n");
              res.end();
            }, 50);
          });
        } else {
          res.writeHead(404);
          res.end();
        }
      });

      try {
        const response = await fetch(`${proxy.url}/api/ollama/chat/stream`, {
          method: "POST",
          headers: {
            "x-ollama-url": mockOllama.url,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            model: "glm4:9b",
            messages: [{ role: "user", content: "Hi" }],
          }),
        });

        const text = await response.text();
        if (response.status !== 200) {
          console.log('Stream test got status', response.status, 'body:', text);
        }
        expect(response.status).toBe(200);
        const lines = text.trim().split("\n").filter(Boolean);
        expect(lines.length).toBe(2);

        const chunk1 = JSON.parse(lines[0]);
        expect(chunk1.message.content).toBe("Hel");
        expect(chunk1.done).toBe(false);

        const chunk2 = JSON.parse(lines[1]);
        expect(chunk2.message.content).toBe("lo!");
        expect(chunk2.done).toBe(true);
      } finally {
        mockOllama.close();
      }
    });
  });

  describe("cloud mode routing", () => {
    it("routes to ollama.com when x-ollama-url is 'cloud'", async () => {
      const realFetch = globalThis.fetch;
      const upstream = vi.fn(async () => new Response('{"models":[]}', { status: 200 }));
      vi.spyOn(globalThis, "fetch").mockImplementation((input, init) =>
        String(input).startsWith("https://ollama.com/")
          ? upstream()
          : realFetch(input, init)
      );
      const response = await fetch(`${proxy.url}/api/ollama/health`, {
        headers: {
          "x-ollama-url": "cloud",
          "Content-Type": "application/json",
        },
      });

      const data = await response.json();
      expect(data.url).toBe("https://ollama.com");
      expect(data.connected).toBe(true);
      expect(upstream).toHaveBeenCalledOnce();
    });
  });
});

// Call registered handlers directly so security checks never need an upstream.
describe("Ollama upstream policy", () => {
  let routes: Map<string, Function>;
  let upstream: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.stubEnv("OLLAMA_URL", "https://configured.example:8443");
    vi.stubEnv("OLLAMA_HOST", "http://localhost:11434");
    vi.stubEnv("OLLAMA_API_KEY", "server-key");
    vi.stubEnv("OLLAMA_KEY_ID", "");
    vi.stubEnv("OLLAMA_KEY_SECRET", "");
    routes = new Map();
    const register = (path: string, handler: Function) => routes.set(path, handler);
    registerOllamaProxy({ get: register, post: register } as unknown as express.Express);
    upstream = vi.fn(async () => new Response('{"models":[]}', { status: 200 }));
    vi.stubGlobal("fetch", upstream);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  async function request(target: string | undefined, key?: string, route = "/api/ollama/tags") {
    const res = {
      status: vi.fn().mockReturnThis(),
      json: vi.fn().mockReturnThis(),
    };
    await routes.get(route)!({ headers: { "x-ollama-url": target, "x-ollama-key": key } }, res);
    return res;
  }

  it.each([
    "https://unapproved.example", "https://8.8.8.8", "http://169.254.169.254",
    "https://ollama.com:8443", "http://ollama.com", "https://ollama.com.evil.example",
    "https://configured.example", "http://localhost:1234", "ftp://configured.example:8443",
    "https://user:pass@ollama.com", "https://ollama.com?target=other", "https://ollama.com#fragment",
    "not a URL",
  ])("rejects unapproved or malformed target %s before fetching", async target => {
    const res = await request(target, "client-key");
    expect(res.status).toHaveBeenCalledWith(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each(["/api/ollama/tags", "/api/ollama/chat", "/api/ollama/chat/stream", "/api/ollama/health"])(
    "enforces the origin policy for %s", async route => {
      const res = await request("https://unapproved.example", undefined, route);
      expect(res.status).toHaveBeenCalledWith(400);
      expect(upstream).not.toHaveBeenCalled();
    },
  );

  it("sends server credentials only to the configured origin", async () => {
    await request("https://configured.example:8443/");
    expect(upstream).toHaveBeenCalledWith("https://configured.example:8443/api/tags", expect.objectContaining({
      headers: { Authorization: "Bearer server-key" }, redirect: "error",
    }));
  });

  it.each(["cloud", "http://localhost:11434"])("does not send server credentials to another approved origin: %s", async target => {
    await request(target);
    expect(upstream.mock.calls[0][1].headers).toEqual({});
  });

  it("uses a client key instead of the configured server key", async () => {
    await request("http://localhost:11434", "client-key");
    expect(upstream.mock.calls[0][1].headers).toEqual({ Authorization: "Bearer client-key" });
  });

  it("binds two-part credentials to cloud when no upstream is configured", async () => {
    vi.stubEnv("OLLAMA_URL", "");
    vi.stubEnv("OLLAMA_HOST", "");
    vi.stubEnv("OLLAMA_KEY_ID", "key-id");
    vi.stubEnv("OLLAMA_KEY_SECRET", "key-secret");
    await request(undefined);
    expect(upstream).toHaveBeenCalledWith("https://ollama.com/api/tags", expect.objectContaining({
      headers: { Authorization: "Bearer key-id.key-secret" },
    }));
  });

  it("reports two-part key availability as a boolean without returning key material", async () => {
    vi.stubEnv("OLLAMA_KEY_ID", "test-id");
    vi.stubEnv("OLLAMA_KEY_SECRET", "test-secret");
    const res = await request(undefined, undefined, "/api/ollama/config");
    expect(res.json).toHaveBeenCalledWith({ hasServerKey: true, defaultMode: "cloud" });
    expect(upstream).not.toHaveBeenCalled();
  });

  it("disables redirect following on all upstream requests", async () => {
    for (const route of ["/api/ollama/tags", "/api/ollama/chat", "/api/ollama/chat/stream", "/api/ollama/health"]) {
      upstream.mockResolvedValueOnce(new Response(null, { status: 302 }));
      await request("cloud", undefined, route);
      expect(upstream.mock.calls.at(-1)?.[1].redirect).toBe("error");
    }
  });
});
