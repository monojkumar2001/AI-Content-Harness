export interface VocabCard {
  targetWord: string;
  romaji: string;
  meaning: string;
  hiragana: string;
  kanji: string;
}

export function normalizeVocabToken(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\u3040-\u30ff\u4e00-\u9fff]+/gu, '');
}

export function vocabForms(card: VocabCard): string[] {
  return [card.targetWord, card.romaji, card.meaning, card.hiragana, card.kanji]
    .map((part) => part.trim())
    .filter(Boolean);
}

export function textContainsVocabForm(text: string, card: VocabCard): boolean {
  const haystack = text.normalize('NFKC');
  const haystackNorm = normalizeVocabToken(text);
  return vocabForms(card).some((form) => {
    if (!form) return false;
    if (haystack.includes(form)) return true;
    const normalized = normalizeVocabToken(form);
    return normalized.length > 0 && haystackNorm.includes(normalized);
  });
}

export function parseVocabCard(input: Record<string, unknown>, topic: string): VocabCard {
  const targetWord =
    (typeof input.targetWord === 'string' && input.targetWord.trim()) || topic.trim();
  return {
    targetWord,
    romaji: typeof input.romaji === 'string' ? input.romaji.trim() : '',
    meaning: typeof input.meaning === 'string' ? input.meaning.trim() : '',
    hiragana: typeof input.hiragana === 'string' ? input.hiragana.trim() : '',
    kanji: typeof input.kanji === 'string' ? input.kanji.trim() : targetWord,
  };
}
