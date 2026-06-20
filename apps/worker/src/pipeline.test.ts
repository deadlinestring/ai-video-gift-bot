import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MockImageToVideoProvider, MockLlmProvider, MockTtsProvider } from "@gift/ai";
import { LocalStorageProvider } from "@gift/storage";
import { FfmpegVideoRenderer } from "@gift/video";
import type { GenerationStatusValue, LlmProvider, TtsProvider } from "@gift/shared";
import { GenerationPipeline, assertTransition, type PipelineRepository, type ProviderLogEntry, type ResultSender } from "./pipeline.js";

const dirs: string[] = [];
afterEach(async () => Promise.all(dirs.splice(0).map(d => rm(d, { recursive: true, force: true }))));

async function fixture(options: { failSend?: boolean; plan?: "BASIC_VIDEO" | "PHOTO_ANIMATION"; llm?: LlmProvider; tts?: TtsProvider; existingAudio?: boolean; paymentStatus?: string } = {}) {
  const root = await mkdtemp(join(tmpdir(), "pipeline-")); dirs.push(root);
  const storage = new LocalStorageProvider(root);
  await storage.put({ key: "orders/o1/input.jpg", data: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), mimeType: "image/jpeg" });
  if (options.existingAudio) await storage.put({ key: "orders/o1/voice.mp3", data: new Uint8Array([1, 2, 3]), mimeType: "audio/mpeg" });
  let status: GenerationStatusValue = "QUEUED"; let script: string | null = null; let resultSentAt: Date | null = null;
  const transitions: GenerationStatusValue[] = [status]; const assets: string[] = []; const logs: ProviderLogEntry[] = []; let orderStatus = "QUEUED"; let sends = 0;
  const repo: PipelineRepository = {
    async load() { return { status, script, order: { id: "o1", productPlan: options.plan ?? "BASIC_VIDEO", recipientType: "mom", occasion: "birthday", style: "emotional", recipientName: "Мама", facts: ["любит цветы", "печёт пироги"], telegramChatId: 42n, paymentStatus: options.paymentStatus ?? "SIMULATED", resultSentAt, inputPhotoKey: "orders/o1/input.jpg", ...(options.existingAudio ? { existingAudio: { storageKey: "orders/o1/voice.mp3", mimeType: "audio/mpeg", sizeBytes: 3 } } : {}) } }; },
    async transition(_id, next, patch) { status = next; transitions.push(next); if (patch?.script) script = patch.script; },
    async addAsset(_id, asset) { assets.push(asset.type); }, async log(_id, entry) { logs.push(entry); },
    async markProcessing() { orderStatus = "PROCESSING"; }, async markCompleted() { orderStatus = "COMPLETED"; }, async markFailed() { orderStatus = "FAILED"; }, async markResultSent() { resultSentAt = new Date(); }
  };
  const sender: ResultSender = { async sendVideo() { sends++; if (options.failSend) throw new Error("telegram unavailable"); }, async notifyAdmin() {} };
  const renderer = new FfmpegVideoRenderer(async (_command, args, cwd) => { await writeFile(join(cwd, args.at(-1)!), "fake mp4"); });
  const pipeline = new GenerationPipeline({ repo, storage, llm: options.llm ?? new MockLlmProvider(), tts: options.tts ?? new MockTtsProvider(), imageToVideo: new MockImageToVideoProvider(), renderer, sender, workDir: join(root, "work") });
  return { pipeline, state: () => ({ status, transitions, assets, logs, orderStatus, sends, resultSentAt }) };
}

