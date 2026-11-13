import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import { createApp } from '../src/app.js';
import { AppError } from '../src/core/errors/AppError.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { notFound } from '../src/middleware/notFound.js';
import { listen } from './helpers/http.js';

describe('HTTP error handling', () => {
  describe('unknown routes', () => {
    let baseUrl = '';
    let close: (() => Promise<void>) | undefined;

    before(async () => {
      const server = await listen(createApp());
      baseUrl = server.baseUrl;
      close = server.close;
    });

    after(async () => {
      await close?.();
    });

    it('returns a structured 404 for unknown routes', async () => {
      const response = await fetch(`${baseUrl}/api/does-not-exist`);
      assert.equal(response.status, 404);

      const body = (await response.json()) as {
        success: boolean;
        error: { code: string; message: string };
      };

      assert.equal(body.success, false);
      assert.equal(body.error.code, 'NOT_FOUND');
      assert.match(body.error.message, /not found/i);
    });
  });

  describe('AppError handling', () => {
    let baseUrl = '';
    let close: (() => Promise<void>) | undefined;

    before(async () => {
      const app = express();
      app.get('/boom', () => {
        throw new AppError(400, 'Invalid payload', {
          code: 'INVALID_PAYLOAD',
          details: { field: 'topic' },
        });
      });
      app.use(notFound);
      app.use(errorHandler);

      const server = await listen(app);
      baseUrl = server.baseUrl;
      close = server.close;
    });

    after(async () => {
      await close?.();
    });

    it('maps AppError to a structured JSON error response', async () => {
      const response = await fetch(`${baseUrl}/boom`);
      assert.equal(response.status, 400);

      const body = (await response.json()) as {
        success: boolean;
        error: { code: string; message: string; details: { field: string } };
      };

      assert.equal(body.success, false);
      assert.equal(body.error.code, 'INVALID_PAYLOAD');
      assert.equal(body.error.message, 'Invalid payload');
      assert.equal(body.error.details.field, 'topic');
    });
  });
});
