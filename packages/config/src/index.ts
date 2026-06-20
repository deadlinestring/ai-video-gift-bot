import "dotenv/config";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),
  TELEGRAM_BOT_TOKEN: z.string().min(10),
  ADMIN_TELEGRAM_ID: z.coerce.bigint().positive(),
  STORAGE_PROVIDER: z.literal("local").default("local"),
  LOCAL_STORAGE_DIR: z.string().min(1).default("./storage"),
  LLM_PROVIDER: z.literal("mock").default("mock"),
  TTS_PROVIDER: z.literal("mock").default("mock"),
  IMAGE_PROVIDER: z.literal("mock").default("mock"),
  IMAGE_TO_VIDEO_PROVIDER: z.literal("mock").default("mock"),
  PAYMENT_PROVIDER: z.literal("mock").default("mock")
});
export type AppConfig = z.infer<typeof schema>;
export const parseConfig = (env: NodeJS.ProcessEnv): AppConfig => schema.parse(env);
let cached: AppConfig | undefined;
export const getConfig = (): AppConfig => cached ??= parseConfig(process.env);
