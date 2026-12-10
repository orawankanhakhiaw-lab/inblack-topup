export const MAX_ATTEMPTS = 5;
export const MAX_ACTIVE_MS = 90_000;
export type ProviderObservation = { attempts: number; successes: number };
export type Decision = 'SUCCEEDED' | 'DEFINITIVE_FAILURE' | 'UNCERTAIN';
// Count only a failure recorded AFTER this dispatch; an old failure is not evidence.
export function classify(observation: ProviderObservation | null, before: number): Decision {
  if (!observation) return 'UNCERTAIN';
  if (observation.successes === 1) return 'SUCCEEDED';
  if (observation.successes > 1) return 'UNCERTAIN'; // invariant violation, manual review
  return observation.attempts > before ? 'DEFINITIVE_FAILURE' : 'UNCERTAIN';
}
export function backoffMs(attempt: number, jitter = Math.random()): number {
  return Math.min(16_000, 1000 * 2 ** Math.max(0, attempt - 1)) + Math.floor(jitter * 500);
}
