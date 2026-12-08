export interface UploadedMediaResult {
  url: string;
  filename: string;
  mimeType: string;
  size: number;
}

export interface UploadMediaInput {
  filename: string;
  mimeType: string;
  buffer: Buffer;
}

export interface IMediaStorageService {
  upload(input: UploadMediaInput): Promise<UploadedMediaResult>;
}
