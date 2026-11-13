import { getAssetsByJob } from '../../database/repositories/asset.repository.js';
import { getJobById } from '../../database/repositories/job.repository.js';
import { getJobStepsByJob } from '../../database/repositories/job-step.repository.js';
import type { AssetRow } from '../../database/types.js';
import { parseJson } from '../../utils/json.js';
import type {
  MissingReviewAsset,
  OptionalReviewAsset,
  ReviewAssetRef,
  ReviewPackage,
} from './review.types.js';

function meta(asset: AssetRow): Record<string, unknown> {
  return asset.metadata ? parseJson<Record<string, unknown>>(asset.metadata, {}) : {};
}

function toRef(asset: AssetRow): ReviewAssetRef {
  const metadata = meta(asset);
  // Never expose filesystem paths in the public package.
  const safeMeta = { ...metadata };
  delete safeMeta.absolutePath;
  delete safeMeta.filePath;
  delete safeMeta.path;
  return {
    assetId: asset.id,
    filename: asset.filename,
    fileType: asset.file_type,
    mimeType: asset.mime_type,
    fileSize: asset.file_size,
    metadata: safeMeta,
    available: true,
  };
}

function missing(reason: string): MissingReviewAsset {
  return { available: false, reason };
}

function roleOf(asset: AssetRow): string | null {
  const m = meta(asset);
  if (typeof m.assetRole === 'string') return m.assetRole;
  if (typeof m.asset_role === 'string') return m.asset_role;
  return null;
}

function findScriptAndScenes(jobId: string): {
  script: string | null;
  description: string | null;
  hashtags: string[] | null;
  scenes: unknown[] | null;
} {
  const steps = getJobStepsByJob(jobId);
  let script: string | null = null;
  let description: string | null = null;
  let hashtags: string[] | null = null;
  let scenes: unknown[] | null = null;

  for (const step of steps) {
    if (step.status !== 'completed' || !step.output_data) continue;
    const output = parseJson<Record<string, unknown>>(step.output_data, {});
    if (!script && typeof output.script === 'string' && output.script.trim()) {
      script = output.script;
    }
    if (!description && typeof output.description === 'string') {
      description = output.description;
    }
    if (!hashtags && Array.isArray(output.hashtags)) {
      hashtags = output.hashtags.filter((h): h is string => typeof h === 'string');
    }
    // Nested AI payload shapes from Phase 4+
    const nestedScript = output.script;
    if (!script && nestedScript && typeof nestedScript === 'object') {
      const s = nestedScript as Record<string, unknown>;
      if (typeof s.body === 'string') script = s.body;
      else if (typeof s.text === 'string') script = s.text;
      if (!description && typeof s.description === 'string') description = s.description;
      if (!hashtags && Array.isArray(s.hashtags)) {
        hashtags = s.hashtags.filter((h): h is string => typeof h === 'string');
      }
    }
    if (!scenes && Array.isArray(output.scenes) && output.scenes.length > 0) {
      scenes = output.scenes;
    }
  }

  return { script, description, hashtags, scenes };
}

