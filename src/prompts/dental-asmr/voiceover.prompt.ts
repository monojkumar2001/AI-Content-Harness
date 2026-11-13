import type { SceneVoiceoverInput } from '../general/voiceover.prompt.js';

export function dentalAsmrVoiceoverText(input: SceneVoiceoverInput & { silentAsmr?: boolean }): {
  text: string;
  skipped: boolean;
  reason?: string;
} {
  if (!input.voiceoverEnabled || input.silentAsmr) {
    return {
      text: '',
      skipped: true,
      reason: input.silentAsmr ? 'silent_asmr_mode' : 'voiceover_disabled',
    };
  }

  const narration = (input.narration ?? '').trim();
  const excerpt = (input.scriptExcerpt ?? '').trim();
  const base = narration || excerpt;
  if (!base) {
    return { text: '', skipped: true, reason: 'empty_narration' };
  }

  // Calm informative narration only — never invent medical claims.
  const text = base.replace(/\s+/g, ' ').trim();
  return { text, skipped: false };
}
