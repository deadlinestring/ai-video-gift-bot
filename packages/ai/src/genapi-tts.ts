import { extname } from "node:path";
import { validateGiftContent, type GiftRequest, type StorageProvider, type TtsProvider, type TtsSynthesisOptions, type TtsSynthesisResult, type TtsUsageMetadata } from "@gift/shared";

export interface GenApiTtsConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  defaultVoiceId: string;
  timeoutMs: number;
  pollIntervalMs: number;
  maxPollAttempts: number;
  voiceByStyle?: Partial<Record<GiftRequest["style"], string>>;
}
interface GenApiTaskResponse {
  request_id?: string | number;
  id?: string | number;
  status?: string;
  error?: string | { message?: string };
  cost?: number;
  result?: string[];
  output?: string | string[];
  full_response?: Array<{ url?: string }>;
}
export type Sleep = (milliseconds: number) => Promise<void>;
const defaultSleep: Sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

export class GenApiTtsError extends Error {
  constructor(message: string, readonly status?: number) { super(message); this.name = "GenApiTtsError"; }
}

export function selectVoiceForStyle(style: GiftRequest["style"] | undefined, defaultVoiceId: string, mapping: Partial<Record<GiftRequest["style"], string>> = {}): string {
  return (style && mapping[style]) || defaultVoiceId;
}

function taskIdFrom(body: GenApiTaskResponse): string | undefined {
  const value = body.request_id ?? body.id;
  return value === undefined ? undefined : String(value);
}
function errorText(error: GenApiTaskResponse["error"]): string | undefined { return typeof error === "string" ? error : error?.message; }
function resultUrl(body: GenApiTaskResponse): string | undefined {
  const output = Array.isArray(body.output) ? body.output[0] : body.output;
  return body.result?.[0] ?? output ?? body.full_response?.find(item => item.url)?.url;
}
function audioType(response: Response, url: string): { mimeType: "audio/mpeg" | "audio/wav"; extension: "mp3" | "wav" } {
  const contentType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (contentType === "audio/wav" || contentType === "audio/x-wav" || extname(new URL(url).pathname).toLowerCase() === ".wav") return { mimeType: "audio/wav", extension: "wav" };
  return { mimeType: "audio/mpeg", extension: "mp3" };
}

export class GenApiTtsProvider implements TtsProvider {
  readonly name = "genapi";
  constructor(private readonly config: GenApiTtsConfig, private readonly http: typeof fetch = fetch, private readonly sleep: Sleep = defaultSleep) {}

  async synthesize(text: string, _outputDir: string, options?: TtsSynthesisOptions): Promise<TtsSynthesisResult> {
    const safety = validateGiftContent([text]);
    if (!safety.safe) throw new GenApiTtsError(safety.reason ?? "Unsafe TTS request");
    if (!options?.storage || !options.storageKey) throw new GenApiTtsError("GenAPI TTS requires storage and a storage key");
    const storage: StorageProvider = options.storage;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
    let taskId: string | undefined;
    let lastBody: GenApiTaskResponse | undefined;
    const report = () => options.onUsage?.({ model: this.config.model, ...(taskId ? { requestId: taskId } : {}), estimatedCostRub: lastBody?.cost ?? null });
    try {
      const created = await this.jsonRequest(`${this.baseUrl()}/api/v1/networks/${encodeURIComponent(this.config.model)}`, {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify({ text, voice: selectVoiceForStyle(options.style, this.config.defaultVoiceId, this.config.voiceByStyle), is_sync: false }),
        signal: controller.signal
      });
      lastBody = created.body; taskId = taskIdFrom(created.body);
      if (!created.response.ok) throw new GenApiTtsError(`GenAPI task creation failed (${created.response.status}): ${errorText(created.body.error) ?? created.response.statusText}`, created.response.status);
      if (!taskId) throw new GenApiTtsError("GenAPI returned a malformed task response without request_id");
      if (["error", "failed", "failure"].includes(created.body.status?.toLowerCase() ?? "")) throw new GenApiTtsError(`GenAPI task ${taskId} failed during creation: ${errorText(created.body.error) ?? "provider returned an error status"}`);

      for (let attempt = 0; attempt < this.config.maxPollAttempts; attempt++) {
        if (attempt > 0 || this.config.pollIntervalMs > 0) await this.sleep(this.config.pollIntervalMs);
        const polled = await this.jsonRequest(`${this.baseUrl()}/api/v1/request/get/${encodeURIComponent(taskId)}`, { headers: this.headers(), signal: controller.signal });
        lastBody = polled.body;
        if (!polled.response.ok) throw new GenApiTtsError(`GenAPI polling failed (${polled.response.status}): ${errorText(polled.body.error) ?? polled.response.statusText}`, polled.response.status);
        const status = polled.body.status?.toLowerCase();
        if (status === "error" || status === "failed" || status === "failure") throw new GenApiTtsError(`GenAPI task ${taskId} failed: ${errorText(polled.body.error) ?? "provider returned an error status"}`);
        if (status === "success" || status === "completed" || status === "done") {
          const url = resultUrl(polled.body);
          if (!url) throw new GenApiTtsError(`GenAPI task ${taskId} completed without an audio URL`);
          const parsed = new URL(url);
          if (parsed.protocol !== "https:" && parsed.protocol !== "http:") throw new GenApiTtsError("GenAPI returned an unsupported audio URL");
          const audioResponse = await this.http(url, { signal: controller.signal });
          if (!audioResponse.ok) throw new GenApiTtsError(`GenAPI audio download failed (${audioResponse.status})`, audioResponse.status);
          const type = audioType(audioResponse, url);
          const stored = await storage.put({ key: `${options.storageKey}.${type.extension}`, data: new Uint8Array(await audioResponse.arrayBuffer()), mimeType: type.mimeType });
          report();
          return { path: stored.path, storageKey: stored.key, mimeType: type.mimeType, sizeBytes: stored.sizeBytes };
        }
        if (!status || !["starting", "processing", "pending", "queued"].includes(status)) throw new GenApiTtsError(`GenAPI task ${taskId} returned an unknown status: ${status ?? "missing"}`);
      }
      throw new GenApiTtsError(`GenAPI task ${taskId} timed out after ${this.config.maxPollAttempts} polling attempts`);
    } catch (error) {
      report();
      if (error instanceof GenApiTtsError) throw error;
      const message = error instanceof Error && error.name === "AbortError" ? `GenAPI TTS timed out after ${this.config.timeoutMs}ms` : `GenAPI TTS request failed: ${error instanceof Error ? error.message : String(error)}`;
      throw new GenApiTtsError(message);
    } finally { clearTimeout(timer); }
  }

  private baseUrl() { return this.config.baseUrl.replace(/\/$/, ""); }
  private headers() { return { "authorization": `Bearer ${this.config.apiKey}`, "accept": "application/json", "content-type": "application/json" }; }
  private async jsonRequest(url: string, init: RequestInit): Promise<{ response: Response; body: GenApiTaskResponse }> {
    const response = await this.http(url, init);
    let body: GenApiTaskResponse;
    try { body = await response.json() as GenApiTaskResponse; } catch { throw new GenApiTtsError(`GenAPI returned malformed JSON (${response.status})`, response.status); }
    return { response, body };
  }
}
