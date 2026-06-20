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
  LLM_PROVIDER: z.enum(["mock", "proxyapi"]).default("mock"),
  LLM_BASE_URL: z.string().url().optional(),
  LLM_API_KEY: z.string().min(1).optional(),
  LLM_MODEL: z.string().min(1).optional(),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().max(120_000).default(30_000),
  TTS_PROVIDER: z.enum(["mock", "genapi"]).default("mock"),
  TTS_API_KEY: z.string().min(1).optional(),
  TTS_MODEL: z.string().min(1).optional(),
  TTS_VOICE_ID: z.string().min(1).optional(),
  TTS_BASE_URL: z.string().url().optional(),
  TTS_TIMEOUT_MS: z.coerce.number().int().positive().max(600_000).default(120_000),
  TTS_POLL_INTERVAL_MS: z.coerce.number().int().nonnegative().max(60_000).default(3_000),
  TTS_MAX_POLL_ATTEMPTS: z.coerce.number().int().positive().max(1_000).default(40),
  IMAGE_PROVIDER: z.literal("mock").default("mock"),
  IMAGE_TO_VIDEO_PROVIDER: z.literal("mock").default("mock"),
  PAYMENT_PROVIDER: z.literal("mock").default("mock")
}).superRefine((value, context) => {
  if (value.LLM_PROVIDER !== "proxyapi") return;
  for (const key of ["LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL"] as const) {
    if (!value[key]) context.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: `${key} is required when LLM_PROVIDER=proxyapi` });
  }
}).superRefine((value, context) => {
  if (value.TTS_PROVIDER !== "genapi") return;
  for (const key of ["TTS_API_KEY", "TTS_MODEL", "TTS_VOICE_ID", "TTS_BASE_URL"] as const) {
    if (!value[key]) context.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: `${key} is required when TTS_PROVIDER=genapi` });
  }
});
export type AppConfig = z.infer<typeof schema>;
export const parseConfig = (env: NodeJS.ProcessEnv): AppConfig => schema.parse(env);
let cached: AppConfig | undefined;
export const getConfig = (): AppConfig => cached ??= parseConfig(process.env);
