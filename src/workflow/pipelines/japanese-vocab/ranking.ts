import { z } from 'zod';
import { aiProviderService } from '../../../providers/ai/services/ai-provider.service.js';
import type { SubtitleSegmentRow } from '../../../database/types.js';
import { textContainsVocabForm, type VocabCard } from './vocab.js';

export interface RankedCandidate {
  segmentId: string;
  assetId: string;
  text: string;
  startSeconds: number;
  endSeconds: number;
  heuristicScore: number;
  llmRank: number | null;
}

const rankedSchema = z.object({
  rankedIds: z.array(z.string()).min(1).max(50),
});

function heuristicScore(segment: SubtitleSegmentRow, card: VocabCard): number {
  let score = 0;
  const text = segment.text;
  if (textContainsVocabForm(text, card)) score += 50;
  if (card.targetWord && text.includes(card.targetWord)) score += 25;
  if (card.kanji && text.includes(card.kanji)) score += 20;
  if (card.hiragana && text.includes(card.hiragana)) score += 15;
  if (card.romaji && text.toLowerCase().includes(card.romaji.toLowerCase())) score += 10;
  if (card.meaning && text.toLowerCase().includes(card.meaning.toLowerCase())) score += 8;
  const duration = segment.end_seconds - segment.start_seconds;
  if (duration >= 1.2 && duration <= 5) score += 10;
  else if (duration > 8) score -= 8;
  const length = text.length;
  if (length >= 8 && length <= 80) score += 6;
  return score;
}

export function selectTopCandidates(
  segments: SubtitleSegmentRow[],
  card: VocabCard,
  limit = 50,
): RankedCandidate[] {
  return segments
    .map((segment) => ({
      segmentId: segment.id,
      assetId: segment.asset_id,
      text: segment.text,
      startSeconds: segment.start_seconds,
      endSeconds: segment.end_seconds,
      heuristicScore: heuristicScore(segment, card),
      llmRank: null,
    }))
    .sort((a, b) => b.heuristicScore - a.heuristicScore || a.startSeconds - b.startSeconds)
    .slice(0, limit);
}

export async function rerankWithLlm(
  candidates: RankedCandidate[],
  card: VocabCard,
): Promise<RankedCandidate[]> {
  if (candidates.length <= 5) {
    return candidates.map((candidate, index) => ({ ...candidate, llmRank: index + 1 }));
  }

  const result = await aiProviderService.generateStructuredOutput({
    schemaName: 'clip_rank',
    schemaDescription:
      '{"rankedIds":["segment-id-best-first"]} — order the provided ids by usefulness for teaching the target Japanese word. Return at most 5 ids.',
    prompt: `Rank these subtitle clips for teaching the Japanese word "${card.targetWord}" (romaji ${card.romaji}, meaning ${card.meaning}).
Prefer clips where the spoken/subtitle form matches the word. Never invent ids.

Candidates:
${candidates
  .map(
    (candidate, index) =>
      `${index + 1}. id=${candidate.segmentId} score=${candidate.heuristicScore} text=${JSON.stringify(candidate.text)}`,
  )
  .join('\n')}`,
    parse: (raw) => rankedSchema.parse(raw),
  });

  const byId = new Map(candidates.map((candidate) => [candidate.segmentId, candidate]));
  const ordered: RankedCandidate[] = [];
  for (const id of result.data.rankedIds) {
    const match = byId.get(id);
    if (match && !ordered.some((item) => item.segmentId === id)) {
      ordered.push({ ...match, llmRank: ordered.length + 1 });
    }
    if (ordered.length >= 5) break;
  }
  if (ordered.length < 5) {
    for (const candidate of candidates) {
      if (ordered.some((item) => item.segmentId === candidate.segmentId)) continue;
      ordered.push({ ...candidate, llmRank: ordered.length + 1 });
      if (ordered.length >= 5) break;
    }
  }
  return ordered.slice(0, 5);
}
