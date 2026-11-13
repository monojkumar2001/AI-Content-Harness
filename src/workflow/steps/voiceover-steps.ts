import { env } from '../../config/env.js';
import { getAssetsByJob } from '../../database/repositories/asset.repository.js';
import { getJobById } from '../../database/repositories/job.repository.js';
import { createLog } from '../../database/repositories/workflow-log.repository.js';
import { assetService } from '../../modules/assets/asset.service.js';
import { dentalAsmrVoiceoverText } from '../../prompts/dental-asmr/voiceover.prompt.js';
import { generalVoiceoverText } from '../../prompts/general/voiceover.prompt.js';
import { TtsProviderError } from '../../providers/tts/errors/tts-provider.error.js';
import { ttsProviderService } from '../../providers/tts/services/tts-provider.service.js';
import {
  buildUniqueVoiceoverFilename,
  writeVoiceoverAssetFile,
} from '../../providers/tts/storage/tts-storage.js';
import { validateAudioBytes } from '../../providers/tts/validation/audio-file.js';
import { parseJson } from '../../utils/json.js';
import type { WorkflowContext, WorkflowStepDefinition } from '../types/workflow.types.js';

interface SceneLike {
  scene_number: number;
  narration?: string;
  on_screen_text?: string;
  duration_seconds?: number;
}

function readScenes(context: WorkflowContext, sceneStepNames: string[]): SceneLike[] {
  for (const name of sceneStepNames) {
    const output = context.previousOutputs[name];
    if (!output) continue;
    const scenes = output.scenes;
    if (Array.isArray(scenes) && scenes.length > 0) {
      return scenes as SceneLike[];
    }
  }
  throw new Error('Scene plan output missing; cannot generate voiceovers');
}

function isVoiceoverEnabled(context: WorkflowContext): boolean {
  const settings = parseJson<Record<string, unknown>>(context.project.settings, {});
  if (context.inputData.voiceoverEnabled === false || settings.voiceoverEnabled === false) {
    return false;
  }
  if (context.inputData.silentAsmr === true || settings.silentAsmr === true) {
    return false;
  }
  return true;
}

function listSceneVoiceoverAssets(jobId: string, sceneNumber: number) {
  const matches = [];
  for (const asset of getAssetsByJob(jobId)) {
    if (asset.file_type !== 'audio') continue;
    const metadata = asset.metadata
      ? parseJson<Record<string, unknown>>(asset.metadata, {})
      : {};
    if (metadata.assetRole !== 'voiceover') continue;
    if (metadata.sceneNumber !== sceneNumber && metadata.scene_number !== sceneNumber) {
      continue;
    }
    matches.push({ asset, metadata });
  }
  return matches.sort((a, b) => {
    const ai = typeof a.metadata.segmentIndex === 'number' ? a.metadata.segmentIndex : 0;
    const bi = typeof b.metadata.segmentIndex === 'number' ? b.metadata.segmentIndex : 0;
    return ai - bi;
  });
}

function findExistingVoiceover(jobId: string, sceneNumber: number) {
  const matches = listSceneVoiceoverAssets(jobId, sceneNumber);
  if (matches.length === 0) return null;
  const primary = matches[0]!;
  return {
    assetId: primary.asset.id,
    filename: primary.asset.filename,
    filePath: primary.asset.file_path,
    sceneNumber,
    reused: true as const,
    provider:
      typeof primary.metadata.provider === 'string' ? primary.metadata.provider : null,
    isMockFixture: primary.metadata.isMockFixture === true,
    segmentCount: matches.length,
    segmentAssetIds: matches.map((m) => m.asset.id),
  };
}

function assertNotCancelled(context: WorkflowContext, stepName: string): void {
  const latest = getJobById(context.job.id);
  if (latest?.status === 'cancelled' || context.cancellationRequested) {
    createLog({
      jobId: context.job.id,
      stepName,
      level: 'warn',
      message: 'scene_voiceover_cancelled',
      metadata: { reason: 'job_cancelled' },
    });
    throw new TtsProviderError('CANCELLED', 'Job cancelled during voiceover generation', {
      retryable: false,
    });
  }
}

