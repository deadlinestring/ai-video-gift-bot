import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { GiftRequest, ImageProvider, ImageToVideoProvider, LlmProvider, TtsProvider } from "@gift/shared";
import { ProxyApiLlmProvider } from "./proxyapi.js";
export * from "./prompt.js";
export * from "./proxyapi.js";

export class MockLlmProvider implements LlmProvider {
  readonly name = "mock";
  async generateGreeting(input: GiftRequest): Promise<string> {
    return `${input.recipientName}, поздравляю! Пусть каждый день дарит радость, вдохновение и поводы улыбаться. Спасибо за ${input.facts[0] ?? "тёплые воспоминания"}. Этот день — для тебя!`;
  }
}

function silentWav(seconds = 4, rate = 16_000): Buffer {
  const dataSize = seconds * rate * 2;
  const b = Buffer.alloc(44 + dataSize);
  b.write("RIFF", 0); b.writeUInt32LE(36 + dataSize, 4); b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(dataSize, 40);
  return b;
}

export class MockTtsProvider implements TtsProvider {
  readonly name = "mock";
  async synthesize(_text: string, outputDir: string): Promise<string> {
    await mkdir(outputDir, { recursive: true });
    const path = join(outputDir, "mock-voice.wav");
    await writeFile(path, silentWav());
    return path;
  }
}

const transparentPng = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
export class MockImageProvider implements ImageProvider {
  readonly name = "mock";
  async generate(_prompt: string, outputDir: string): Promise<string> {
    await mkdir(outputDir, { recursive: true });
    const path = join(outputDir, "mock-image.png");
    await writeFile(path, transparentPng);
    return path;
  }
}
export class MockImageToVideoProvider implements ImageToVideoProvider {
  readonly name = "mock";
  async animate(_imagePath: string, _prompt: string, outputDir: string): Promise<string> {
    await mkdir(outputDir, { recursive: true });
    const path = join(outputDir, "mock-video-provider.placeholder");
    await writeFile(path, "Mock provider output. Local renderer creates the deliverable MP4.");
    return path;
  }
}

export interface AiProviderConfig { LLM_PROVIDER: string; LLM_BASE_URL?: string | undefined; LLM_API_KEY?: string | undefined; LLM_MODEL?: string | undefined; LLM_TIMEOUT_MS?: number | undefined; TTS_PROVIDER: string; IMAGE_PROVIDER: string; IMAGE_TO_VIDEO_PROVIDER: string; }
export function createAiProviders(config: AiProviderConfig) {
  if ([config.TTS_PROVIDER, config.IMAGE_PROVIDER, config.IMAGE_TO_VIDEO_PROVIDER].some(x => x !== "mock")) throw new Error("Unsupported non-LLM AI provider configured");
  let llm: LlmProvider;
  if (config.LLM_PROVIDER === "mock") llm = new MockLlmProvider();
  else if (config.LLM_PROVIDER === "proxyapi") {
    if (!config.LLM_BASE_URL || !config.LLM_API_KEY || !config.LLM_MODEL) throw new Error("ProxyAPI LLM configuration is incomplete");
    llm = new ProxyApiLlmProvider({ baseUrl: config.LLM_BASE_URL, apiKey: config.LLM_API_KEY, model: config.LLM_MODEL, timeoutMs: config.LLM_TIMEOUT_MS ?? 30_000 });
  } else throw new Error(`Unsupported LLM provider: ${config.LLM_PROVIDER}`);
  return { llm, tts: new MockTtsProvider(), image: new MockImageProvider(), imageToVideo: new MockImageToVideoProvider() };
}
