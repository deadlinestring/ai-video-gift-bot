import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { MockImageToVideoProvider, MockLlmProvider, MockTtsProvider } from "@gift/ai";
import { LocalStorageProvider } from "@gift/storage";
import { FfmpegVideoRenderer } from "@gift/video";
import type { GenerationStatusValue } from "@gift/shared";
import { GenerationPipeline, assertTransition, type PipelineRepository, type ResultSender } from "./pipeline.js";

const dirs: string[] = [];
afterEach(async () => Promise.all(dirs.splice(0).map(d => rm(d, { recursive: true, force: true }))));

async function fixture(options: { failSend?: boolean; plan?: "BASIC_VIDEO" | "PHOTO_ANIMATION" } = {}) {
  const root = await mkdtemp(join(tmpdir(), "pipeline-")); dirs.push(root);
  const storage = new LocalStorageProvider(root);
  await storage.put({ key: "orders/o1/input.jpg", data: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), mimeType: "image/jpeg" });
  let status: GenerationStatusValue = "QUEUED"; let script: string | null = null; let resultSentAt: Date | null = null;
  const transitions: GenerationStatusValue[] = [status]; const assets: string[] = []; let orderStatus = "QUEUED"; let sends = 0;
  const repo: PipelineRepository = {
    async load() { return { status, script, order: { id: "o1", productPlan: options.plan ?? "BASIC_VIDEO", recipientType: "mom", occasion: "birthday", style: "emotional", recipientName: "Мама", facts: ["любит цветы", "печёт пироги"], telegramChatId: 42n, paymentStatus: "SIMULATED", resultSentAt, inputPhotoKey: "orders/o1/input.jpg" } }; },
    async transition(_id, next, patch) { status = next; transitions.push(next); if (patch?.script) script = patch.script; },
    async addAsset(_id, asset) { assets.push(asset.type); }, async log() {},
    async markProcessing() { orderStatus = "PROCESSING"; }, async markCompleted() { orderStatus = "COMPLETED"; }, async markFailed() { orderStatus = "FAILED"; }, async markResultSent() { resultSentAt = new Date(); }
  };
  const sender: ResultSender = { async sendVideo() { sends++; if (options.failSend) throw new Error("telegram unavailable"); }, async notifyAdmin() {} };
  const renderer = new FfmpegVideoRenderer(async (_command, args, cwd) => { await writeFile(join(cwd, args.at(-1)!), "fake mp4"); });
  const pipeline = new GenerationPipeline({ repo, storage, llm: new MockLlmProvider(), tts: new MockTtsProvider(), imageToVideo: new MockImageToVideoProvider(), renderer, sender, workDir: join(root, "work") });
  return { pipeline, state: () => ({ status, transitions, assets, orderStatus, sends, resultSentAt }) };
}

describe("generation pipeline", () => {
  it("enforces status transitions", () => { expect(() => assertTransition("QUEUED", "VIDEO_READY")).toThrow(); expect(() => assertTransition("QUEUED", "GENERATING_SCRIPT")).not.toThrow(); });
  it("runs BASIC_VIDEO and creates audio/video assets", async () => { const f = await fixture(); await f.pipeline.run("j1"); const s = f.state(); expect(s.status).toBe("DONE"); expect(s.orderStatus).toBe("COMPLETED"); expect(s.assets).toEqual(["GENERATED_AUDIO", "GENERATED_VIDEO"]); expect(s.transitions).toEqual(["QUEUED", "GENERATING_SCRIPT", "SCRIPT_READY", "GENERATING_VOICE", "VOICE_READY", "RENDERING_VIDEO", "VIDEO_READY", "SENDING_RESULT", "DONE"]); });
  it("marks failed jobs and orders", async () => { const f = await fixture({ failSend: true }); await expect(f.pipeline.run("j1")).rejects.toThrow("telegram unavailable"); expect(f.state().status).toBe("FAILED"); expect(f.state().orderStatus).toBe("FAILED"); });
  it("does not send a completed result twice on retry", async () => { const f = await fixture(); await f.pipeline.run("j1"); await f.pipeline.run("j1"); expect(f.state().sends).toBe(1); });
  it("keeps non-basic plans behind the mock animation provider", async () => { const f = await fixture({ plan: "PHOTO_ANIMATION" }); await f.pipeline.run("j1"); expect(f.state().status).toBe("DONE"); });
});
