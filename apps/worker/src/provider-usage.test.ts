import { describe, expect, it } from "vitest";
import { toProviderUsageCreateData } from "./provider-usage.js";

describe("ProviderUsageLog data", () => {
  it("maps successful ProxyAPI usage", () => expect(toProviderUsageCreateData("order-1", { providerType: "LLM", providerName: "proxyapi", operation: "generateGreeting", success: true, durationMs: 123, model: "model-a", requestId: "req-a", promptTokens: 10, completionTokens: 20, totalTokens: 30, estimatedCostRub: null })).toMatchObject({ orderId: "order-1", providerType: "LLM", status: "SUCCESS", model: "model-a", requestId: "req-a", promptTokens: 10, completionTokens: 20, totalTokens: 30, estimatedCostRub: null }));
  it("maps failed ProxyAPI usage and error", () => expect(toProviderUsageCreateData("order-2", { providerType: "LLM", providerName: "proxyapi", operation: "generateGreeting", success: false, durationMs: 50, model: "model-b", errorMessage: "timeout" })).toMatchObject({ orderId: "order-2", status: "FAILED", success: false, model: "model-b", errorMessage: "timeout" }));
});