export function buildReviewPackage(options: {
  projectId: string;
  jobId: string;
  renderedAssetId: string;
}): ReviewPackage {
  const warnings: string[] = [];
  const job = getJobById(options.jobId);
  if (!job || job.project_id !== options.projectId) {
    warnings.push('Job/project mismatch while building review package');
  }

  const assets = getAssetsByJob(options.jobId).filter(
    (a) => a.project_id === options.projectId,
  );

  const renderedRow = assets.find((a) => a.id === options.renderedAssetId);
  let rendered: OptionalReviewAsset;
  let durationSeconds: number | null = null;
  let width: number | null = null;
  let height: number | null = null;
  let fps: number | null = null;
  let hasAudio: boolean | null = null;
  let hasSubtitleStream: boolean | null = null;
  let subtitleMode: string | null = null;
  let validationStatus: string | null = null;
  let isMockFixture = false;
  let voiceoverEnabled: boolean | null = null;
  let musicEnabled: boolean | null = null;
  let subtitlesEnabled: boolean | null = null;

  if (!renderedRow) {
    rendered = missing('Rendered asset not found for this job');
    warnings.push('Rendered video asset missing from job assets');
  } else {
    const m = meta(renderedRow);
    if (roleOf(renderedRow) !== 'rendered_video') {
      warnings.push('Referenced asset is not tagged as rendered_video');
    }
    rendered = toRef(renderedRow);
    durationSeconds =
      typeof m.durationSeconds === 'number'
        ? m.durationSeconds
        : typeof m.duration_seconds === 'number'
          ? m.duration_seconds
          : null;
    width = typeof m.width === 'number' ? m.width : null;
    height = typeof m.height === 'number' ? m.height : null;
    fps = typeof m.fps === 'number' ? m.fps : null;
    hasAudio = typeof m.hasAudio === 'boolean' ? m.hasAudio : null;
    hasSubtitleStream =
      typeof m.hasSubtitleStream === 'boolean' ? m.hasSubtitleStream : null;
    subtitleMode = typeof m.subtitleMode === 'string' ? m.subtitleMode : null;
    validationStatus =
      typeof m.validationStatus === 'string' ? m.validationStatus : null;
    isMockFixture = m.isMockFixture === true || m.mockFixture === true;
    voiceoverEnabled =
      typeof m.voiceoverEnabled === 'boolean' ? m.voiceoverEnabled : null;
    musicEnabled = typeof m.musicEnabled === 'boolean' ? m.musicEnabled : null;
    subtitlesEnabled =
      typeof m.subtitlesEnabled === 'boolean' ? m.subtitlesEnabled : null;
  }

  const sceneImages: ReviewAssetRef[] = [];
  const sceneVideos: ReviewAssetRef[] = [];
  const voiceovers: ReviewAssetRef[] = [];
  let backgroundMusic: OptionalReviewAsset = missing('No background music assigned');
  let subtitleAsset: OptionalReviewAsset = missing('No subtitle asset available');
  let subtitleFormat: string | null = null;

  for (const asset of assets) {
    const m = meta(asset);
    const role = roleOf(asset);
    if (role === 'rendered_video' || role === 'final_video') continue;

    if (asset.file_type === 'image') {
      sceneImages.push(toRef(asset));
      continue;
    }
    if (asset.file_type === 'video' && role !== 'rendered_video') {
      // Scene clips typically lack assetRole or are not final/rendered.
      if (role == null || role === 'scene_video') {
        sceneVideos.push(toRef(asset));
      }
      continue;
    }
    if (role === 'voiceover') {
      voiceovers.push(toRef(asset));
      continue;
    }
    if (role === 'background_music') {
      backgroundMusic = toRef(asset);
      continue;
    }
    if (role === 'subtitles') {
      subtitleAsset = toRef(asset);
      subtitleFormat =
        typeof m.format === 'string'
          ? m.format
          : asset.filename.toLowerCase().endsWith('.vtt')
            ? 'vtt'
            : 'srt';
    }
  }

  if (sceneImages.length === 0) warnings.push('No scene image assets found');
  if (sceneVideos.length === 0) warnings.push('No scene video assets found');
  if (voiceovers.length === 0 && voiceoverEnabled !== false) {
    warnings.push('No voiceover assets found');
  }

  const contentMeta = findScriptAndScenes(options.jobId);
  if (!contentMeta.script) warnings.push('Script metadata not found in completed steps');
  if (!contentMeta.scenes) warnings.push('Scene plan not found in completed steps');

  return {
    video: {
      rendered,
      durationSeconds,
      width,
      height,
      fps,
      hasAudio,
      hasSubtitleStream,
      subtitleMode,
      validationStatus,
      isMockFixture,
    },
    content: {
      title: job?.title ?? null,
      topic: job?.topic ?? null,
      description: contentMeta.description,
      hashtags: contentMeta.hashtags,
      script: contentMeta.script,
      scenePlan: contentMeta.scenes,
      sceneImages,
      sceneVideos,
    },
    audio: {
      voiceovers,
      backgroundMusic,
      voiceoverEnabled,
      musicEnabled,
    },
    subtitles: {
      asset: subtitleAsset,
      format: subtitleFormat,
      subtitleMode,
      subtitlesEnabled,
    },
    warnings,
  };
}
