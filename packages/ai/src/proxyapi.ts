import { validateGiftContent, type GiftRequest, type LlmCallOptions, type LlmProvider, type LlmUsageMetadata } from "@gift/shared";
import { buildGreetingPrompt } from "./prompt.js";

export interface ProxyApiLlmConfig { baseUrl: string; apiKey: string; model: string; timeoutMs: number; }
interface ChatCompletionResponse {
  id?: string;
  model?: string;
  choices?: Array<{ message?: { content?: string | null } }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  error?: { message?: string };
}

export class ProxyApiLlmError extends Error {
  constructor(message: string, readonly status?: number) { super(message); this.name = "ProxyApiLlmError"; }
}

function usageFrom(body: ChatCompletionResponse | undefined, model: string, requestId?: string): LlmUsageMetadata {
  return {
    model: body?.model ?? model,
    ...(requestId ? { requestId } : {}),
    ...(body?.usage?.prompt_tokens !== undefined ? { promptTokens: body.usage.prompt_tokens } : {}),
    ...(body?.usage?.completion_tokens !== undefined ? { completionTokens: body.usage.completion_tokens } : {}),
    ...(body?.usage?.total_tokens !== undefined ? { totalTokens: body.usage.total_tokens } : {}),
    estimatedCostRub: null
  };
}

export class ProxyApiLlmProvider implements LlmProvider {
  readonly name = "proxyapi";
  constructor(private readonly config: ProxyApiLlmConfig, private readonly http: typeof fetch = fetch) {}

  async generateGreeting(input: GiftRequest, options?: LlmCallOptions): Promise<string> {
    const safety = validateGiftContent([input.recipientName, ...input.facts]);
    if (!safety.safe) throw new ProxyApiLlmError(safety.reason ?? "Unsafe greeting request");
    const prompt = buildGreetingPrompt(input);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
    let body: ChatCompletionResponse | undefined;
    let requestId: string | undefined;
    let usageReported = false;
    const reportUsage = () => { if (!usageReported) { options?.onUsage?.(usageFrom(body, this.config.model, requestId)); usageReported = true; } };
    try {
      const response = await this.http(`${this.config.baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: { "authorization": `Bearer ${this.config.apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({ model: this.config.model, messages: [{ role: "system", content: prompt.system }, { role: "user", content: prompt.user }], temperature: 0.8, max_tokens: 500 }),
        signal: controller.signal
      });
      requestId = response.headers.get("x-request-id") ?? undefined;
      try { body = await response.json() as ChatCompletionResponse; } catch { body = undefined; }
      reportUsage();
      if (!response.ok) throw new ProxyApiLlmError(`ProxyAPI request failed (${response.status}): ${body?.error?.message ?? response.statusText}`, response.status);
      const script = body?.choices?.[0]?.message?.content?.trim();
      if (!script) throw new ProxyApiLlmError("ProxyAPI returned an empty greeting script");
      const length = Array.from(script).length;
      if (length < 250 || length > 500) throw new ProxyApiLlmError(`ProxyAPI returned a script outside 250–500 characters (${length})`);
      if (!/[А-Яа-яЁё]/u.test(script)) throw new ProxyApiLlmError("ProxyAPI returned a non-Russian greeting script");
      if (/```|^\s*#|\n\s*#/mu.test(script)) throw new ProxyApiLlmError("ProxyAPI returned forbidden Markdown or hashtags");
      return script;
    } catch (error) {
      reportUsage();
      if (error instanceof ProxyApiLlmError) throw error;
      const message = error instanceof Error && error.name === "AbortError" ? `ProxyAPI request timed out after ${this.config.timeoutMs}ms` : `ProxyAPI request failed: ${error instanceof Error ? error.message : String(error)}`;
      throw new ProxyApiLlmError(message);
    } finally { clearTimeout(timer); }
  }
}
