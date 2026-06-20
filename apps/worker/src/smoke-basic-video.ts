import "dotenv/config";
import { randomInt, randomUUID } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, extname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createAiProviders } from "@gift/ai";
import { parseSmokeConfig, type SmokeConfig } from "@gift/config";
import { AssetType, GenerationStatus, OrderStatus, PaymentStatus, prisma, ProductPlan, type Prisma } from "@gift/db";
import type { GenerationStatusValue } from "@gift/shared";
import { createStorageProvider } from "@gift/storage";
import { FfmpegVideoRenderer } from "@gift/video";
import { GenerationPipeline, type PipelineRepository, type ResultSender } from "./pipeline.js";
import { toProviderUsageCreateData } from "./provider-usage.js";

const placeholderPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");

export interface SmokePhoto { path: string; mimeType: "image/jpeg" | "image/png"; extension: "jpg" | "png"; placeholder: boolean; }
export async function resolveSmokePhoto(photoPath: string | undefined, outputDir: string): Promise<SmokePhoto> {
  if (photoPath) {
    const path = resolve(photoPath); let info;
    try { info = await stat(path); } catch { throw new Error(`SMOKE_PHOTO_PATH does not exist: ${path}`); }
    if (!info.isFile()) throw new Error(`SMOKE_PHOTO_PATH is not a file: ${path}`);
    const extension = extname(path).toLowerCase();
    if (![".jpg", ".jpeg", ".png"].includes(extension)) throw new Error("SMOKE_PHOTO_PATH must be a JPG or PNG image");
    return { path, mimeType: extension === ".png" ? "image/png" : "image/jpeg", extension: extension === ".png" ? "png" : "jpg", placeholder: false };
  }
  const path = join(resolve(outputDir), "input", "placeholder.png");
  await mkdir(dirname(path), { recursive: true }); await writeFile(path, placeholderPng);
  return { path, mimeType: "image/png", extension: "png", placeholder: true };
}

interface SmokeTransaction {
  user: { upsert(args: Record<string, unknown>): Promise<{ id: string }> };
  order: { create(args: Record<string, unknown>): Promise<unknown> };
}
export interface SmokeDatabase { $transaction<T>(callback: (transaction: SmokeTransaction) => Promise<T>): Promise<T>; }
export interface SmokeRecordInput { photoKey: string; photoMimeType: string; photoSizeBytes: number; telegramChatId: bigint; }
export interface SmokeRecords { userId: string; orderId: string; generationJobId: string; }
export async function createSmokeRecords(database: SmokeDatabase, input: SmokeRecordInput): Promise<SmokeRecords> {
  const orderId = randomUUID(); const generationJobId = randomUUID();
  const smokeTelegramId = -BigInt(Date.now() * 1000 + randomInt(1000));
  return database.$transaction(async transaction => {
    const user = await transaction.user.upsert({ where: { telegramId: smokeTelegramId }, create: { telegramId: smokeTelegramId, username: `local_smoke_${orderId.slice(0, 8)}`, firstName: "Local BASIC_VIDEO Smoke Test", languageCode: "ru" }, update: {} });
    await transaction.order.create({ data: { id: orderId, userId: user.id, productPlan: ProductPlan.BASIC_VIDEO, recipientType: "friend", occasion: "birthday", style: "emotional", recipientName: "Тестовый получатель", facts: ["любит добрые сюрпризы", "ценит тёплые воспоминания"], telegramChatId: input.telegramChatId, status: OrderStatus.QUEUED, paymentStatus: PaymentStatus.SIMULATED, assets: { create: { type: AssetType.UPLOADED_PHOTO, storageKey: input.photoKey, mimeType: input.photoMimeType, sizeBytes: input.photoSizeBytes } }, generationJobs: { create: { id: generationJobId, status: GenerationStatus.QUEUED } } } });
    return { userId: user.id, orderId, generationJobId };
  });
}

export interface SmokeTelegramClient { sendVideo(chatId: bigint, path: string, caption: string): Promise<void>; notifyAdmin(message: string): Promise<void>; }
export function createSmokeSender(config: Pick<SmokeConfig, "SMOKE_SEND_TELEGRAM_RESULT" | "SMOKE_NOTIFY_ADMIN">, client?: SmokeTelegramClient): ResultSender {
  return {
    async sendVideo(chatId, path, caption) { if (config.SMOKE_SEND_TELEGRAM_RESULT) { if (!client) throw new Error("Smoke Telegram client is not configured"); await client.sendVideo(chatId, path, caption); } },
    async notifyAdmin(message) { if (config.SMOKE_NOTIFY_ADMIN) { if (!client) throw new Error("Smoke Telegram client is not configured"); await client.notifyAdmin(message); } }
  };
}

