import { randomUUID } from 'node:crypto';
import type { PipelineId, ScriptDocument } from '../../core/types.js';
import type { LlmProvider, ScriptRequest } from './types.js';

function styleFor(pipelineId: PipelineId): string {
  if (pipelineId === 'dental-asmr') {
    return 'calm clinical dental ASMR, soft lighting, no gore';
  }
  if (pipelineId === 'custom') {
    return 'custom short-form narrative';
  }
  return 'energetic educational reel';
}

export class MockLlmProvider implements LlmProvider {
  readonly name = 'mock-llm';

  async generateScript(input: ScriptRequest): Promise<unknown> {
    const style = styleFor(input.pipelineId);
    const scenes =
      input.pipelineId === 'dental-asmr'
        ? [
            {
              id: randomUUID(),
              narration: `Soft ASMR intro about ${input.topic}. Whispered tips for gentle oral care.`,
              visual: 'Close-up of clean dental tools on a tray, soft bokeh, muted teal palette',
              durationSec: 4,
            },
            {
              id: randomUUID(),
              narration: 'Demonstrate a calm brushing rhythm with satisfying soft sounds.',
              visual: 'Macro toothbrush bristles with foam, slow motion, clinical calm',
              durationSec: 5,
            },
            {
              id: randomUUID(),
              narration: 'Finish with a soothing reminder to keep a consistent routine.',
              visual: 'Sparkling smile silhouette, soft glow, no graphic medical imagery',
              durationSec: 3,
            },
          ]
        : [
            {
              id: randomUUID(),
              narration: `Hook: Why ${input.topic} matters in under 3 seconds.`,
              visual: 'Bold text overlay on dynamic b-roll',
              durationSec: 3,
            },
            {
              id: randomUUID(),
              narration: `Explain one key insight about ${input.topic}.`,
              visual: 'Simple motion graphic with icons',
              durationSec: 5,
            },
            {
              id: randomUUID(),
              narration: 'Leave viewers with one actionable takeaway.',
              visual: 'CTA card with clean typography',
              durationSec: 3,
            },
          ];

    const doc: ScriptDocument = {
      title: `${input.topic} — Short`,
      hook: `Watch this before you forget: ${input.topic}`,
      scenes,
      cta: input.pipelineId === 'dental-asmr' ? 'Follow for calm dental tips' : 'Follow for more shorts',
      style,
    };
    return doc;
  }

  async generateImagePrompts(script: ScriptDocument, pipelineId: PipelineId): Promise<unknown> {
    const negative =
      pipelineId === 'dental-asmr'
        ? 'gore, blood, graphic surgery, horror, text watermark'
        : 'blurry, low quality, watermark, extra limbs';

    return script.scenes.map((scene) => ({
      sceneId: scene.id,
      prompt: `${scene.visual}. Style: ${script.style}. Vertical 9:16.`,
      negativePrompt: negative,
    }));
  }
}
