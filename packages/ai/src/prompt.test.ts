import { describe, expect, it } from "vitest";
import { buildGreetingPrompt } from "./prompt.js";
import type { GiftRequest } from "@gift/shared";

const base: GiftRequest = { productPlan: "BASIC_VIDEO", recipientType: "friend", occasion: "birthday", style: "emotional", recipientName: "Ирина", facts: ["любит горы", "варит лучший кофе"] };
describe("greeting prompt", () => {
  it("contains output constraints and personal context", () => { const prompt = buildGreetingPrompt(base); expect(prompt.system).toContain("250–500"); expect(prompt.system).toContain("русском языке"); expect(prompt.user).toContain("Ирина"); expect(prompt.user).toContain("любит горы"); expect(prompt.user).toContain("BASIC_VIDEO"); });
  it.each([
    ["emotional", "тёплый"], ["funny", "игривый"], ["cinematic", "атмосферный"], ["cute_pet", "от лица питомца"], ["meme", "интернетный"]
  ] as const)("adds the %s style direction", (style, phrase) => expect(buildGreetingPrompt({ ...base, style }).user).toContain(phrase));
});
