import { describe, expect, it } from "vitest";
import { parseConfig } from "./index.js";
const base = { NODE_ENV: "test", DATABASE_URL: "postgresql://u:p@localhost:5432/db", REDIS_URL: "redis://localhost:6379", TELEGRAM_BOT_TOKEN: "1234567890:fake-token", ADMIN_TELEGRAM_ID: "1", STORAGE_PROVIDER: "local", LOCAL_STORAGE_DIR: "./tmp", LLM_PROVIDER: "mock", TTS_PROVIDER: "mock", IMAGE_PROVIDER: "mock", IMAGE_TO_VIDEO_PROVIDER: "mock", PAYMENT_PROVIDER: "mock" };
describe("config", () => {
  it("selects mock providers from env", () => expect(parseConfig(base).LLM_PROVIDER).toBe("mock"));
  it("accepts complete ProxyAPI configuration", () => expect(parseConfig({ ...base, LLM_PROVIDER: "proxyapi", LLM_BASE_URL: "https://openai.api.proxyapi.ru/v1", LLM_API_KEY: "secret", LLM_MODEL: "model" }).LLM_PROVIDER).toBe("proxyapi"));
  it("rejects incomplete ProxyAPI configuration", () => expect(() => parseConfig({ ...base, LLM_PROVIDER: "proxyapi" })).toThrow());
  it("accepts complete GenAPI TTS configuration", () => expect(parseConfig({ ...base, TTS_PROVIDER: "genapi", TTS_BASE_URL: "https://api.gen-api.ru", TTS_API_KEY: "secret", TTS_MODEL: "tts-turbo", TTS_VOICE_ID: "Alice" }).TTS_PROVIDER).toBe("genapi"));
  it("rejects incomplete GenAPI TTS configuration", () => expect(() => parseConfig({ ...base, TTS_PROVIDER: "genapi" })).toThrow());
  it("rejects unsupported providers", () => expect(() => parseConfig({ ...base, LLM_PROVIDER: "paid" })).toThrow());
  it("requires secrets", () => { const { TELEGRAM_BOT_TOKEN: _, ...missing } = base; expect(() => parseConfig(missing)).toThrow(); });
});
