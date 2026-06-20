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

const envBoolean = z.preprocess(value => typeof value === "string" ? value.toLowerCase() === "true" : value, z.boolean());
const smokeSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().url(),
  STORAGE_PROVIDER: z.literal("local").default("local"),
  LOCAL_STORAGE_DIR: z.string().min(1).default("./storage"),
  LLM_PROVIDER: z.enum(["mock", "proxyapi"]).default("mock"),
  LLM_BASE_URL: z.string().url().optional(), LLM_API_KEY: z.string().min(1).optional(), LLM_MODEL: z.string().min(1).optional(), LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(30_000),
  TTS_PROVIDER: z.enum(["mock", "genapi"]).default("mock"),
  TTS_BASE_URL: z.string().url().optional(), TTS_API_KEY: z.string().min(1).optional(), TTS_MODEL: z.string().min(1).optional(), TTS_VOICE_ID: z.string().min(1).optional(),
  TTS_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000), TTS_POLL_INTERVAL_MS: z.coerce.number().int().nonnegative().default(3_000), TTS_MAX_POLL_ATTEMPTS: z.coerce.number().int().positive().default(40),
  IMAGE_PROVIDER: z.literal("mock").default("mock"), IMAGE_TO_VIDEO_PROVIDER: z.literal("mock").default("mock"),
  RUN_PAID_SMOKE_TEST: envBoolean.default(false),
  SMOKE_PHOTO_PATH: z.string().min(1).optional(),
  SMOKE_OUTPUT_DIR: z.string().min(1).default("storage/smoke-results"),
  SMOKE_SEND_TELEGRAM_RESULT: envBoolean.default(false),
  SMOKE_NOTIFY_ADMIN: envBoolean.default(false),
  TELEGRAM_BOT_TOKEN: z.string().min(10).optional(),
  ADMIN_TELEGRAM_ID: z.coerce.bigint().positive().optional()
}).superRefine((value, context) => {
  if (value.LLM_PROVIDER === "proxyapi") for (const key of ["LLM_BASE_URL", "LLM_API_KEY", "LLM_MODEL"] as const) if (!value[key]) context.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: `${key} is required for ProxyAPI` });
  if (value.TTS_PROVIDER === "genapi") for (const key of ["TTS_BASE_URL", "TTS_API_KEY", "TTS_MODEL", "TTS_VOICE_ID"] as const) if (!value[key]) context.addIssue({ code: z.ZodIssueCode.custom, path: [key], message: `${key} is required for GenAPI` });
  if ((value.SMOKE_SEND_TELEGRAM_RESULT || value.SMOKE_NOTIFY_ADMIN) && !value.TELEGRAM_BOT_TOKEN) context.addIssue({ code: z.ZodIssueCode.custom, path: ["TELEGRAM_BOT_TOKEN"], message: "Telegram token is required only when smoke Telegram actions are enabled" });
  if ((value.SMOKE_SEND_TELEGRAM_RESULT || value.SMOKE_NOTIFY_ADMIN) && !value.ADMIN_TELEGRAM_ID) context.addIssue({ code: z.ZodIssueCode.custom, path: ["ADMIN_TELEGRAM_ID"], message: "Admin ID is required when smoke Telegram actions are enabled" });
});
export type SmokeConfig = z.infer<typeof smokeSchema>;
export function parseSmokeConfig(env: NodeJS.ProcessEnv): SmokeConfig {
  const paidAllowed = env.RUN_PAID_SMOKE_TEST?.toLowerCase() === "true";
  if (!paidAllowed && (env.LLM_PROVIDER === "proxyapi" || env.TTS_PROVIDER === "genapi")) throw new Error("Paid smoke providers are disabled. Set RUN_PAID_SMOKE_TEST=true to allow ProxyAPI or GenAPI calls.");
  const config = smokeSchema.parse(env);
  return config;
}
