import { randomUUID } from "node:crypto";
import { Bot, Context, InlineKeyboard, session, type SessionFlavor, type StorageAdapter } from "grammy";
import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { getConfig } from "@gift/config";
import { AssetType, GenerationStatus, OrderStatus, PaymentStatus, prisma, ProductPlan } from "@gift/db";
import { GENERATION_QUEUE, advanceOnboarding, initialOnboardingState, isCompleteGiftRequest, occasions, productPlans, recipientTypes, styles, validateGiftContent, type OnboardingState } from "@gift/shared";
import { createStorageProvider } from "@gift/storage";

interface SessionData { onboarding: OnboardingState; }
type BotContext = Context & SessionFlavor<SessionData>;

class RedisSessionStorage implements StorageAdapter<SessionData> {
  constructor(private readonly redis: Redis, private readonly prefix = "bot:session:") {}
  async read(key: string) { const value = await this.redis.get(this.prefix + key); return value ? JSON.parse(value) as SessionData : undefined; }
  async write(key: string, value: SessionData) { await this.redis.set(this.prefix + key, JSON.stringify(value), "EX", 60 * 60 * 24); }
  async delete(key: string) { await this.redis.del(this.prefix + key); }
}

const labels: Record<string, string> = {
  BASIC_VIDEO: "Базовое видео", PHOTO_ANIMATION: "Анимация фото", AI_MOVIE: "AI-фильм",
  mom: "Мама", girlfriend: "Девушка", boyfriend: "Парень", friend: "Друг", pet: "Питомец", colleague: "Коллега",
  birthday: "День рождения", anniversary: "Годовщина", gender_party: "Гендер-пати", apology: "Извинение", just_because: "Просто так", joke: "Шутка",
  emotional: "Душевный", funny: "Весёлый", cinematic: "Кинематографичный", cute_pet: "Милый", meme: "Мем"
};
const keyboard = (prefix: string, values: readonly string[]) => {
  const kb = new InlineKeyboard(); values.forEach((v, i) => { kb.text(labels[v] ?? v, `${prefix}:${v}`); if (i % 2 === 1) kb.row(); }); return kb;
};

