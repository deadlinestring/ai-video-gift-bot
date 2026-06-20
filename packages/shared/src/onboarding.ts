import { occasions, productPlans, recipientTypes, styles, type GiftRequest } from "./domain.js";

export type OnboardingStep = "plan" | "recipient" | "occasion" | "style" | "name" | "facts" | "photo" | "complete";
export interface OnboardingState { step: OnboardingStep; data: Partial<GiftRequest>; }
export const initialOnboardingState = (): OnboardingState => ({ step: "plan", data: {} });

export function advanceOnboarding(state: OnboardingState, value: string): OnboardingState {
  const data = { ...state.data };
  switch (state.step) {
    case "plan": if (!productPlans.includes(value as never)) throw new Error("INVALID_PLAN"); data.productPlan = value as GiftRequest["productPlan"]; return { step: "recipient", data };
    case "recipient": if (!recipientTypes.includes(value as never)) throw new Error("INVALID_RECIPIENT"); data.recipientType = value as GiftRequest["recipientType"]; return { step: "occasion", data };
    case "occasion": if (!occasions.includes(value as never)) throw new Error("INVALID_OCCASION"); data.occasion = value as GiftRequest["occasion"]; return { step: "style", data };
    case "style": if (!styles.includes(value as never)) throw new Error("INVALID_STYLE"); data.style = value as GiftRequest["style"]; return { step: "name", data };
    case "name": if (value.trim().length < 1 || value.length > 80) throw new Error("INVALID_NAME"); data.recipientName = value.trim(); return { step: "facts", data };
    case "facts": { const facts = value.split(/\n|;/).map(x => x.trim()).filter(Boolean); if (facts.length < 2 || facts.length > 3 || facts.some(x => x.length > 250)) throw new Error("INVALID_FACTS"); data.facts = facts; return { step: "photo", data }; }
    case "photo": return { step: "complete", data };
    default: return state;
  }
}

export function isCompleteGiftRequest(data: Partial<GiftRequest>): data is GiftRequest {
  return Boolean(data.productPlan && data.recipientType && data.occasion && data.style && data.recipientName && data.facts?.length);
}
