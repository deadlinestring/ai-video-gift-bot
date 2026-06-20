import { describe, expect, it } from "vitest";
import { validateGiftContent } from "./safety.js";
describe("content safety", () => {
  it("accepts ordinary greeting facts", () => expect(validateGiftContent(["любит море", "добрый друг"]).safe).toBe(true));
  it("rejects deceptive deepfake requests", () => expect(validateGiftContent(["сделай дипфейк и выдай за настоящий"]).safe).toBe(false));
});