export function createBot() {
  const config = getConfig();
  const redis = new Redis(config.REDIS_URL, { maxRetriesPerRequest: null });
  const queue = new Queue(GENERATION_QUEUE, { connection: { url: config.REDIS_URL } });
  const storage = createStorageProvider(config);
  const bot = new Bot<BotContext>(config.TELEGRAM_BOT_TOKEN);
  bot.use(session({ initial: () => ({ onboarding: initialOnboardingState() }), storage: new RedisSessionStorage(redis) }));

  bot.command("start", async ctx => {
    ctx.session.onboarding = initialOnboardingState();
    await ctx.reply("Создадим персональное видеопоздравление 🎬\nВыберите формат:", { reply_markup: keyboard("plan", productPlans) });
  });

  bot.callbackQuery(/^plan:(.+)$/, async ctx => { ctx.session.onboarding = advanceOnboarding(ctx.session.onboarding, ctx.match[1]!); await ctx.answerCallbackQuery(); await ctx.reply("Для кого подарок?", { reply_markup: keyboard("recipient", recipientTypes) }); });
  bot.callbackQuery(/^recipient:(.+)$/, async ctx => { ctx.session.onboarding = advanceOnboarding(ctx.session.onboarding, ctx.match[1]!); await ctx.answerCallbackQuery(); await ctx.reply("Какой повод?", { reply_markup: keyboard("occasion", occasions) }); });
  bot.callbackQuery(/^occasion:(.+)$/, async ctx => { ctx.session.onboarding = advanceOnboarding(ctx.session.onboarding, ctx.match[1]!); await ctx.answerCallbackQuery(); await ctx.reply("Выберите стиль:", { reply_markup: keyboard("style", styles) }); });
  bot.callbackQuery(/^style:(.+)$/, async ctx => { ctx.session.onboarding = advanceOnboarding(ctx.session.onboarding, ctx.match[1]!); await ctx.answerCallbackQuery(); await ctx.reply("Как зовут получателя?"); });

  bot.on("message:text", async ctx => {
    const state = ctx.session.onboarding;
    if (state.step !== "name" && state.step !== "facts") return;
    try {
      const next = advanceOnboarding(state, ctx.message.text);
      if (next.step === "facts") await ctx.reply("Напишите 2–3 факта о получателе — каждый с новой строки (или через ;).");
      else {
        const safety = validateGiftContent([next.data.recipientName ?? "", ...(next.data.facts ?? [])]);
        if (!safety.safe) { await ctx.reply(`${safety.reason} Пожалуйста, сформулируйте факты безопасно.`); return; }
        await ctx.reply("Теперь отправьте одно фото получателя.");
      }
      ctx.session.onboarding = next;
    } catch { await ctx.reply(state.step === "facts" ? "Нужно 2–3 коротких факта, каждый с новой строки." : "Введите имя длиной до 80 символов."); }
  });

  bot.on("message:photo", async ctx => {
    const state = ctx.session.onboarding;
    if (state.step !== "photo" || !isCompleteGiftRequest(state.data) || !ctx.from) { await ctx.reply("Сначала начните оформление командой /start."); return; }
    const request = state.data;
    const photo = ctx.message.photo.at(-1)!;
    const file = await ctx.api.getFile(photo.file_id);
    if (!file.file_path) throw new Error("Telegram did not return a photo path");
    const response = await fetch(`https://api.telegram.org/file/bot${config.TELEGRAM_BOT_TOKEN}/${file.file_path}`);
    if (!response.ok) throw new Error(`Photo download failed: ${response.status}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > 20 * 1024 * 1024) { await ctx.reply("Фото слишком большое. Максимум — 20 МБ."); return; }
    const orderId = randomUUID(); const jobId = randomUUID();
    const extension = file.file_path.split(".").pop()?.toLowerCase() === "png" ? "png" : "jpg";
    const stored = await storage.put({ key: `orders/${orderId}/input.${extension}`, data: bytes, mimeType: extension === "png" ? "image/png" : "image/jpeg" });
    await prisma.$transaction(async tx => {
      const profile = { username: ctx.from!.username ?? null, firstName: ctx.from!.first_name, lastName: ctx.from!.last_name ?? null, languageCode: ctx.from!.language_code ?? null };
      const user = await tx.user.upsert({ where: { telegramId: BigInt(ctx.from!.id) }, create: { telegramId: BigInt(ctx.from!.id), ...profile }, update: profile });
      await tx.order.create({ data: { id: orderId, userId: user.id, productPlan: request.productPlan as ProductPlan, recipientType: request.recipientType, occasion: request.occasion, style: request.style, recipientName: request.recipientName, facts: request.facts, telegramChatId: BigInt(ctx.chat.id), status: OrderStatus.QUEUED, paymentStatus: PaymentStatus.SIMULATED, assets: { create: { type: AssetType.UPLOADED_PHOTO, storageKey: stored.key, mimeType: extension === "png" ? "image/png" : "image/jpeg", sizeBytes: stored.sizeBytes, telegramFileId: photo.file_id } }, generationJobs: { create: { id: jobId, status: GenerationStatus.QUEUED } } } });
    });
    await queue.add("generate", { generationJobId: jobId, orderId }, { jobId, attempts: 3, backoff: { type: "exponential", delay: 3000 }, removeOnComplete: 100, removeOnFail: 500 });
    ctx.session.onboarding = { step: "complete", data: request };
    await ctx.reply("Заявка принята! Я пришлю готовое видео сюда. ✨");
    await bot.api.sendMessage(config.ADMIN_TELEGRAM_ID.toString(), `🆕 Создан заказ ${orderId}\nПлан: ${request.productPlan}`).catch(() => undefined);
  });

  bot.catch(error => console.error("Bot update failed", error.error));
  return { bot, close: async () => { await queue.close(); await redis.quit(); } };
}

if (process.env.NODE_ENV !== "test") {
  const app = createBot();
  process.once("SIGINT", async () => { await app.bot.stop(); await app.close(); });
  process.once("SIGTERM", async () => { await app.bot.stop(); await app.close(); });
  app.bot.start({ onStart: info => console.log(`Bot @${info.username} started`) });
}
