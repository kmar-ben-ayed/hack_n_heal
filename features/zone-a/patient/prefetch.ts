import type { AnswerValue, Question } from "../contracts.js";

/** Most choices worth prefetching for: each one costs a request (and maybe a Nemotron call). */
export const PREFETCH_MAX_CHOICES = 3;

/**
 * The answers worth asking the server about in advance, while the patient reads the question:
 * yes/no and short single choices. The server caches the next question for each, and shares a call
 * already in flight, so the patient's real request returns at once.
 */
export function prefetchCandidates(q: Question): AnswerValue[] {
  if (q.answer.type === "yes-no") return [true, false];
  if (q.answer.type === "single" && q.answer.options.length <= PREFETCH_MAX_CHOICES) return q.answer.options.map((o) => o.id);
  return [];
}
