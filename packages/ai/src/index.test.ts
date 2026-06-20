import { describe, expect, it } from "vitest";
import { createAiProviders, MockLlmProvider, ProxyApiLlmProvider } from "./index.js";
describe("AI providers", () => {
  it("returns a short Russian mock script", async () => { const text = await new MockLlmProvider().generateGreeting({ productPlan: "BASIC_VIDEO", recipientType: "friend", occasion: "birthday", style: "funny", recipientName: "Ира", facts: ["любит кофе", "ходит в горы"] }); expect(text).toContain("Ира"); expect(text).toMatch(/[А-Яа-я]/); });
  it("selects only configured mock adapters", () => { const p = createAiProviders({ LLM_PROVIDER: "mock", TTS_PROVIDER: "mock", IMAGE_PROVIDER: "mock", IMAGE_TO_VIDEO_PROVIDER: "mock" }); expect(p.llm.name).toBe("mock"); });
  it("selects ProxyAPI without falling back to mock", () => { const p = createAiProviders({ LLM_PROVIDER: "proxyapi", LLM_BASE_URL: "https://openai.api.proxyapi.ru/v1", LLM_API_KEY: "test", LLM_MODEL: "test-model", LLM_TIMEOUT_MS: 5000, TTS_PROVIDER: "mock", IMAGE_PROVIDER: "mock", IMAGE_TO_VIDEO_PROVIDER: "mock" }); expect(p.llm).toBeInstanceOf(ProxyApiLlmProvider); });
  it("fails closed when ProxyAPI configuration is incomplete", () => expect(() => createAiProviders({ LLM_PROVIDER: "proxyapi", TTS_PROVIDER: "mock", IMAGE_PROVIDER: "mock", IMAGE_TO_VIDEO_PROVIDER: "mock" })).toThrow("incomplete"));
});
