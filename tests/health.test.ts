import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { listen } from './helpers/http.js';

describe('GET /api/health', () => {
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

  it('returns a healthy success response', async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    assert.equal(response.status, 200);

    const body = (await response.json()) as {
      success: boolean;
      status: string;
      service: string;
      timestamp: string;
      checks: {
        ffmpeg: {
          ready: boolean;
          ffmpegAvailable: boolean;
          ffprobeAvailable: boolean;
        };
      };
    };

    assert.equal(body.success, true);
    assert.ok(body.status === 'healthy' || body.status === 'degraded');
    assert.equal(body.service, env.APP_NAME);
    assert.ok(Number.isFinite(Date.parse(body.timestamp)));
    assert.equal(typeof body.checks.ffmpeg.ready, 'boolean');
    assert.equal(typeof body.checks.ffmpeg.ffmpegAvailable, 'boolean');
    assert.equal(typeof body.checks.ffmpeg.ffprobeAvailable, 'boolean');
    const serialized = JSON.stringify(body);
    assert.equal(serialized.includes('C:\\\\'), false);
    assert.equal(serialized.toLowerCase().includes('ffmpeg.exe'), false);
  });

  it('matches the expected response structure', async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    const body = (await response.json()) as Record<string, unknown>;

    assert.deepEqual(Object.keys(body).sort(), [
      'checks',
      'service',
      'status',
      'success',
      'timestamp',
    ]);
    assert.equal(typeof body.success, 'boolean');
    assert.equal(typeof body.status, 'string');
    assert.equal(typeof body.service, 'string');
    assert.equal(typeof body.timestamp, 'string');
    assert.equal(typeof body.checks, 'object');
  });
});
