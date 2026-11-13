export interface SceneVoiceoverInput {
  topic: string;
  language: string;
  tone?: string;
  sceneNumber: number;
  narration?: string;
  scriptExcerpt?: string;
  onScreenText?: string;
  voiceoverEnabled: boolean;
}

export function generalVoiceoverText(input: SceneVoiceoverInput): {
  text: string;
  skipped: boolean;
  reason?: string;
} {
  if (!input.voiceoverEnabled) {
    return { text: '', skipped: true, reason: 'voiceover_disabled' };
  }

  const narration = (input.narration ?? '').trim();
  const excerpt = (input.scriptExcerpt ?? '').trim();
  const base = narration || excerpt;
  if (!base) {
    return { text: '', skipped: true, reason: 'empty_narration' };
  }

  // Preserve meaning — do not invent facts; lightly normalize whitespace only.
  const text = base.replace(/\s+/g, ' ').trim();
  return { text, skipped: false };
}
