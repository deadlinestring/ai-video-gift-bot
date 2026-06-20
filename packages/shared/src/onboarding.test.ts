import { describe, expect, it } from "vitest";
import { advanceOnboarding, initialOnboardingState } from "./onboarding.js";
describe("onboarding", () => {
  it("moves through all state transitions", () => {
    let s = initialOnboardingState();
    for (const value of ["BASIC_VIDEO", "mom", "birthday", "emotional", "Анна", "Любит море;Печёт пироги"]) s = advanceOnboarding(s, value);
    expect(s.step).toBe("photo"); expect(s.data.facts).toHaveLength(2);
  });
  it("rejects malformed facts", () => { let s = initialOnboardingState(); for (const v of ["BASIC_VIDEO", "mom", "birthday", "emotional", "Анна"]) s = advanceOnboarding(s, v); expect(() => advanceOnboarding(s, "Один факт")).toThrow("INVALID_FACTS"); });
});
