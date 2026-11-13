import { env } from '../../config/env.js';
import {
  getCachedFfmpegAvailability,
  getFfmpegPublicStatus,
} from '../../media/ffmpeg/index.js';

export interface HealthStatus {
  success: true;
  status: 'healthy' | 'degraded';
  service: string;
  timestamp: string;
  checks: {
    ffmpeg: {
      ready: boolean;
      ffmpegAvailable: boolean;
      ffprobeAvailable: boolean;
    };
  };
}

export class HealthService {
  async getStatus(): Promise<HealthStatus> {
    // Prefer cached availability to avoid blocking every health poll on process spawn.
    const cached = getCachedFfmpegAvailability();
    const ffmpeg = cached
      ? {
          ready: cached.ready,
          ffmpegAvailable: cached.ffmpegAvailable,
          ffprobeAvailable: cached.ffprobeAvailable,
        }
      : await getFfmpegPublicStatus();

    return {
      success: true,
      status: ffmpeg.ready ? 'healthy' : 'degraded',
      service: env.APP_NAME,
      timestamp: new Date().toISOString(),
      checks: { ffmpeg },
    };
  }
}

export const healthService = new HealthService();
