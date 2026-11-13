import { z } from 'zod';
import type { TtsGenerateRequest } from '../types/tts.types.js';

export const ttsAudioFormatSchema = z.enum(['mp3', 'wav', 'opus', 'aac', 'flac', 'pcm']);

export const ttsGenerateRequestSchema = z.object({
  text: z.string().trim().min(1).max(50_000),
  voice: z.string().trim().min(1).max(120).optional(),
  language: z.string().trim().min(2).max(32).optional(),
  style: z.string().trim().min(1).max(500).optional(),
  speed: z.number().min(0.25).max(4).optional(),
  outputFormat: ttsAudioFormatSchema.optional(),
  sampleRate: z.number().int().positive().max(192_000).optional(),
  model: z.string().trim().min(1).max(120).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  requestId: z.string().trim().min(1).max(200).optional(),
  timeoutMs: z.number().int().positive().max(600_000).optional(),
});

export function parseTtsGenerateRequest(raw: unknown): TtsGenerateRequest {
  const parsed = ttsGenerateRequestSchema.parse(raw);
  const request: TtsGenerateRequest = { text: parsed.text };
  if (parsed.voice !== undefined) request.voice = parsed.voice;
  if (parsed.language !== undefined) request.language = parsed.language;
  if (parsed.style !== undefined) request.style = parsed.style;
  if (parsed.speed !== undefined) request.speed = parsed.speed;
  if (parsed.outputFormat !== undefined) request.outputFormat = parsed.outputFormat;
  if (parsed.sampleRate !== undefined) request.sampleRate = parsed.sampleRate;
  if (parsed.model !== undefined) request.model = parsed.model;
  if (parsed.metadata !== undefined) request.metadata = parsed.metadata;
  if (parsed.requestId !== undefined) request.requestId = parsed.requestId;
  if (parsed.timeoutMs !== undefined) request.timeoutMs = parsed.timeoutMs;
  return request;
}

/**
 * Split long TTS text into segments at sentence boundaries without truncating.
 */
export function splitTextForTts(
  text: string,
  maxChars: number,
): { index: number; text: string; charOffset: number }[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return [];
  }
  if (normalized.length <= maxChars) {
    return [{ index: 0, text: normalized, charOffset: 0 }];
  }

  const sentences = normalized.match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? [normalized];
  const segments: { index: number; text: string; charOffset: number }[] = [];
  let current = '';
  let currentOffset = 0;
  let cursor = 0;

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;
    const sentenceStart = normalized.indexOf(sentence, cursor);
    cursor = sentenceStart + sentence.length;

    if (sentence.length > maxChars) {
      if (current) {
        segments.push({ index: segments.length, text: current.trim(), charOffset: currentOffset });
        current = '';
      }
      for (let i = 0; i < sentence.length; i += maxChars) {
        const chunk = sentence.slice(i, i + maxChars);
        segments.push({
          index: segments.length,
          text: chunk,
          charOffset: sentenceStart + i,
        });
      }
      currentOffset = cursor;
      continue;
    }

    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length > maxChars && current) {
      segments.push({ index: segments.length, text: current.trim(), charOffset: currentOffset });
      current = sentence;
      currentOffset = sentenceStart;
    } else {
      if (!current) currentOffset = sentenceStart;
      current = candidate;
    }
  }

  if (current.trim()) {
    segments.push({ index: segments.length, text: current.trim(), charOffset: currentOffset });
  }

  return segments;
}
