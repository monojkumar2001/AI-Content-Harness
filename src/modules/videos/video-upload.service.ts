import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../../config/env.js';
import { AppError } from '../../core/errors/AppError.js';
import { getAssetsByProject } from '../../database/repositories/asset.repository.js';
import { getProjectById } from '../../database/repositories/project.repository.js';
import { detectFfmpegAvailability, probeMedia } from '../../media/ffmpeg/index.js';
import { MOCK_VIDEO_FIXTURE } from '../../providers/video/providers/mock-video.provider.js';
import { hasMp4FtypSignature } from '../../providers/video/validation/video-file.js';
import { storageRoot } from '../../storage/paths.js';
import { assertUuid } from '../../utils/ids.js';
import { parseJson } from '../../utils/json.js';
import { assetService, serializeAsset } from '../assets/asset.service.js';

const MP4_MIME = new Set(['video/mp4', 'application/mp4', 'video/quicktime']);

function isSourceVideoMetadata(metadata: Record<string, unknown> | null): boolean {
  if (!metadata) return false;
  return metadata.role === 'source_video' || metadata.assetRole === 'source_video';
}

function looksLikeMockFixture(bytes: Buffer): boolean {
  if (bytes.equals(MOCK_VIDEO_FIXTURE)) return true;
  return bytes.includes(Buffer.from('MOCKVIDEO'));
}

export function listUploadedVideos(projectId: string) {
  assertUuid(projectId, 'projectId');
  const project = getProjectById(projectId);
  if (!project) {
    throw new AppError(404, 'Project not found', { code: 'PROJECT_NOT_FOUND' });
  }
  return getAssetsByProject(projectId)
    .filter((asset) => {
      if (asset.file_type !== 'video') return false;
      const metadata = asset.metadata
        ? parseJson<Record<string, unknown>>(asset.metadata, {})
        : {};
      return isSourceVideoMetadata(metadata);
    })
    .map(serializeAsset);
}

export async function saveUploadedVideo(options: {
  projectId: string;
  originalFilename: string;
  mimeType: string;
  tempPath: string;
}): Promise<ReturnType<typeof serializeAsset>> {
  assertUuid(options.projectId, 'projectId');
  const project = getProjectById(options.projectId);
  if (!project) {
    throw new AppError(404, 'Project not found', { code: 'PROJECT_NOT_FOUND' });
  }

  const original = options.originalFilename.toLowerCase();
  if (!original.endsWith('.mp4')) {
    throw new AppError(400, 'Only MP4 uploads are allowed', { code: 'INVALID_VIDEO_UPLOAD' });
  }
  if (options.mimeType && !MP4_MIME.has(options.mimeType) && options.mimeType !== 'application/octet-stream') {
    throw new AppError(400, 'Only MP4 uploads are allowed', { code: 'INVALID_VIDEO_UPLOAD' });
  }

  const bytes = await readFile(options.tempPath);
  if (bytes.byteLength > env.VIDEO_UPLOAD_MAX_BYTES) {
    throw new AppError(400, 'Video exceeds maximum upload size of 100MB', {
      code: 'VIDEO_TOO_LARGE',
      details: { maxBytes: env.VIDEO_UPLOAD_MAX_BYTES, fileSize: bytes.byteLength },
    });
  }
  if (!hasMp4FtypSignature(bytes) || looksLikeMockFixture(bytes)) {
    throw new AppError(400, 'Upload must be a real MP4 video (mock fixtures are rejected)', {
      code: 'INVALID_VIDEO_UPLOAD',
    });
  }

  const availability = await detectFfmpegAvailability();
  if (!availability.ready) {
    throw new AppError(503, 'FFprobe is required to validate uploaded videos', {
      code: 'FFPROBE_UNAVAILABLE',
    });
  }

  const probe = await probeMedia(options.tempPath);
  if (!probe.hasVideo || !(probe.durationSeconds > 0) || !probe.width || !probe.height) {
    throw new AppError(400, 'Upload is not a valid playable video', {
      code: 'INVALID_VIDEO_UPLOAD',
      details: {
        hasVideo: probe.hasVideo,
        durationSeconds: probe.durationSeconds,
        width: probe.width,
        height: probe.height,
      },
    });
  }

  const filename = `${uuidv4()}.mp4`;
  const relativeDir = path.posix.join(options.projectId, 'uploads');
  const destDir = path.join(storageRoot(), options.projectId, 'uploads');
  await mkdir(destDir, { recursive: true });
  const destAbs = path.join(destDir, filename);
  try {
    await rename(options.tempPath, destAbs);
  } catch {
    await writeFile(destAbs, bytes);
    await rm(options.tempPath, { force: true }).catch(() => undefined);
  }

  return assetService.create({
    projectId: options.projectId,
    jobId: null,
    filename,
    originalFilename: options.originalFilename,
    filePath: path.posix.join(relativeDir, filename),
    fileType: 'video',
    mimeType: 'video/mp4',
    fileSize: bytes.byteLength,
    metadata: {
      role: 'source_video',
      assetRole: 'source_video',
      durationSeconds: probe.durationSeconds,
      width: probe.width,
      height: probe.height,
      fps: probe.fps,
      hasAudio: probe.hasAudio,
      isMockFixture: false,
      provider: 'upload',
    },
  });
}
