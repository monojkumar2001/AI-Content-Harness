import { access, constants } from 'node:fs/promises';
import { CompositionError } from '../errors/composition.error.js';

const BANGLA_CODEPOINT = /[\u0980-\u09FF]/;

export function textContainsBangla(text: string): boolean {
  return BANGLA_CODEPOINT.test(text);
}

export async function assertBanglaFontAvailable(
  fontFile: string | null | undefined,
  sampleText: string,
): Promise<void> {
  if (!textContainsBangla(sampleText)) {
    return;
  }
  if (!fontFile || !fontFile.trim()) {
    throw new CompositionError(
      'FONT_UNAVAILABLE',
      'Bangla subtitle text requires COMPOSITION_SUBTITLE_FONT_FILE (or subtitleFontFile) pointing to a Unicode font that includes Bengali glyphs',
      { retryable: false },
    );
  }
  try {
    await access(fontFile, constants.R_OK);
  } catch (error) {
    throw new CompositionError(
      'FONT_UNAVAILABLE',
      'Configured subtitle font file is missing or unreadable; Bangla glyphs cannot be rendered',
      { retryable: false, cause: error, details: { configured: true } },
    );
  }
}
