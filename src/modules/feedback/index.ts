// D152 — the one-tap NPS after an approved use. The question is queued by a database trigger (20261203000400_nps_reports.sql);
// the member answers through `app.answer_nps`; the results are read by the statistics module (sums only, from 5 answers).

// Domain
export { answerNpsInput, NPS_SCORES, type AnswerNpsInput } from "./domain/nps";

// Use cases (called by a thin Server Action adapter in src/app)
export { answerNps } from "./application/feedback";
export type { FeedbackDeps, Viewer } from "./application/ports";

// Wiring
export { feedbackDeps, feedbackViewer } from "./infrastructure/wiring";

// UI
export { NpsQuestion } from "./ui/nps-question";
