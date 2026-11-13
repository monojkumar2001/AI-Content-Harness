import { Router } from 'express';
import multer from 'multer';
import os from 'node:os';
import path from 'node:path';
import { env } from '../../config/env.js';
import { AppError } from '../../core/errors/AppError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { videoController } from './video.controller.js';

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, os.tmpdir()),
    filename: (_req, file, cb) => {
      const safe = path.basename(file.originalname).replace(/[^\w.\-]+/g, '_');
      cb(null, `upload-${Date.now()}-${safe}`);
    },
  }),
  limits: { fileSize: env.VIDEO_UPLOAD_MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const name = file.originalname.toLowerCase();
    if (!name.endsWith('.mp4')) {
      cb(
        new AppError(400, 'Only MP4 uploads are allowed', {
          code: 'INVALID_VIDEO_UPLOAD',
        }),
      );
      return;
    }
    cb(null, true);
  },
});

export const videoRoutes = Router();

videoRoutes.post(
  '/videos/upload',
  requireAuth,
  (req, res, next) => {
    upload.single('video')(req, res, (error: unknown) => {
      if (error instanceof multer.MulterError) {
        if (error.code === 'LIMIT_FILE_SIZE') {
          next(
            new AppError(400, 'Video exceeds maximum upload size of 100MB', {
              code: 'VIDEO_TOO_LARGE',
            }),
          );
          return;
        }
        next(
          new AppError(400, error.message, {
            code: 'INVALID_VIDEO_UPLOAD',
          }),
        );
        return;
      }
      if (error) {
        next(error);
        return;
      }
      next();
    });
  },
  asyncHandler(async (req, res) => {
    await videoController.upload(req, res);
  }),
);

videoRoutes.get(
  '/projects/:id/videos',
  requireAuth,
  asyncHandler(async (req, res) => {
    videoController.listByProject(req, res);
  }),
);
