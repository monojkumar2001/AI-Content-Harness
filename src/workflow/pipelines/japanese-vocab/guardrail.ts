import type { RankedCandidate } from './ranking.js';
import { textContainsVocabForm, type VocabCard } from './vocab.js';

export interface GuardrailResult {
  accepted: RankedCandidate[];
  rejected: Array<{ candidate: RankedCandidate; reason: string }>;
}

export function applyVocabGuardrail(
  candidates: RankedCandidate[],
  card: VocabCard,
  maxClips = 5,
): GuardrailResult {
  const accepted: RankedCandidate[] = [];
  const rejected: Array<{ candidate: RankedCandidate; reason: string }> = [];

  for (const candidate of candidates) {
    if (accepted.length >= maxClips) break;
    if (!textContainsVocabForm(candidate.text, card)) {
      rejected.push({
        candidate,
        reason: `Spoken/subtitle text does not contain target form "${card.targetWord}"`,
      });
      continue;
    }
    accepted.push(candidate);
  }

  return { accepted, rejected };
}
