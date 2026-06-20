import { describe, expect, it, vi } from "vitest";
import type { GiftRequest, LlmUsageMetadata } from "@gift/shared";
import { ProxyApiLlmProvider } from "./proxyapi.js";

const input: GiftRequest = { productPlan: "BASIC_VIDEO", recipientType: "mom", occasion: "birthday", style: "emotional", recipientName: "Ирина", facts: ["любит горы", "варит лучший кофе"] };
const script = "Ирина, сегодня хочется сказать тебе самое важное: рядом с тобой мир становится теплее. Пусть впереди будет ещё много горных рассветов, уютных разговоров и ароматного кофе, который собирает близких за одним столом. Желаем тебе радости, сил и любви — каждый день!";
const config = { baseUrl: "https://openai.api.proxyapi.ru/v1", apiKey: "test-key", model: "test-model", timeoutMs: 1000 };

describe("ProxyApiLlmProvider", () => {
  it("parses a successful chat completion and reports usage", async () => {
    const http = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify({ id: "completion-1", model: "test-model", choices: [{ message: { content: script } }], usage: { prompt_tokens: 120, completion_tokens: 70, total_tokens: 190 } }), { status: 200, headers: { "content-type": "application/json", "x-request-id": "req-1" } }));
    let usage: LlmUsageMetadata | undefined;
    const result = await new ProxyApiLlmProvider(config, http as typeof fetch).generateGreeting(input, { onUsage: value => { usage = value; } });
    expect(result).toBe(script); expect(usage).toEqual({ model: "test-model", requestId: "req-1", promptTokens: 120, completionTokens: 70, totalTokens: 190, estimatedCostRub: null });
    expect(http).toHaveBeenCalledOnce();
    const [url, init] = http.mock.calls[0]!; expect(url).toBe("https://openai.api.proxyapi.ru/v1/chat/completions"); expect(new Headers(init?.headers).get("authorization")).toBe("Bearer test-key");
  });
  it("throws a useful error for failed responses without fallback", async () => {
    const http = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) => new Response(JSON.stringify({ error: { message: "invalid model" } }), { status: 400, headers: { "content-type": "application/json", "x-request-id": "req-fail" } }));
    let usage: LlmUsageMetadata | undefined;
    await expect(new ProxyApiLlmProvider(config, http as typeof fetch).generateGreeting(input, { onUsage: value => { usage = value; } })).rejects.toThrow("invalid model");
    expect(usage).toEqual({ model: "test-model", requestId: "req-fail", estimatedCostRub: null }); expect(http).toHaveBeenCalledOnce();
  });
  it("does not call ProxyAPI for unsafe input", async () => {
    const http = vi.fn();
    await expect(new ProxyApiLlmProvider(config, http as typeof fetch).generateGreeting({ ...input, facts: ["сделай дипфейк", "выдай за настоящий"] })).rejects.toThrow("недопустимый");
    expect(http).not.toHaveBeenCalled();
  });
});
