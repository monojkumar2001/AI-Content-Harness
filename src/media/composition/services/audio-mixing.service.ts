import path from 'node:path';
import { env } from '../../../config/env.js';
import { getFfmpegRunner } from '../../ffmpeg/utils/process-runner.js';
import type { AudioMixPlan } from '../types/composition.types.js';
import { wrapFfmpegError } from '../utils/wrap-ffmpeg.js';
import { assertReadableMediaFile } from '../validation/source-validation.js';

/**
 * Prepare music: loop/trim to video duration, apply fade in/out.
 */
export async function prepareMusicTrack(options: {
  musicPath: string;
  workDir: string;
  durationSeconds: number;
  sampleRate: number;
  fadeInSeconds: number;
  fadeOutSeconds: number;
  loop: boolean;
  signal?: AbortSignal;
}): Promise<string> {
  await assertReadableMediaFile(options.musicPath, 'Background music');
  const runner = getFfmpegRunner();
  const out = path.join(options.workDir, 'music-prepared.wav');
  const fadeIn = Math.min(options.fadeInSeconds, options.durationSeconds / 2);
  const fadeOut = Math.min(options.fadeOutSeconds, options.durationSeconds / 2);
  const fadeOutStart = Math.max(0, options.durationSeconds - fadeOut);

  const filters: string[] = [];
  if (options.loop) {
    // aloop + atrim after decode via stream_loop on input is cleaner
  }
  filters.push(`afade=t=in:st=0:d=${fadeIn.toFixed(3)}`);
  if (fadeOut > 0) {
    filters.push(`afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeOut.toFixed(3)}`);
  }

  const args = ['-y'];
  if (options.loop) {
    args.push('-stream_loop', '-1');
  }
  args.push(
    '-i',
    options.musicPath,
    '-t',
    options.durationSeconds.toFixed(3),
    '-vn',
    '-ac',
    '2',
    '-ar',
    String(options.sampleRate),
    '-af',
    filters.join(','),
    '-c:a',
    'pcm_s16le',
    out,
  );

  try {
    await runner.run('ffmpeg', args, {
      timeoutMs: env.FFMPEG_TIMEOUT_MS,
      ...(options.signal ? { signal: options.signal } : {}),
    });
    return out;
  } catch (error) {
    wrapFfmpegError(error, 'Music preparation failed');
  }
}

/**
 * Mix voiceover + music into one stereo AAC/WAV stream with optional sidechain ducking.
 */
export async function mixAudioTracks(
  plan: AudioMixPlan,
  workDir: string,
  signal?: AbortSignal,
): Promise<string | null> {
  if (!plan.voiceoverPath && !plan.musicPath) {
    return null;
  }

  const runner = getFfmpegRunner();
  const out = path.join(workDir, 'mixed-audio.wav');
  const fadeOut = Math.min(plan.audioFadeOutSeconds, plan.durationSeconds / 2);
  const fadeOutStart = Math.max(0, plan.durationSeconds - fadeOut);

  try {
    if (plan.voiceoverPath && !plan.musicPath) {
      const af = [
        `volume=${plan.voiceoverVolume}`,
        fadeOut > 0 ? `afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeOut.toFixed(3)}` : null,
        `apad=whole_dur=${plan.durationSeconds.toFixed(3)}`,
        `atrim=0:${plan.durationSeconds.toFixed(3)}`,
      ]
        .filter(Boolean)
        .join(',');
      await runner.run(
        'ffmpeg',
        [
          '-y',
          '-i',
          plan.voiceoverPath,
          '-t',
          plan.durationSeconds.toFixed(3),
          '-af',
          af,
          '-ac',
          '2',
          '-ar',
          String(plan.sampleRate),
          '-c:a',
          'pcm_s16le',
          out,
        ],
        {
          timeoutMs: env.FFMPEG_TIMEOUT_MS,
          ...(signal ? { signal } : {}),
        },
      );
      return out;
    }

    if (!plan.voiceoverPath && plan.musicPath) {
      const af = [
        `volume=${plan.musicVolume}`,
        fadeOut > 0 ? `afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeOut.toFixed(3)}` : null,
      ]
        .filter(Boolean)
        .join(',');
      await runner.run(
        'ffmpeg',
        [
          '-y',
          '-i',
          plan.musicPath,
          '-t',
          plan.durationSeconds.toFixed(3),
          '-af',
          af,
          '-ac',
          '2',
          '-ar',
          String(plan.sampleRate),
          '-c:a',
          'pcm_s16le',
          out,
        ],
        {
          timeoutMs: env.FFMPEG_TIMEOUT_MS,
          ...(signal ? { signal } : {}),
        },
      );
      return out;
    }

    // Both: duck music under voiceover when enabled.
    const vo = plan.voiceoverPath!;
    const music = plan.musicPath!;
    let filterComplex: string;

    if (plan.duckingEnabled) {
      // sidechaincompress: music is compressed when VO is active.
      filterComplex = [
        `[0:a]volume=${plan.voiceoverVolume},apad=whole_dur=${plan.durationSeconds.toFixed(3)},atrim=0:${plan.durationSeconds.toFixed(3)}[vo]`,
        `[1:a]volume=${plan.musicVolume},atrim=0:${plan.durationSeconds.toFixed(3)}[mus]`,
        `[mus][vo]sidechaincompress=threshold=${plan.duckingThreshold}:ratio=${plan.duckingRatio}:attack=${plan.duckingAttackMs}:release=${plan.duckingReleaseMs}[ducked]`,
        `[vo][ducked]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[mix]`,
        fadeOut > 0
          ? `[mix]afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeOut.toFixed(3)}[out]`
          : `[mix]anull[out]`,
      ].join(';');
    } else {
      filterComplex = [
        `[0:a]volume=${plan.voiceoverVolume},apad=whole_dur=${plan.durationSeconds.toFixed(3)},atrim=0:${plan.durationSeconds.toFixed(3)}[vo]`,
        `[1:a]volume=${plan.musicVolume},atrim=0:${plan.durationSeconds.toFixed(3)}[mus]`,
        `[vo][mus]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[mix]`,
        fadeOut > 0
          ? `[mix]afade=t=out:st=${fadeOutStart.toFixed(3)}:d=${fadeOut.toFixed(3)}[out]`
          : `[mix]anull[out]`,
      ].join(';');
    }

    await runner.run(
      'ffmpeg',
      [
        '-y',
        '-i',
        vo,
        '-i',
        music,
        '-filter_complex',
        filterComplex,
        '-map',
        '[out]',
        '-ac',
        '2',
        '-ar',
        String(plan.sampleRate),
        '-c:a',
        'pcm_s16le',
        '-t',
        plan.durationSeconds.toFixed(3),
        out,
      ],
      {
        timeoutMs: env.FFMPEG_TIMEOUT_MS,
        ...(signal ? { signal } : {}),
      },
    );
    return out;
  } catch (error) {
    wrapFfmpegError(error, 'Audio mixing failed');
  }
}
