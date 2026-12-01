import { z } from "zod";

/** D152 — the one-tap question after an approved use. Pure rules; the question itself is queued by a database trigger. */

/** What the member can tap: 0 to 10. */
export const NPS_SCORES = Array.from({ length: 11 }, (_, i) => i);

/** Both fields arrive as form text: the score is a whole number from 0 to 10 and an empty field is not a 0. */
export const answerNpsInput = z.object({
  notificationId: z.uuid("Esta pergunta não está mais disponível."),
  score: z.string().regex(/^(?:10|[0-9])$/, "Escolha uma nota de 0 a 10.").transform(Number),
});
export type AnswerNpsInput = z.infer<typeof answerNpsInput>;
