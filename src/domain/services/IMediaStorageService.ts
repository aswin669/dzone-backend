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
  /** Sub-folder, e.g. "applications". */
  folder?: string;
  /** Also accept PDF documents (application/pdf). */
  allowDocuments?: boolean;
}

export interface IMediaStorageService {
  upload(input: UploadMediaInput): Promise<UploadedMediaResult>;
}
