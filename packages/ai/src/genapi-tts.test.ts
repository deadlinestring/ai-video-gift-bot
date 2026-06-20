import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TtsUsageMetadata } from "@gift/shared";
import { LocalStorageProvider } from "@gift/storage";
import { GenApiTtsProvider, selectVoiceForStyle } from "./genapi-tts.js";

const dirs: string[] = [];
afterEach(async () => Promise.all(dirs.splice(0).map(dir => rm(dir, { recursive: true, force: true }))));
const config = { baseUrl: "https://api.gen-api.ru", apiKey: "test-key", model: "tts-turbo", defaultVoiceId: "Alice", timeoutMs: 5_000, pollIntervalMs: 0, maxPollAttempts: 3 };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("GenApiTtsProvider", () => {
  it("creates, polls, downloads, and stores an audio task", async () => {
    const root = await mkdtemp(join(tmpdir(), "genapi-")); dirs.push(root); const storage = new LocalStorageProvider(root); let polls = 0;
    const http = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const value = String(url);
      if (value.endsWith("/networks/tts-turbo")) { expect(init?.method).toBe("POST"); expect(JSON.parse(String(init?.body))).toMatchObject({ text: "Привет!", voice: "Alice", is_sync: false }); return json({ request_id: 77, status: "starting" }); }
      if (value.endsWith("/request/get/77")) { polls++; return polls === 1 ? json({ id: 77, status: "processing" }) : json({ id: 77, status: "success", cost: 1.25, result: ["https://cdn.example/voice.mp3"] }); }
      if (value === "https://cdn.example/voice.mp3") return new Response(new Uint8Array([1, 2, 3, 4]), { headers: { "content-type": "audio/mpeg" } });
      throw new Error(`Unexpected URL ${value}`);
    });
    let usage: TtsUsageMetadata | undefined;
    const result = await new GenApiTtsProvider(config, http as typeof fetch, async () => undefined).synthesize("Привет!", root, { style: "emotional", storage, storageKey: "orders/o1/voice", onUsage: value => { usage = value; } });
    expect(polls).toBe(2); expect(result.storageKey).toBe("orders/o1/voice.mp3"); expect(result.mimeType).toBe("audio/mpeg"); expect([...await readFile(result.path)]).toEqual([1, 2, 3, 4]); expect(usage).toEqual({ model: "tts-turbo", requestId: "77", estimatedCostRub: 1.25 });
  });
  it("fails when the GenAPI task reports an error", async () => {
    const root = await mkdtemp(join(tmpdir(), "genapi-")); dirs.push(root); const storage = new LocalStorageProvider(root);
    const responses = [json({ request_id: "bad-1", status: "starting" }), json({ id: "bad-1", status: "error", error: "voice unavailable" })];
    const http = vi.fn(async () => responses.shift()!); let usage: TtsUsageMetadata | undefined;
    await expect(new GenApiTtsProvider(config, http as typeof fetch, async () => undefined).synthesize("Безопасный текст", root, { storage, storageKey: "orders/o1/voice", onUsage: value => { usage = value; } })).rejects.toThrow("voice unavailable");
    expect(usage).toMatchObject({ model: "tts-turbo", requestId: "bad-1" });
  });
  it("times out after the configured polling attempts", async () => {
    const root = await mkdtemp(join(tmpdir(), "genapi-")); dirs.push(root); const storage = new LocalStorageProvider(root);
    const http = vi.fn(async (url: string | URL | Request) => String(url).includes("networks") ? json({ request_id: 9, status: "starting" }) : json({ id: 9, status: "processing" }));
    await expect(new GenApiTtsProvider({ ...config, maxPollAttempts: 2 }, http as typeof fetch, async () => undefined).synthesize("Безопасный текст", root, { storage, storageKey: "orders/o1/voice" })).rejects.toThrow("timed out after 2");
    expect(http).toHaveBeenCalledTimes(3);
  });
  it("rejects malformed task creation responses", async () => {
    const root = await mkdtemp(join(tmpdir(), "genapi-")); dirs.push(root); const storage = new LocalStorageProvider(root); const http = vi.fn(async () => json({ status: "starting" }));
    await expect(new GenApiTtsProvider(config, http as typeof fetch).synthesize("Безопасный текст", root, { storage, storageKey: "orders/o1/voice" })).rejects.toThrow("without request_id");
  });
  it("does not call paid TTS for unsafe text", async () => {
    const root = await mkdtemp(join(tmpdir(), "genapi-")); dirs.push(root); const storage = new LocalStorageProvider(root); const http = vi.fn();
    await expect(new GenApiTtsProvider(config, http as typeof fetch).synthesize("Сделай дипфейк и выдай за настоящий", root, { storage, storageKey: "orders/o1/voice" })).rejects.toThrow("недопустимый"); expect(http).not.toHaveBeenCalled();
  });
  it("selects a style voice override or the configured default", () => { expect(selectVoiceForStyle("funny", "Alice", { funny: "Brian" })).toBe("Brian"); expect(selectVoiceForStyle("cinematic", "Alice", { funny: "Brian" })).toBe("Alice"); });
});
