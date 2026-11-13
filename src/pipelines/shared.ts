import type {
  ScriptDocument,
  StepContext,
  StepName,
  StepResult,
  SubtitleCue,
} from '../core/types.js';
import { createImageProvider } from '../providers/image/index.js';
import { createLlmProvider } from '../providers/llm/index.js';
import { createVideoProvider } from '../providers/video/index.js';
import { exportFinal, renderWithFfmpeg } from '../renderers/ffmpeg/index.js';
import { storageService } from '../storage/service.js';
import {
  validateImagePrompts,
  validateQualityReport,
  validateScript,
  validateSubtitles,
} from '../validators/index.js';
import { getApproval } from '../database/repositories.js';

export const DEFAULT_STEPS: StepName[] = [
  'script',
  'script_validation',
  'scene_breakdown',
  'image_prompts',
  'asset_import',
  'subtitles',
  'render',
  'quality_validation',
  'awaiting_approval',
  'export',
];

function asScript(output: unknown): ScriptDocument {
  return validateScript(output);
}

function buildSubtitles(script: ScriptDocument): SubtitleCue[] {
  let cursor = 0;
  return script.scenes.map((scene) => {
    const cue: SubtitleCue = {
      startSec: cursor,
      endSec: cursor + scene.durationSec,
      text: scene.narration,
    };
    cursor += scene.durationSec;
    return cue;
  });
}

