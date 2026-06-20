import { Bot, InputFile } from "grammy";
import { Worker } from "bullmq";
import { createAiProviders } from "@gift/ai";
import { getConfig } from "@gift/config";
import { AssetType, GenerationStatus, OrderStatus, prisma, type Prisma } from "@gift/db";
import { GENERATION_QUEUE, type GenerationQueuePayload, type GenerationStatusValue } from "@gift/shared";
import { createStorageProvider } from "@gift/storage";
import { FfmpegVideoRenderer } from "@gift/video";
import { GenerationPipeline, type PipelineRepository } from "./pipeline.js";
import { toProviderUsageCreateData } from "./provider-usage.js";

const config = getConfig();
const providers = createAiProviders(config);
const storage = createStorageProvider(config);
const telegram = new Bot(config.TELEGRAM_BOT_TOKEN);

const repo: PipelineRepository = {
  async load(jobId) {
    const job = await prisma.generationJob.findUniqueOrThrow({ where: { id: jobId }, include: { order: { include: { assets: { where: { type: { in: [AssetType.UPLOADED_PHOTO, AssetType.GENERATED_AUDIO] } } } } } } });
    const photo = job.order.assets.find(asset => asset.type === AssetType.UPLOADED_PHOTO); if (!photo) throw new Error("Uploaded photo asset is missing");
    const audio = job.order.assets.find(asset => asset.type === AssetType.GENERATED_AUDIO);
    return { status: job.status as GenerationStatusValue, script: job.script, order: { id: job.order.id, productPlan: job.order.productPlan, recipientType: job.order.recipientType as never, occasion: job.order.occasion as never, style: job.order.style as never, recipientName: job.order.recipientName, facts: job.order.facts, telegramChatId: job.order.telegramChatId, paymentStatus: job.order.paymentStatus, resultSentAt: job.order.resultSentAt, inputPhotoKey: photo.storageKey, ...(audio ? { existingAudio: { storageKey: audio.storageKey, mimeType: audio.mimeType, sizeBytes: audio.sizeBytes } } : {}) } };
  },
  async transition(jobId, status, patch) {
    const data: Prisma.GenerationJobUpdateInput = { status: status as GenerationStatus, ...(status === "GENERATING_SCRIPT" ? { attempts: { increment: 1 } } : {}) };
    if (status === "GENERATING_SCRIPT") data.startedAt = new Date();
    if (status === "DONE") data.completedAt = new Date();
    if (patch?.script !== undefined) data.script = patch.script;
    if (patch?.errorMessage !== undefined) data.errorMessage = patch.errorMessage;
    await prisma.generationJob.update({ where: { id: jobId }, data });
  },
  async addAsset(orderId, asset) { await prisma.asset.upsert({ where: { id: `${orderId}:${asset.type}` }, create: { id: `${orderId}:${asset.type}`, orderId, type: asset.type as AssetType, storageKey: asset.storageKey, mimeType: asset.mimeType, sizeBytes: asset.sizeBytes }, update: { storageKey: asset.storageKey, mimeType: asset.mimeType, sizeBytes: asset.sizeBytes } }); },
  async log(orderId, entry) { await prisma.providerUsageLog.create({ data: toProviderUsageCreateData(orderId, entry) as Prisma.ProviderUsageLogUncheckedCreateInput }); },
  async markProcessing(orderId) { await prisma.order.update({ where: { id: orderId }, data: { status: OrderStatus.PROCESSING } }); },
  async markCompleted(orderId) { await prisma.order.update({ where: { id: orderId }, data: { status: OrderStatus.COMPLETED } }); },
  async markFailed(orderId) { await prisma.order.update({ where: { id: orderId }, data: { status: OrderStatus.FAILED } }); },
  async markResultSent(orderId) { await prisma.order.update({ where: { id: orderId }, data: { resultSentAt: new Date() } }); }
};

const pipeline = new GenerationPipeline({ repo, storage, ...providers, renderer: new FfmpegVideoRenderer(), sender: {
  async sendVideo(chatId, path, caption) { await telegram.api.sendVideo(chatId.toString(), new InputFile(path), { caption }); },
  async notifyAdmin(message) { await telegram.api.sendMessage(config.ADMIN_TELEGRAM_ID.toString(), message); }
}, workDir: `${config.LOCAL_STORAGE_DIR}/work` });

const worker = new Worker<GenerationQueuePayload>(GENERATION_QUEUE, async job => {
  if (job.attemptsMade > 0) {
    const failed = await prisma.generationJob.findUnique({ where: { id: job.data.generationJobId }, select: { status: true, orderId: true } });
    if (failed?.status === GenerationStatus.FAILED) {
      await prisma.$transaction([
        prisma.generationJob.update({ where: { id: job.data.generationJobId }, data: { status: GenerationStatus.QUEUED, errorMessage: null } }),
        prisma.order.update({ where: { id: failed.orderId }, data: { status: OrderStatus.QUEUED } })
      ]);
    }
  }
  await pipeline.run(job.data.generationJobId);
}, { connection: { url: config.REDIS_URL }, concurrency: 2 });
worker.on("completed", job => console.log(`Generation job ${job.id} completed`));
worker.on("failed", (job, error) => console.error(`Generation job ${job?.id ?? "unknown"} failed`, error));
console.log("Generation worker started");
async function shutdown() { await worker.close(); await prisma.$disconnect(); }
process.once("SIGINT", shutdown); process.once("SIGTERM", shutdown);
