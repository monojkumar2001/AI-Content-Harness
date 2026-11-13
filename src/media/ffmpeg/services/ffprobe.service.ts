import { FfmpegError } from '../errors/ffmpeg.error.js';
import type { ProbeResult, ProbeStream } from '../types/ffmpeg.types.js';
import { getFfmpegRunner } from '../utils/process-runner.js';

function parseFps(rate: string | null | undefined): number | null {
  if (!rate || rate === '0/0') return null;
  if (rate.includes('/')) {
    const [num, den] = rate.split('/');
    const n = Number(num);
    const d = Number(den);
    if (!Number.isFinite(n) || !Number.isFinite(d) || d === 0) return null;
    return n / d;
  }
  const value = Number(rate);
  return Number.isFinite(value) ? value : null;
}

export async function probeMedia(filePath: string, options?: {
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<ProbeResult> {
  const runner = getFfmpegRunner();
  const result = await runner.run(
    'ffprobe',
    [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      filePath,
    ],
    {
      ...(options?.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      ...(options?.signal ? { signal: options.signal } : {}),
    },
  );

  let parsed: {
    format?: {
      format_name?: string;
      duration?: string;
      size?: string;
      bit_rate?: string;
    };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      avg_frame_rate?: string;
      duration?: string;
    }>;
  };

  try {
    parsed = JSON.parse(result.stdout) as typeof parsed;
  } catch (error) {
    throw new FfmpegError('INVALID_OUTPUT', 'FFprobe returned invalid JSON', {
      retryable: true,
      cause: error,
      details: { stdoutTail: result.stdout.slice(0, 500) },
    });
  }

  const streams: ProbeStream[] = (parsed.streams ?? []).map((stream) => {
    const codecType =
      stream.codec_type === 'video'
        ? 'video'
        : stream.codec_type === 'audio'
          ? 'audio'
          : stream.codec_type === 'subtitle'
            ? 'subtitle'
            : 'other';
    return {
      codecType,
      codecName: stream.codec_name ?? null,
      width: stream.width ?? null,
      height: stream.height ?? null,
      avgFrameRate: stream.avg_frame_rate ?? null,
      durationSeconds: stream.duration ? Number(stream.duration) : null,
    };
  });

  const video = streams.find((s) => s.codecType === 'video');
  const audio = streams.find((s) => s.codecType === 'audio');
  const subtitle = streams.find((s) => s.codecType === 'subtitle');
  const durationSeconds = Number(parsed.format?.duration ?? video?.durationSeconds ?? 0);
  const sizeBytes = Number(parsed.format?.size ?? 0);

  return {
    formatName: parsed.format?.format_name ?? null,
    durationSeconds: Number.isFinite(durationSeconds) ? durationSeconds : 0,
    sizeBytes: Number.isFinite(sizeBytes) ? sizeBytes : 0,
    bitRate: parsed.format?.bit_rate ? Number(parsed.format.bit_rate) : null,
    streams,
    hasVideo: Boolean(video),
    hasAudio: Boolean(audio),
    hasSubtitles: Boolean(subtitle),
    width: video?.width ?? null,
    height: video?.height ?? null,
    fps: parseFps(video?.avgFrameRate),
  };
}