function createVoiceoverStep(
  stepName: string,
  options: {
    sceneStepNames: string[];
    scriptStepNames: string[];
    textBuilder: typeof generalVoiceoverText;
    dental?: boolean;
  },
): WorkflowStepDefinition {
  return {
    name: stepName,
    async execute(context) {
      const settings = parseJson<Record<string, unknown>>(context.project.settings, {});
      const voiceoverEnabled = isVoiceoverEnabled(context);
      const silentAsmr =
        options.dental === true &&
        (context.inputData.silentAsmr === true || settings.silentAsmr === true);

      if (!voiceoverEnabled || silentAsmr) {
        createLog({
          jobId: context.job.id,
          stepName,
          level: 'info',
          message: 'voiceover_skipped',
          metadata: {
            reason: silentAsmr ? 'silent_asmr_mode' : 'voiceover_disabled',
          },
        });
        return {
          output: {
            skipped: true,
            reason: silentAsmr ? 'silent_asmr_mode' : 'voiceover_disabled',
            voiceoverCount: 0,
            voiceovers: [],
          },
        };
      }

      const scenes = readScenes(context, options.sceneStepNames);
      let scriptText = '';
      for (const name of options.scriptStepNames) {
        const script = context.previousOutputs[name]?.script;
        if (typeof script === 'string' && script.trim()) {
          scriptText = script;
          break;
        }
      }

      const language =
        typeof settings.language === 'string'
          ? settings.language
          : env.TTS_DEFAULT_LANGUAGE;
      const topic =
        (context.previousOutputs.validate_input?.topic as string | undefined) ??
        context.job.topic;
      const tone =
        typeof settings.tone === 'string'
          ? settings.tone
          : (context.previousOutputs.prepare_dental_topic?.tone as string | undefined);

      const generated: Array<Record<string, unknown>> = [];

      for (const scene of scenes) {
        assertNotCancelled(context, stepName);

        const existingMatches = listSceneVoiceoverAssets(context.job.id, scene.scene_number);
        if (existingMatches.length > 0) {
          const expected =
            typeof existingMatches[0]!.metadata.segmentCount === 'number'
              ? existingMatches[0]!.metadata.segmentCount
              : 1;
          const indices = new Set(
            existingMatches.map((m) =>
              typeof m.metadata.segmentIndex === 'number' ? m.metadata.segmentIndex : 0,
            ),
          );
          const complete =
            expected <= indices.size &&
            Array.from({ length: expected }, (_, i) => i).every((i) => indices.has(i));
          if (complete) {
            const existing = findExistingVoiceover(context.job.id, scene.scene_number)!;
            generated.push(existing);
            createLog({
              jobId: context.job.id,
              stepName,
              level: 'info',
              message: 'scene_voiceover_reused',
              metadata: {
                sceneNumber: scene.scene_number,
                assetId: existing.assetId,
                segmentCount: existing.segmentCount,
              },
            });
            continue;
          }
        }

        const prepared = options.textBuilder({
          topic,
          language,
          ...(tone ? { tone } : {}),
          sceneNumber: scene.scene_number,
          ...(scene.narration ? { narration: scene.narration } : {}),
          ...(scriptText ? { scriptExcerpt: scriptText } : {}),
          ...(scene.on_screen_text ? { onScreenText: scene.on_screen_text } : {}),
          voiceoverEnabled: true,
          ...(options.dental ? { silentAsmr: false } : {}),
        });

        if (prepared.skipped || !prepared.text) {
          createLog({
            jobId: context.job.id,
            stepName,
            level: 'info',
            message: 'scene_voiceover_skipped',
            metadata: {
              sceneNumber: scene.scene_number,
              reason: prepared.reason ?? 'empty',
            },
          });
          continue;
        }

        const segments = ttsProviderService.splitText(prepared.text);
        const segmentAssetIds: string[] = [];
        let anyMock = false;
        let primaryAssetId: string | null = null;

        for (const segment of segments) {
          // Skip individual segment if already persisted (resume-safe).
          const existingSeg = listSceneVoiceoverAssets(context.job.id, scene.scene_number).find(
            (m) => m.metadata.segmentIndex === segment.index,
          );
          if (existingSeg) {
            segmentAssetIds.push(existingSeg.asset.id);
            if (segment.index === 0) primaryAssetId = existingSeg.asset.id;
            if (existingSeg.metadata.isMockFixture === true) anyMock = true;
            continue;
          }

          const requestId = `${context.job.id}:${stepName}:scene:${scene.scene_number}:seg:${segment.index}`;
          const result = await ttsProviderService.synthesize({
            text: segment.text,
            language,
            voice: typeof settings.voice === 'string' ? settings.voice : env.TTS_DEFAULT_VOICE,
            ...(typeof settings.voiceStyle === 'string' ? { style: settings.voiceStyle } : {}),
            speed: env.TTS_DEFAULT_SPEED,
            outputFormat: env.TTS_DEFAULT_FORMAT,
            requestId,
            timeoutMs: env.TTS_TIMEOUT_MS,
            metadata: {
              sceneNumber: scene.scene_number,
              segmentIndex: segment.index,
            },
          });

          const validated = validateAudioBytes(result.bytes, {
            maxBytes: env.TTS_MAX_AUDIO_FILE_BYTES,
            allowPcmMock: true,
          });
          const filename = `scene-${scene.scene_number}-seg-${segment.index}-${buildUniqueVoiceoverFilename(scene.scene_number, validated.format)}`;
          const written = await writeVoiceoverAssetFile({
            projectId: context.project.id,
            jobId: context.job.id,
            filename,
            bytes: result.bytes,
          });

          const asset = assetService.create({
            projectId: context.project.id,
            jobId: context.job.id,
            filename: written.filename,
            originalFilename: written.filename,
            filePath: written.relativePath,
            fileType: 'audio',
            mimeType: validated.mimeType,
            fileSize: validated.fileSize,
            metadata: {
              assetRole: 'voiceover',
              provider: result.provider,
              model: result.model,
              voice: typeof settings.voice === 'string' ? settings.voice : env.TTS_DEFAULT_VOICE,
              language,
              sceneNumber: scene.scene_number,
              segmentIndex: segment.index,
              segmentCount: segments.length,
              text: segment.text,
              fullSceneText: prepared.text,
              format: validated.format,
              fileSize: validated.fileSize,
              generationTimestamp: new Date().toISOString(),
              isMockFixture: result.isMockFixture,
            },
          });

          segmentAssetIds.push(asset.id);
          if (segment.index === 0) primaryAssetId = asset.id;
          if (result.isMockFixture) anyMock = true;
        }

        if (!primaryAssetId || segmentAssetIds.length === 0) {
          throw new TtsProviderError('INVALID_AUDIO', 'No voiceover audio produced', {
            retryable: true,
          });
        }

        generated.push({
          assetId: primaryAssetId,
          segmentAssetIds,
          sceneNumber: scene.scene_number,
          reused: false,
          segmentCount: segmentAssetIds.length,
          isMockFixture: anyMock,
        });

        createLog({
          jobId: context.job.id,
          stepName,
          level: 'info',
          message: 'scene_voiceover_saved',
          metadata: {
            sceneNumber: scene.scene_number,
            assetId: primaryAssetId,
            segmentCount: segmentAssetIds.length,
            segmentAssetIds,
          },
        });
      }

      return {
        output: {
          skipped: false,
          voiceoverCount: generated.length,
          voiceovers: generated,
          _tts: {
            provider: ttsProviderService.getProvider().id,
            model: ttsProviderService.getProvider().model,
            finishedAt: new Date().toISOString(),
          },
        },
      };
    },
  };
}

export const generalVoiceoverStep = createVoiceoverStep('generate_scene_voiceovers', {
  sceneStepNames: ['generate_scene_plan_mock'],
  scriptStepNames: ['generate_script_mock'],
  textBuilder: generalVoiceoverText,
});

export const dentalVoiceoverStep = createVoiceoverStep('generate_dental_scene_voiceovers', {
  sceneStepNames: ['generate_dental_scene_plan_mock'],
  scriptStepNames: ['generate_dental_script_mock'],
  textBuilder: dentalAsmrVoiceoverText,
  dental: true,
});
