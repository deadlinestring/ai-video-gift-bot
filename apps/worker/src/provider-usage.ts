import type { ProviderLogEntry } from "./pipeline.js";

export function toProviderUsageCreateData(orderId: string, entry: ProviderLogEntry) {
  return {
    orderId,
    providerType: entry.providerType,
    providerName: entry.providerName,
    operation: entry.operation,
    success: entry.success,
    status: entry.success ? "SUCCESS" as const : "FAILED" as const,
    durationMs: entry.durationMs,
    ...(entry.model !== undefined ? { model: entry.model } : {}),
    ...(entry.requestId !== undefined ? { requestId: entry.requestId } : {}),
    ...(entry.promptTokens !== undefined ? { promptTokens: entry.promptTokens, inputUnits: entry.promptTokens } : {}),
    ...(entry.completionTokens !== undefined ? { completionTokens: entry.completionTokens, outputUnits: entry.completionTokens } : {}),
    ...(entry.totalTokens !== undefined ? { totalTokens: entry.totalTokens } : {}),
    ...(entry.estimatedCostRub !== undefined ? { estimatedCostRub: entry.estimatedCostRub } : {}),
    ...(entry.errorMessage !== undefined ? { errorMessage: entry.errorMessage } : {})
  };
}
