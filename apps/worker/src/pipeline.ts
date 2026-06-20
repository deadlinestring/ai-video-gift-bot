import { mkdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { GiftRequest, GenerationStatusValue, ImageToVideoProvider, LlmProvider, LlmUsageMetadata, StorageProvider, TtsProvider, TtsUsageMetadata } from "@gift/shared";
import { FfmpegVideoRenderer } from "@gift/video";

export interface PipelineOrder extends GiftRequest { id: string; telegramChatId: bigint; paymentStatus: string; resultSentAt: Date | null; inputPhotoKey: string; existingAudio?: { storageKey: string; mimeType: string; sizeBytes: number | null }; }
export interface ProviderLogEntry extends Partial<LlmUsageMetadata & TtsUsageMetadata> { providerType: string; providerName: string; operation: string; success: boolean; durationMs: number; errorMessage?: string; }
export interface PipelineRepository {
  load(jobId: string): Promise<{ status: GenerationStatusValue; script: string | null; order: PipelineOrder }>;
  transition(jobId: string, status: GenerationStatusValue, patch?: { script?: string; errorMessage?: string }): Promise<void>;
  addAsset(orderId: string, asset: { type: "GENERATED_AUDIO" | "GENERATED_VIDEO"; storageKey: string; mimeType: string; sizeBytes: number }): Promise<void>;
  log(orderId: string, entry: ProviderLogEntry): Promise<void>;
  markProcessing(orderId: string): Promise<void>;
  markCompleted(orderId: string): Promise<void>;
  markFailed(orderId: string): Promise<void>;
  markResultSent(orderId: string): Promise<void>;
}
export interface ResultSender { sendVideo(chatId: bigint, path: string, caption: string): Promise<void>; notifyAdmin(message: string): Promise<void>; }

const allowed: Record<GenerationStatusValue, GenerationStatusValue[]> = {
  QUEUED: ["GENERATING_SCRIPT", "FAILED"], GENERATING_SCRIPT: ["SCRIPT_READY", "FAILED"], SCRIPT_READY: ["GENERATING_VOICE", "FAILED"], GENERATING_VOICE: ["VOICE_READY", "FAILED"], VOICE_READY: ["RENDERING_VIDEO", "FAILED"], RENDERING_VIDEO: ["VIDEO_READY", "FAILED"], VIDEO_READY: ["SENDING_RESULT", "FAILED"], SENDING_RESULT: ["DONE", "FAILED"], DONE: [], FAILED: []
};
export function assertTransition(from: GenerationStatusValue, to: GenerationStatusValue) { if (!allowed[from].includes(to)) throw new Error(`Invalid generation transition: ${from} -> ${to}`); }

export interface PipelineDependencies { repo: PipelineRepository; storage: StorageProvider; llm: LlmProvider; tts: TtsProvider; imageToVideo: ImageToVideoProvider; renderer: FfmpegVideoRenderer; sender: ResultSender; workDir: string; }
export class GenerationPipeline {
  constructor(private readonly d: PipelineDependencies) {}
  private async transition(jobId: string, from: GenerationStatusValue, to: GenerationStatusValue, patch?: { script?: string; errorMessage?: string }) { assertTransition(from, to); await this.d.repo.transition(jobId, to, patch); }
  async run(jobId: string): Promise<void> {
    let loaded = await this.d.repo.load(jobId);
    if (loaded.status === "DONE") return;
    if (loaded.status !== "QUEUED") throw new Error(`Job ${jobId} cannot resume from ${loaded.status}`);
    const { order } = loaded;
    if (!["CONFIRMED", "SIMULATED", "NOT_REQUIRED"].includes(order.paymentStatus)) throw new Error("Generation is blocked until payment is confirmed");
    const dir = join(this.d.workDir, order.id); await mkdir(dir, { recursive: true });
    try {
      await this.d.repo.markProcessing(order.id);
      await this.transition(jobId, "QUEUED", "GENERATING_SCRIPT");
      const t0 = Date.now(); let llmUsage: LlmUsageMetadata | undefined; let script: string;
      try {
        script = await this.d.llm.generateGreeting(order, { onUsage: usage => { llmUsage = usage; } });
        await this.d.repo.log(order.id, { providerType: "LLM", providerName: this.d.llm.name, operation: "generateGreeting", success: true, durationMs: Date.now() - t0, ...llmUsage });
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        await this.d.repo.log(order.id, { providerType: "LLM", providerName: this.d.llm.name, operation: "generateGreeting", success: false, durationMs: Date.now() - t0, errorMessage, ...llmUsage });
        throw error;
      }
      await this.transition(jobId, "GENERATING_SCRIPT", "SCRIPT_READY", { script });
      await this.transition(jobId, "SCRIPT_READY", "GENERATING_VOICE");
      let audioPath: string;
      if (order.existingAudio && await this.d.storage.exists(order.existingAudio.storageKey)) audioPath = await this.d.storage.resolve(order.existingAudio.storageKey);
      else {
        const t1 = Date.now(); let ttsUsage: TtsUsageMetadata | undefined;
        try {
          const generated = await this.d.tts.synthesize(script, dir, { style: order.style, storage: this.d.storage, storageKey: `orders/${order.id}/voice`, onUsage: usage => { ttsUsage = usage; } });
          audioPath = generated.path;
          let storageKey = generated.storageKey; let sizeBytes = generated.sizeBytes;
          if (!storageKey) { const stored = await this.d.storage.put({ key: `orders/${order.id}/voice.${generated.mimeType === "audio/mpeg" ? "mp3" : "wav"}`, data: await readFile(generated.path), mimeType: generated.mimeType }); storageKey = stored.key; sizeBytes = stored.sizeBytes; }
          await this.d.repo.addAsset(order.id, { type: "GENERATED_AUDIO", storageKey, mimeType: generated.mimeType, sizeBytes });
          await this.d.repo.log(order.id, { providerType: "TTS", providerName: this.d.tts.name, operation: "synthesize", success: true, durationMs: Date.now() - t1, ...ttsUsage });
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : String(error);
          await this.d.repo.log(order.id, { providerType: "TTS", providerName: this.d.tts.name, operation: "synthesize", success: false, durationMs: Date.now() - t1, errorMessage, ...ttsUsage });
          throw error;
        }
      }
      await this.transition(jobId, "GENERATING_VOICE", "VOICE_READY");
      await this.transition(jobId, "VOICE_READY", "RENDERING_VIDEO");
      const photoPath = await this.d.storage.resolve(order.inputPhotoKey);
      if (order.productPlan !== "BASIC_VIDEO") {
        const t2 = Date.now(); await this.d.imageToVideo.animate(photoPath, script, dir);
        await this.d.repo.log(order.id, { providerType: "IMAGE_TO_VIDEO", providerName: this.d.imageToVideo.name, operation: "animate", success: true, durationMs: Date.now() - t2 });
      }
      const localVideo = join(dir, "result.mp4");
      await this.d.renderer.renderBasic({ photoPath, audioPath, script, outputPath: localVideo });
      const video = await this.d.storage.put({ key: `orders/${order.id}/result.mp4`, data: await readFile(localVideo), mimeType: "video/mp4" });
      await this.d.repo.addAsset(order.id, { type: "GENERATED_VIDEO", storageKey: video.key, mimeType: "video/mp4", sizeBytes: (await stat(localVideo)).size });
      await this.transition(jobId, "RENDERING_VIDEO", "VIDEO_READY");
      await this.transition(jobId, "VIDEO_READY", "SENDING_RESULT");
      if (!order.resultSentAt) { await this.d.sender.sendVideo(order.telegramChatId, video.path, "Ваше видео готово! 🎬"); await this.d.repo.markResultSent(order.id); }
      await this.transition(jobId, "SENDING_RESULT", "DONE");
      await this.d.repo.markCompleted(order.id);
      await this.d.sender.notifyAdmin(`✅ Заказ ${order.id} завершён`).catch(() => undefined);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const current = await this.d.repo.load(jobId);
      if (current.status !== "FAILED" && current.status !== "DONE") await this.d.repo.transition(jobId, "FAILED", { errorMessage: message });
      await this.d.repo.markFailed(order.id);
      await this.d.sender.notifyAdmin(`❌ Заказ ${order.id} завершился ошибкой: ${message}`).catch(() => undefined);
      throw error;
    }
  }
}
