const disallowed = [
  /(?:\bsex(?:ual)?\b|\bnude\b|\bporn\b|эрот|секс|обнаж)/iu,
  /(?:humiliat|униж|опозор)/iu,
  /(?:\bhate\b|ненави|расов|нацист)/iu,
  /(?:\bkill\b|murder|threat|убей|убить|убий|угрож)/iu,
  /(?:election|vote for|political propaganda|выбор|голосуй|политическ(?:ая|ую) агитац)/iu,
  /(?:impersonat|deepfake|дипфейк|выдай за настоящ|притворись реальн)/iu
];
export interface SafetyResult { safe: boolean; reason?: string; }
export function validateGiftContent(parts: string[]): SafetyResult {
  const text = parts.join(" ");
  return disallowed.some(pattern => pattern.test(text)) ? { safe: false, reason: "Запрос содержит недопустимый контент." } : { safe: true };
}
