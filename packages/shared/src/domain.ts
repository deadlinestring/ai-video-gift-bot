export const productPlans = ["BASIC_VIDEO", "PHOTO_ANIMATION", "AI_MOVIE"] as const;
export const recipientTypes = ["mom", "girlfriend", "boyfriend", "friend", "pet", "colleague"] as const;
export const occasions = ["birthday", "anniversary", "gender_party", "apology", "just_because", "joke"] as const;
export const styles = ["emotional", "funny", "cinematic", "cute_pet", "meme"] as const;
export type ProductPlanValue = typeof productPlans[number];
export type RecipientType = typeof recipientTypes[number];
export type Occasion = typeof occasions[number];
export type GiftStyle = typeof styles[number];
export const generationStatuses = ["QUEUED", "GENERATING_SCRIPT", "SCRIPT_READY", "GENERATING_VOICE", "VOICE_READY", "RENDERING_VIDEO", "VIDEO_READY", "SENDING_RESULT", "DONE", "FAILED"] as const;
export type GenerationStatusValue = typeof generationStatuses[number];

export interface GiftRequest {
  productPlan: ProductPlanValue;
  recipientType: RecipientType;
  occasion: Occasion;
  style: GiftStyle;
  recipientName: string;
  facts: string[];
}
