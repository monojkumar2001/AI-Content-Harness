import type {
  ImageGenerateRequest,
  ImageGenerateResult,
  ImageProviderInfo,
  ImageProviderName,
} from '../types/image.types.js';

export interface ImageProvider {
  readonly id: ImageProviderName;
  readonly model: string;
  getInfo(): ImageProviderInfo;
  generateImage(request: ImageGenerateRequest): Promise<ImageGenerateResult>;
}
