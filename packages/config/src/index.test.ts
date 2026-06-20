import { describe, expect, it } from "vitest";
import { parseConfig, parseSmokeConfig } from "./index.js";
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

describe("smoke config", () => {
  const smokeBase = { DATABASE_URL: "postgresql://u:p@localhost:5432/db" };
  it("allows mock providers without Telegram credentials", () => { const config = parseSmokeConfig(smokeBase); expect(config.LLM_PROVIDER).toBe("mock"); expect(config.TTS_PROVIDER).toBe("mock"); expect(config.TELEGRAM_BOT_TOKEN).toBeUndefined(); expect(config.SMOKE_SEND_TELEGRAM_RESULT).toBe(false); });
  it("refuses paid providers unless explicitly enabled", () => expect(() => parseSmokeConfig({ ...smokeBase, LLM_PROVIDER: "proxyapi" })).toThrow("RUN_PAID_SMOKE_TEST=true"));
  it("also refuses GenAPI TTS unless explicitly enabled", () => expect(() => parseSmokeConfig({ ...smokeBase, TTS_PROVIDER: "genapi" })).toThrow("RUN_PAID_SMOKE_TEST=true"));
  it("allows explicitly enabled and configured paid providers", () => expect(parseSmokeConfig({ ...smokeBase, RUN_PAID_SMOKE_TEST: "true", LLM_PROVIDER: "proxyapi", LLM_BASE_URL: "https://example.com/v1", LLM_API_KEY: "key", LLM_MODEL: "model" }).LLM_PROVIDER).toBe("proxyapi"));
  it("requires Telegram credentials only for explicit smoke sends", () => expect(() => parseSmokeConfig({ ...smokeBase, SMOKE_SEND_TELEGRAM_RESULT: "true" })).toThrow("TELEGRAM_BOT_TOKEN"));
});
