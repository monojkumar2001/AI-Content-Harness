import { Router } from 'express';
import multer from 'multer';
import os from 'node:os';
import path from 'node:path';
import { env } from '../../config/env.js';
import { AppError } from '../../core/errors/AppError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { requireAuth } from '../auth/auth.middleware.js';
import { characterController } from './character.controller.js';

const ALLOWED = /\.(png|jpe?g|webp)$/i;

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, os.tmpdir()),
    filename: (_req, file, cb) => {
      const safe = path.basename(file.originalname).replace(/[^\w.\-]+/g, '_');
      cb(null, `character-${Date.now()}-${safe}`);
    },
  }),
  limits: { fileSize: env.IMAGE_MAX_FILE_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED.test(file.originalname)) {
      cb(
        new AppError(400, 'Upload a PNG, JPEG, or WebP character image', {
          code: 'INVALID_CHARACTER_UPLOAD',
        }),
      );
      return;
    }
    cb(null, true);
  },
});

export const characterRoutes = Router();

characterRoutes.post(
  '/characters/upload',
  requireAuth,
  (req, res, next) => {
    upload.single('image')(req, res, (error: unknown) => {
      if (error instanceof multer.MulterError) {
        if (error.code === 'LIMIT_FILE_SIZE') {
          next(
            new AppError(400, 'Character image exceeds maximum upload size', {
              code: 'CHARACTER_IMAGE_TOO_LARGE',
            }),
          );
          return;
        }
        next(
          new AppError(400, error.message, {
            code: 'INVALID_CHARACTER_UPLOAD',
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
    await characterController.upload(req, res);
  }),
);

characterRoutes.get(
  '/projects/:id/characters',
  requireAuth,
  asyncHandler(async (req, res) => {
    characterController.listByProject(req, res);
  }),
);
