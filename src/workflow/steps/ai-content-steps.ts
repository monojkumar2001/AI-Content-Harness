import { env } from '../../config/env.js';
import { parseJson } from '../../utils/json.js';
import { dentalAsmrScenePlanPrompt } from '../../prompts/dental-asmr/scene-plan.prompt.js';
import { dentalAsmrScriptPrompt } from '../../prompts/dental-asmr/script.prompt.js';
import { generalScenePlanPrompt } from '../../prompts/general/scene-plan.prompt.js';
import { generalScriptPrompt } from '../../prompts/general/script.prompt.js';
import { aiProviderService } from '../../providers/ai/services/ai-provider.service.js';
import {
  parseScenePlan,
  SCENE_PLAN_SCHEMA_DESCRIPTION,
} from '../../providers/ai/schemas/scene-plan.schema.js';
import {
  parseScriptDocument,
  SCRIPT_SCHEMA_DESCRIPTION,
} from '../../providers/ai/schemas/script.schema.js';
import type { AiPromptContext } from '../../providers/ai/types/ai.types.js';
import type { PromptBuilder } from '../../prompts/types.js';
import type { WorkflowContext, WorkflowStepDefinition } from '../types/workflow.types.js';

function buildPromptContext(context: WorkflowContext): AiPromptContext {
  const settings = parseJson<Record<string, unknown>>(context.project.settings, {});
  const topic =
    (context.previousOutputs.validate_input?.topic as string | undefined) ??
    (context.previousOutputs.prepare_topic?.topic as string | undefined) ??
    (context.previousOutputs.prepare_dental_topic?.topic as string | undefined) ??
    context.job.topic;

  const promptContext: AiPromptContext = {
    topic,
    title: context.job.title,
    targetPlatform: context.project.platform,
    language: typeof settings.language === 'string' ? settings.language : 'en',
    pipelineType: context.job.pipeline_type,
    projectSettings: settings,
    previousOutputs: context.previousOutputs,
  };

  if (typeof settings.targetAudience === 'string') {
    promptContext.targetAudience = settings.targetAudience;
  }
  if (typeof context.inputData.durationSeconds === 'number') {
    promptContext.durationSeconds = context.inputData.durationSeconds;
  } else if (typeof settings.durationSeconds === 'number') {
    promptContext.durationSeconds = settings.durationSeconds;
  } else {
    promptContext.durationSeconds = 30;
  }

  const tone =
    typeof settings.tone === 'string'
      ? settings.tone
      : (context.previousOutputs.prepare_dental_topic?.tone as string | undefined) ??
        (context.previousOutputs.prepare_topic?.angle as string | undefined);
  if (tone) {
    promptContext.tone = tone;
  }

  return promptContext;
}

function createAiScriptStep(
  stepName: string,
  promptBuilder: PromptBuilder,
): WorkflowStepDefinition {
  return {
    name: stepName,
    async execute(context) {
      if (context.inputData.forceFail === true) {
        throw new Error('Forced mock failure');
      }

      const promptContext = buildPromptContext(context);
      const built = promptBuilder(promptContext);
      const requestId = `${context.job.id}:${stepName}:script`;

      const result = await aiProviderService.generateStructuredOutput({
        prompt: built.prompt,
        systemInstruction: built.systemInstruction,
        schemaName: 'script',
        schemaDescription: SCRIPT_SCHEMA_DESCRIPTION,
        parse: parseScriptDocument,
        requestId,
        temperature: env.AI_TEMPERATURE,
        timeoutMs: env.AI_TIMEOUT_MS,
      });

      return {
        output: {
          ...result.data,
          _ai: {
            provider: result.provider,
            model: result.model,
            inputTokens: result.usage.inputTokens,
            outputTokens: result.usage.outputTokens,
            totalTokens: result.usage.totalTokens,
            durationMs: result.durationMs,
            finishedAt: result.finishedAt,
            validationStatus: result.validationStatus,
            attempts: result.attempts,
          },
        },
      };
    },
  };
}

function createAiScenePlanStep(
  stepName: string,
  promptBuilder: PromptBuilder,
): WorkflowStepDefinition {
  return {
    name: stepName,
    async execute(context) {
      const promptContext = buildPromptContext(context);
      const built = promptBuilder(promptContext);
      const requestId = `${context.job.id}:${stepName}:scene_plan`;

      const result = await aiProviderService.generateStructuredOutput({
        prompt: built.prompt,
        systemInstruction: built.systemInstruction,
        schemaName: 'scene_plan',
        schemaDescription: SCENE_PLAN_SCHEMA_DESCRIPTION,
        parse: (raw) =>
          parseScenePlan(raw, {
            maxTotalDurationSeconds: env.AI_MAX_TOTAL_DURATION_SECONDS,
          }),
        requestId,
        temperature: env.AI_TEMPERATURE,
        timeoutMs: env.AI_TIMEOUT_MS,
      });

      return {
        output: {
          sceneCount: result.data.scenes.length,
          scenes: result.data.scenes,
          plan: result.data.scenes.map((scene) => ({
            order: scene.scene_number,
            scene,
            visual: scene.visual_description,
          })),
          _ai: {
            provider: result.provider,
            model: result.model,
            inputTokens: result.usage.inputTokens,
            outputTokens: result.usage.outputTokens,
            totalTokens: result.usage.totalTokens,
            durationMs: result.durationMs,
            finishedAt: result.finishedAt,
            validationStatus: result.validationStatus,
            attempts: result.attempts,
          },
        },
      };
    },
  };
}

export const generalScriptStep = createAiScriptStep(
  'generate_script_mock',
  generalScriptPrompt,
);
export const generalScenePlanStep = createAiScenePlanStep(
  'generate_scene_plan_mock',
  generalScenePlanPrompt,
);
export const dentalScriptStep = createAiScriptStep(
  'generate_dental_script_mock',
  dentalAsmrScriptPrompt,
);
export const dentalScenePlanStep = createAiScenePlanStep(
  'generate_dental_scene_plan_mock',
  dentalAsmrScenePlanPrompt,
);
