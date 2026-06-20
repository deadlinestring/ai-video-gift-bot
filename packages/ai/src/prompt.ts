import type { GiftRequest } from "@gift/shared";

const styleDirections: Record<GiftRequest["style"], string> = {
  emotional: "Тон тёплый, трогательный и искренний, без пафоса и штампов.",
  funny: "Тон лёгкий и игривый, с доброй шуткой, без насмешек и оскорблений.",
  cinematic: "Тон атмосферный, визуальный и немного драматичный, но естественный и не кринжовый.",
  cute_pet: "Говори от лица питомца: мило, просто и непосредственно.",
  meme: "Тон юмористический, разговорный и слегка интернетный, без токсичности и оскорблений."
};

const recipientLabels: Record<GiftRequest["recipientType"], string> = {
  mom: "мама", girlfriend: "девушка", boyfriend: "парень", friend: "друг или подруга", pet: "питомец", colleague: "коллега"
};
const occasionLabels: Record<GiftRequest["occasion"], string> = {
  birthday: "день рождения", anniversary: "годовщина", gender_party: "гендер-пати", apology: "извинение", just_because: "подарок без повода", joke: "шуточное поздравление"
};

export interface GreetingPrompt { system: string; user: string; }
export function buildGreetingPrompt(input: GiftRequest): GreetingPrompt {
  return {
    system: [
      "Ты пишешь короткие сценарии для персональных вертикальных видеопоздравлений.",
      "Верни только готовый текст сценария на русском языке длиной 250–500 символов, рассчитанный на 15–20 секунд речи.",
      "Не используй Markdown, хэштеги, служебные пояснения или упоминания ИИ.",
      "Не добавляй эмодзи, кроме случая, когда выбранный стиль явно выигрывает от одного уместного эмодзи.",
      "Пиши тепло, естественно и по-человечески, без корпоративного тона.",
      "Не утверждай, что реальный человек буквально произнёс этот текст, и не выдумывай факты."
    ].join(" "),
    user: [
      `Формат продукта: ${input.productPlan}.`,
      `Получатель: ${recipientLabels[input.recipientType]}, имя — ${input.recipientName}.`,
      `Повод: ${occasionLabels[input.occasion]}.`,
      `Стиль: ${input.style}. ${styleDirections[input.style]}`,
      `Личные факты: ${input.facts.join("; ")}.`,
      "Органично используй имя и факты; не перечисляй их механически."
    ].join(" ")
  };
}
