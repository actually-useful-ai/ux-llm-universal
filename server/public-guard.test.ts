import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { publicGuardBody, publicGuardPre } from "./public-guard";

// Keep the guard's startup read independent of the host's daily counters.
vi.mock("node:fs", () => ({ readFileSync: () => "{}" }));

function exchange(path: string, body?: unknown) {
  const req = {
    path,
    method: body === undefined ? "GET" : "POST",
    headers: {},
    body,
  } as Request;
  const res = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  } as unknown as Response;
  return { req, res, next: vi.fn() };
}

describe("public guard", () => {
  it("reports the deployed model family", () => {
    const { req, res, next } = exchange("/api/ollama/tags");
    publicGuardPre(req, res, next);
    const model = process.env.PUBLIC_CHAT_MODEL || "gemma4:12b-mlx";
    expect(res.json).toHaveBeenCalledWith({models: [{ name: model, model, details: {family: model.split(":")[0]} }]});
  });

  it("returns the empty tools catalog", () => {
    const { req, res, next } = exchange("/api/tools");
    publicGuardPre(req, res, next);
    expect(res.json).toHaveBeenCalledWith({ categories: {}, tools: [], count: 0 });
    expect(next).not.toHaveBeenCalled();
  });

  it.each(["/API/tools", "/aPi/tools", "/api/Tools"])("refuses %s", path => {
    const { req, res, next } = exchange(path);
    publicGuardPre(req, res, next);
    const error = "This feature is off on the public page. Chat here runs on a local model.";
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({ error, details: error });
    expect(next).not.toHaveBeenCalled();
  });

  it.each(["/api/trpc/auth.me", "/api/trpc/auth.me,artifacts.list"])("lets the read-only call %s through", path => {
    const { req, res, next } = exchange(path);
    publicGuardPre(req, res, next);
    expect(next).toHaveBeenCalledOnce();
  });

  it.each([
    "/api/trpc/auth.me,xaiGen.list",
    "/api/trpc/auth.me%2CxaiGen.list",
    "/api/trpc/auth.me%2cbatch.list",
    "/api/trpc/auth.me/xaiGen.list",
  ])("refuses %s, which names a procedure outside the read-only set", path => {
    const { req, res, next } = exchange(path);
    publicGuardPre(req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it("passes non-API paths through both guards", () => {
    const { req, res, next } = exchange("/assets/app.js");
    publicGuardPre(req, res, () => publicGuardBody(req, res, next));
    expect(next).toHaveBeenCalledOnce();
    expect(res.json).not.toHaveBeenCalled();
  });

  it.each(["/api/ollama/chat", "/api/ollama/chat/stream"])(
    "rewrites %s to the public model and caps history, images and options",
    path => {
      const history = Array.from({ length: 38 }, (_, i) => ({
        role: "assistant",
        content: String(i),
      }));
      const { req, res, next } = exchange(path, {
        model: "other",
        think: true,
        tools: [{ name: "tool" }],
        messages: [
          { role: "user", content: "discarded", images: ["old"] },
          ...history,
          { role: "user", content: "first", images: [1, "a", "b"], extra: true },
          { role: "user", content: "last", images: ["c"] },
        ],
        options: { temperature: 2, top_p: -1, num_predict: 4096, num_ctx: 65536 },
      });
      publicGuardBody(req, res, next);
      expect(next).toHaveBeenCalledOnce();
      expect(req.body).toEqual({
        model: process.env.PUBLIC_CHAT_MODEL || "gemma4:12b-mlx",
        think: false,
        messages: [
          ...history,
          { role: "user", content: "first", images: ["a"] },
          { role: "user", content: "last" },
        ],
        options: { temperature: 1.5, top_p: 0, num_predict: 1024, num_ctx: 8192 },
      });
    }
  );

  it("rejects more than 32,000 characters across accepted messages", () => {
    const { req, res, next } = exchange("/api/ollama/chat", {
      messages: [
        { role: "system", content: "a".repeat(32_000) },
        { role: "user", content: "b" },
      ],
    });
    publicGuardBody(req, res, next);
    expect(res.status).toHaveBeenCalledWith(413);
    expect(next).not.toHaveBeenCalled();
  });
});