export async function runSharedStep(ctx: StepContext, step: StepName): Promise<StepResult> {
  const llm = createLlmProvider();
  const images = createImageProvider();
  const video = createVideoProvider();

  switch (step) {
    case 'script': {
      const raw = await llm.generateScript({
        topic: ctx.topic,
        pipelineId: ctx.pipelineId,
      });
      await storageService.writeJson(ctx.jobId, 'derived', 'script.raw.json', raw);
      return { output: raw, progress: 10 };
    }
    case 'script_validation': {
      const script = asScript(ctx.previousOutputs.script);
      await storageService.writeJson(ctx.jobId, 'derived', 'script.validated.json', script);
      return { output: script, progress: 20 };
    }
    case 'scene_breakdown': {
      const script = asScript(ctx.previousOutputs.script_validation ?? ctx.previousOutputs.script);
      const breakdown = {
        sceneCount: script.scenes.length,
        totalDurationSec: script.scenes.reduce((sum, s) => sum + s.durationSec, 0),
        scenes: script.scenes.map((scene) => ({
          id: scene.id,
          narration: scene.narration,
          visual: scene.visual,
          durationSec: scene.durationSec,
        })),
      };
      return { output: breakdown, progress: 30 };
    }
    case 'image_prompts': {
      const script = asScript(ctx.previousOutputs.script_validation ?? ctx.previousOutputs.script);
      const raw = await llm.generateImagePrompts(script, ctx.pipelineId);
      const prompts = validateImagePrompts(raw);
      return { output: prompts, progress: 40 };
    }
    case 'asset_import': {
      const prompts = validateImagePrompts(ctx.previousOutputs.image_prompts);
      const script = asScript(ctx.previousOutputs.script_validation ?? ctx.previousOutputs.script);
      const paths: string[] = [];
      const artifacts: StepResult['artifactPaths'] = [];

      for (const [index, prompt] of prompts.entries()) {
        const filename = `scene-${index + 1}-${prompt.sceneId}.png`;
        const outPath = storageService.resolveWritePath(ctx.jobId, 'derived', filename);
        const generated = await images.generate(
          {
            prompt: prompt.prompt,
            ...(prompt.negativePrompt !== undefined
              ? { negativePrompt: prompt.negativePrompt }
              : {}),
            width: 1080,
            height: 1920,
          },
          outPath,
        );
        paths.push(generated.path);
        artifacts.push({
          kind: 'derived',
          path: generated.path,
          metadata: { sceneId: prompt.sceneId, provider: generated.provider },
        });
      }

      const stubPath = storageService.resolveWritePath(ctx.jobId, 'derived', 'video-stub.json');
      await video.generateStub(
        {
          title: script.title,
          durationSec: script.scenes.reduce((sum, s) => sum + s.durationSec, 0),
        },
        stubPath,
      );
      artifacts.push({ kind: 'derived', path: stubPath, metadata: { type: 'video-stub' } });

      return {
        output: { imagePaths: paths, videoStubPath: stubPath },
        progress: 55,
        artifactPaths: artifacts,
      };
    }
    case 'subtitles': {
      const script = asScript(ctx.previousOutputs.script_validation ?? ctx.previousOutputs.script);
      const cues = validateSubtitles(buildSubtitles(script));
      const srtPath = await storageService.writeText(
        ctx.jobId,
        'derived',
        'narration.srt',
        cues.map((c, i) => `${i + 1}\n${c.startSec} --> ${c.endSec}\n${c.text}\n`).join('\n'),
      );
      return {
        output: cues,
        progress: 65,
        artifactPaths: [{ kind: 'derived', path: srtPath }],
      };
    }
    case 'render': {
      const script = asScript(ctx.previousOutputs.script_validation ?? ctx.previousOutputs.script);
      const assetOutput = ctx.previousOutputs.asset_import as
        | { imagePaths: string[] }
        | undefined;
      const subtitles = validateSubtitles(ctx.previousOutputs.subtitles ?? buildSubtitles(script));
      const rendered = await renderWithFfmpeg({
        jobId: ctx.jobId,
        script,
        imagePaths: assetOutput?.imagePaths ?? [],
        subtitles,
      });
      return {
        output: rendered,
        progress: 80,
        artifactPaths: [
          { kind: 'derived', path: rendered.derivedVideoPath },
          { kind: 'derived', path: rendered.srtPath },
        ],
      };
    }
    case 'quality_validation': {
      const script = asScript(ctx.previousOutputs.script_validation ?? ctx.previousOutputs.script);
      const render = ctx.previousOutputs.render as
        | { durationSec?: number; derivedVideoPath?: string; usedFfmpeg?: boolean }
        | undefined;
      const durationSec =
        render?.durationSec ?? script.scenes.reduce((sum, s) => sum + s.durationSec, 0);
      const checks = [
        {
          name: 'non_empty_script',
          passed: script.scenes.length > 0 && script.hook.length > 0,
          detail: `scenes=${script.scenes.length}`,
        },
        {
          name: 'duration_bounds',
          passed: durationSec >= 5 && durationSec <= 90,
          detail: `durationSec=${durationSec}`,
        },
        {
          name: 'render_artifact',
          passed: Boolean(render?.derivedVideoPath),
          detail: render?.derivedVideoPath ?? 'missing',
        },
      ];
      const report = validateQualityReport({
        passed: checks.every((c) => c.passed),
        checks,
        durationSec,
        resolution: { width: 1080, height: 1920 },
      });
      if (!report.passed) {
        throw new Error(`Quality validation failed: ${JSON.stringify(report.checks)}`);
      }
      return { output: report, progress: 90 };
    }
    case 'awaiting_approval': {
      const approval = getApproval(ctx.jobId);
      if (!approval) {
        return {
          output: { status: 'awaiting_approval', message: 'Manual approval required before export' },
          progress: 92,
        };
      }
      return {
        output: {
          status: 'approved',
          approvedBy: approval.approved_by,
          approvedAt: approval.approved_at,
          notes: approval.notes,
        },
        progress: 95,
      };
    }
    case 'export': {
      const approval = getApproval(ctx.jobId);
      if (!approval) {
        throw new Error('Export blocked: job has not been manually approved');
      }
      const render = ctx.previousOutputs.render as { derivedVideoPath: string } | undefined;
      if (!render?.derivedVideoPath) {
        throw new Error('Export blocked: missing render artifact');
      }
      const exportPath = await exportFinal(ctx.jobId, render.derivedVideoPath);
      return {
        output: { exportPath, approvedBy: approval.approved_by },
        progress: 100,
        artifactPaths: [{ kind: 'export', path: exportPath }],
      };
    }
    default: {
      const _exhaustive: never = step;
      throw new Error(`Unhandled step: ${String(_exhaustive)}`);
    }
  }
}