describe("generation pipeline", () => {
  it("enforces status transitions", () => { expect(() => assertTransition("QUEUED", "VIDEO_READY")).toThrow(); expect(() => assertTransition("QUEUED", "GENERATING_SCRIPT")).not.toThrow(); });
  it("runs BASIC_VIDEO and creates audio/video assets", async () => { const f = await fixture(); await f.pipeline.run("j1"); const s = f.state(); expect(s.status).toBe("DONE"); expect(s.orderStatus).toBe("COMPLETED"); expect(s.assets).toEqual(["GENERATED_AUDIO", "GENERATED_VIDEO"]); expect(s.transitions).toEqual(["QUEUED", "GENERATING_SCRIPT", "SCRIPT_READY", "GENERATING_VOICE", "VOICE_READY", "RENDERING_VIDEO", "VIDEO_READY", "SENDING_RESULT", "DONE"]); });
  it("marks failed jobs and orders", async () => { const f = await fixture({ failSend: true }); await expect(f.pipeline.run("j1")).rejects.toThrow("telegram unavailable"); expect(f.state().status).toBe("FAILED"); expect(f.state().orderStatus).toBe("FAILED"); });
  it("does not send a completed result twice on retry", async () => { const f = await fixture(); await f.pipeline.run("j1"); await f.pipeline.run("j1"); expect(f.state().sends).toBe(1); });
  it("keeps non-basic plans behind the mock animation provider", async () => { const f = await fixture({ plan: "PHOTO_ANIMATION" }); await f.pipeline.run("j1"); expect(f.state().status).toBe("DONE"); });
  it("creates a successful LLM usage log with provider metadata", async () => { const llm: LlmProvider = { name: "proxyapi", async generateGreeting(_input, options) { options?.onUsage?.({ model: "model-a", requestId: "req-a", promptTokens: 10, completionTokens: 20, totalTokens: 30, estimatedCostRub: null }); return "Тёплый тестовый сценарий"; } }; const f = await fixture({ llm }); await f.pipeline.run("j1"); expect(f.state().logs[0]).toMatchObject({ providerType: "LLM", providerName: "proxyapi", success: true, model: "model-a", requestId: "req-a", totalTokens: 30 }); });
  it("logs failed LLM usage, fails the job, and sends no video", async () => { const llm: LlmProvider = { name: "proxyapi", async generateGreeting(_input, options) { options?.onUsage?.({ model: "model-b", requestId: "req-b", promptTokens: 12 }); throw new Error("ProxyAPI unavailable"); } }; const f = await fixture({ llm }); await expect(f.pipeline.run("j1")).rejects.toThrow("ProxyAPI unavailable"); expect(f.state().logs[0]).toMatchObject({ providerType: "LLM", success: false, model: "model-b", requestId: "req-b", errorMessage: "ProxyAPI unavailable" }); expect(f.state().status).toBe("FAILED"); expect(f.state().sends).toBe(0); expect(f.state().assets).toEqual([]); });
  it("logs successful GenAPI TTS usage", async () => { const tts: TtsProvider = { name: "genapi", async synthesize(_text, outputDir, options) { const path = join(outputDir, "voice.mp3"); await writeFile(path, "audio"); options?.onUsage?.({ model: "tts-turbo", requestId: "task-1", estimatedCostRub: 1.5 }); return { path, mimeType: "audio/mpeg", sizeBytes: 5 }; } }; const f = await fixture({ tts }); await f.pipeline.run("j1"); expect(f.state().logs).toContainEqual(expect.objectContaining({ providerType: "TTS", providerName: "genapi", success: true, model: "tts-turbo", requestId: "task-1", estimatedCostRub: 1.5 })); });
  it("logs failed GenAPI TTS usage and fails safely", async () => { const tts: TtsProvider = { name: "genapi", async synthesize(_text, _outputDir, options) { options?.onUsage?.({ model: "tts-turbo", requestId: "task-fail", estimatedCostRub: null }); throw new Error("GenAPI task failed"); } }; const f = await fixture({ tts }); await expect(f.pipeline.run("j1")).rejects.toThrow("GenAPI task failed"); expect(f.state().logs).toContainEqual(expect.objectContaining({ providerType: "TTS", success: false, requestId: "task-fail", errorMessage: "GenAPI task failed" })); expect(f.state().status).toBe("FAILED"); expect(f.state().assets).toEqual([]); });
  it("reuses an existing audio asset without another paid TTS call", async () => { let calls = 0; const tts: TtsProvider = { name: "genapi", async synthesize() { calls++; throw new Error("must not be called"); } }; const f = await fixture({ tts, existingAudio: true }); await f.pipeline.run("j1"); expect(calls).toBe(0); expect(f.state().status).toBe("DONE"); });
  it("does not call paid TTS for an unpaid order", async () => { let calls = 0; const tts: TtsProvider = { name: "genapi", async synthesize() { calls++; throw new Error("must not be called"); } }; const f = await fixture({ tts, paymentStatus: "PENDING" }); await expect(f.pipeline.run("j1")).rejects.toThrow("payment"); expect(calls).toBe(0); });
});
