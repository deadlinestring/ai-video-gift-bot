import type { PaymentProvider, PaymentResult } from "@gift/shared";
export class MockPaymentProvider implements PaymentProvider {
  readonly name = "mock";
  async createPayment(orderId: string, _amountMinor: number): Promise<PaymentResult> { return { paymentId: `mock-${orderId}`, status: "simulated", testMode: true }; }
  async verifyPayment(paymentId: string): Promise<PaymentResult> { return { paymentId, status: "simulated", testMode: true }; }
}
export function createPaymentProvider(config: { PAYMENT_PROVIDER: string }): PaymentProvider {
  if (config.PAYMENT_PROVIDER !== "mock") throw new Error(`Unsupported payment provider: ${config.PAYMENT_PROVIDER}`);
  return new MockPaymentProvider();
}
