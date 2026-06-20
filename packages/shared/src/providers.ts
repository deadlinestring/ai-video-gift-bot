import type { GiftRequest } from "./domain.js";

export interface LlmUsageMetadata {
  model: string;
  requestId?: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  estimatedCostRub?: number | null;
}
export interface LlmCallOptions { onUsage?: (usage: LlmUsageMetadata) => void; }
export interface LlmProvider { readonly name: string; generateGreeting(input: GiftRequest, options?: LlmCallOptions): Promise<string>; }
export interface TtsUsageMetadata { model: string; requestId?: string; estimatedCostRub?: number | null; }
export interface TtsSynthesisOptions {
  style?: GiftRequest["style"];
  storage?: StorageProvider;
  storageKey?: string;
  onUsage?: (usage: TtsUsageMetadata) => void;
}
export interface TtsSynthesisResult { path: string; storageKey?: string; mimeType: "audio/mpeg" | "audio/wav"; sizeBytes: number; }
export interface TtsProvider { readonly name: string; synthesize(text: string, outputDir: string, options?: TtsSynthesisOptions): Promise<TtsSynthesisResult>; }
export interface ImageProvider { readonly name: string; generate(prompt: string, outputDir: string): Promise<string>; }
export interface ImageToVideoProvider { readonly name: string; animate(imagePath: string, prompt: string, outputDir: string): Promise<string>; }
export interface StoragePutInput { key: string; data: Uint8Array | NodeJS.ReadableStream; mimeType: string; }
export interface StoredObject { key: string; path: string; sizeBytes: number; }
export interface StorageProvider { readonly name: string; put(input: StoragePutInput): Promise<StoredObject>; resolve(key: string): Promise<string>; exists(key: string): Promise<boolean>; }
export interface PaymentResult { paymentId: string; status: "simulated" | "confirmed" | "failed"; testMode: boolean; }
export interface PaymentProvider { readonly name: string; createPayment(orderId: string, amountMinor: number): Promise<PaymentResult>; verifyPayment(paymentId: string): Promise<PaymentResult>; }
