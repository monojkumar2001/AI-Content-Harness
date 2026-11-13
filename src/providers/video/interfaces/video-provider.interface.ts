import type {
  VideoGenerateRequest,
  VideoGenerateResult,
  VideoProviderInfo,
  VideoProviderName,
} from '../types/video.types.js';

export interface VideoProvider {
  readonly id: VideoProviderName;
  readonly model: string;
  getInfo(): VideoProviderInfo;
  generateVideo(request: VideoGenerateRequest): Promise<VideoGenerateResult>;
}
