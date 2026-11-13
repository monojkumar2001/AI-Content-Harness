import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { AppError } from '../../core/errors/AppError.js';
import { getJobById } from '../../database/repositories/job.repository.js';
import { getProjectById } from '../../database/repositories/project.repository.js';
import { assetService } from '../assets/asset.service.js';
import { writeMusicAssetFile } from '../../providers/tts/storage/tts-storage.js';
import {
  detectAudioFormat,
  mimeTypeForAudioFormat,
  validateAudioBytes,
} from '../../providers/tts/validation/audio-file.js';
import { env } from '../../config/env.js';
import { assertUuid } from '../../utils/ids.js';

const assignMusicSchema = z.object({
  projectId: z.string().uuid(),
  jobId: z.string().uuid(),
  title: z.string().trim().min(1).max(200),
  source: z.string().trim().min(1).max(500),
  licenseType: z.string().trim().min(1).max(120),
  attribution: z.string().trim().max(500).optional(),
  originalFilename: z.string().trim().min(1).max(200).optional(),
  // Base64 payload — never accept remote URLs as trusted input.
  fileBase64: z.string().min(1),
});

export class MusicService {
  async assignMusicAsset(raw: unknown) {
    const input = assignMusicSchema.parse(raw);
    assertUuid(input.projectId, 'projectId');
    assertUuid(input.jobId, 'jobId');

    const project = getProjectById(input.projectId);
    if (!project) throw new AppError(404, 'Project not found', { code: 'PROJECT_NOT_FOUND' });
    const job = getJobById(input.jobId);
    if (!job) throw new AppError(404, 'Job not found', { code: 'JOB_NOT_FOUND' });
    if (job.project_id !== input.projectId) {
      throw new AppError(400, 'Job does not belong to project', { code: 'JOB_PROJECT_MISMATCH' });
    }

    const bytes = Buffer.from(input.fileBase64, 'base64');
    const validated = validateAudioBytes(bytes, { maxBytes: env.TTS_MAX_AUDIO_FILE_BYTES });
    const format = validated.format;
    const filename = `music-${uuidv4()}.${format === 'mp3' ? 'mp3' : format}`;
    const written = await writeMusicAssetFile({
      projectId: input.projectId,
      jobId: input.jobId,
      filename,
      bytes,
    });

    return assetService.create({
      projectId: input.projectId,
      jobId: input.jobId,
      filename: written.filename,
      originalFilename: path.basename(input.originalFilename ?? written.filename),
      filePath: written.relativePath,
      fileType: 'audio',
      mimeType: mimeTypeForAudioFormat(format),
      fileSize: validated.fileSize,
      metadata: {
        assetRole: 'background_music',
        title: input.title,
        source: input.source,
        licenseType: input.licenseType,
        attribution: input.attribution ?? null,
        format,
        detectedFormat: detectAudioFormat(bytes),
        fileSize: validated.fileSize,
        isMockFixture: false,
        // License claims are stored as supplied by the caller; not independently verified.
        licenseVerified: false,
      },
    });
  }
}

export const musicService = new MusicService();