class SmokePipelineRepository implements PipelineRepository {
  constructor(private readonly db: typeof prisma) {}
  async load(jobId: string) {
    const job = await this.db.generationJob.findUniqueOrThrow({ where: { id: jobId }, include: { order: { include: { assets: true } } } });
    const photo = job.order.assets.find(asset => asset.type === AssetType.UPLOADED_PHOTO); if (!photo) throw new Error("Smoke photo asset is missing");
    const audio = job.order.assets.find(asset => asset.type === AssetType.GENERATED_AUDIO);
    return { status: job.status as GenerationStatusValue, script: job.script, order: { id: job.order.id, productPlan: job.order.productPlan, recipientType: job.order.recipientType as never, occasion: job.order.occasion as never, style: job.order.style as never, recipientName: job.order.recipientName, facts: job.order.facts, telegramChatId: job.order.telegramChatId, paymentStatus: job.order.paymentStatus, resultSentAt: job.order.resultSentAt, inputPhotoKey: photo.storageKey, ...(audio ? { existingAudio: { storageKey: audio.storageKey, mimeType: audio.mimeType, sizeBytes: audio.sizeBytes } } : {}) } };
  }
  async transition(jobId: string, status: GenerationStatusValue, patch?: { script?: string; errorMessage?: string }) { await this.db.generationJob.update({ where: { id: jobId }, data: { status: status as GenerationStatus, ...(status === "GENERATING_SCRIPT" ? { attempts: { increment: 1 }, startedAt: new Date() } : {}), ...(status === "DONE" ? { completedAt: new Date() } : {}), ...(patch?.script !== undefined ? { script: patch.script } : {}), ...(patch?.errorMessage !== undefined ? { errorMessage: patch.errorMessage } : {}) } }); }
  async addAsset(orderId: string, asset: { type: "GENERATED_AUDIO" | "GENERATED_VIDEO"; storageKey: string; mimeType: string; sizeBytes: number }) { await this.db.asset.upsert({ where: { id: `${orderId}:${asset.type}` }, create: { id: `${orderId}:${asset.type}`, orderId, type: asset.type as AssetType, storageKey: asset.storageKey, mimeType: asset.mimeType, sizeBytes: asset.sizeBytes }, update: { storageKey: asset.storageKey, mimeType: asset.mimeType, sizeBytes: asset.sizeBytes } }); }
  async log(orderId: string, entry: Parameters<PipelineRepository["log"]>[1]) { await this.db.providerUsageLog.create({ data: toProviderUsageCreateData(orderId, entry) as Prisma.ProviderUsageLogUncheckedCreateInput }); }
  async markProcessing(orderId: string) { await this.db.order.update({ where: { id: orderId }, data: { status: OrderStatus.PROCESSING } }); }
  async markCompleted(orderId: string) { await this.db.order.update({ where: { id: orderId }, data: { status: OrderStatus.COMPLETED } }); }
  async markFailed(orderId: string) { await this.db.order.update({ where: { id: orderId }, data: { status: OrderStatus.FAILED } }); }
  async markResultSent(orderId: string) { await this.db.order.update({ where: { id: orderId }, data: { resultSentAt: new Date() } }); }
}

async function telegramClient(config: SmokeConfig): Promise<SmokeTelegramClient | undefined> {
  if (!config.SMOKE_SEND_TELEGRAM_RESULT && !config.SMOKE_NOTIFY_ADMIN) return undefined;
  const { Bot, InputFile } = await import("grammy"); const bot = new Bot(config.TELEGRAM_BOT_TOKEN!); const adminId = config.ADMIN_TELEGRAM_ID!;
  return { async sendVideo(chatId, path, caption) { await bot.api.sendVideo(chatId.toString(), new InputFile(path), { caption }); }, async notifyAdmin(message) { await bot.api.sendMessage(adminId.toString(), message); } };
}

export async function runBasicVideoSmoke(env: NodeJS.ProcessEnv = process.env): Promise<SmokeRecords> {
  const config = parseSmokeConfig(env); const outputDir = resolve(config.SMOKE_OUTPUT_DIR);
  const storage = createStorageProvider({ STORAGE_PROVIDER: config.STORAGE_PROVIDER, LOCAL_STORAGE_DIR: outputDir });
  const photo = await resolveSmokePhoto(config.SMOKE_PHOTO_PATH, outputDir);
  const photoObject = await storage.put({ key: `input/${Date.now()}.${photo.extension}`, data: await readFile(photo.path), mimeType: photo.mimeType });
  const chatId = config.ADMIN_TELEGRAM_ID ?? -1n;
  const records = await createSmokeRecords(prisma as unknown as SmokeDatabase, { photoKey: photoObject.key, photoMimeType: photo.mimeType, photoSizeBytes: photoObject.sizeBytes, telegramChatId: chatId });
  const providers = createAiProviders(config); const sender = createSmokeSender(config, await telegramClient(config));
  const pipeline = new GenerationPipeline({ repo: new SmokePipelineRepository(prisma), storage, ...providers, renderer: new FfmpegVideoRenderer(), sender, workDir: join(outputDir, "work") });
  await pipeline.run(records.generationJobId);
  const [job, audio, video, usages] = await Promise.all([
    prisma.generationJob.findUniqueOrThrow({ where: { id: records.generationJobId } }),
    prisma.asset.findFirst({ where: { orderId: records.orderId, type: AssetType.GENERATED_AUDIO } }),
    prisma.asset.findFirst({ where: { orderId: records.orderId, type: AssetType.GENERATED_VIDEO } }),
    prisma.providerUsageLog.findMany({ where: { orderId: records.orderId }, select: { id: true } })
  ]);
  console.log(`created user id: ${records.userId}`); console.log(`created order id: ${records.orderId}`); console.log(`generation job id: ${records.generationJobId}`);
  console.log(`generated script: ${job.script ?? ""}`); console.log(`audio asset path: ${audio ? await storage.resolve(audio.storageKey) : "not created"}`); console.log(`final video path: ${video ? await storage.resolve(video.storageKey) : "not created"}`); console.log(`provider usage ids: ${usages.map(item => item.id).join(", ") || "none"}`);
  return records;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) runBasicVideoSmoke().catch(error => { console.error(`BASIC_VIDEO smoke test failed: ${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1; }).finally(() => prisma.$disconnect());
