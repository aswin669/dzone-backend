import crypto from 'crypto';

import type {
  IMediaStorageService,
  UploadedMediaResult,
  UploadMediaInput,
} from '../domain/services/IMediaStorageService';
import { AppError, BadRequestError } from '../utils/errors';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  'image/avif',
]);

export class CloudinaryMediaStorageService implements IMediaStorageService {
  constructor(
    private readonly cloudName: string,
    private readonly apiKey: string,
    private readonly apiSecret: string,
    private readonly folder = 'dzone',
  ) {}

  async upload(input: UploadMediaInput): Promise<UploadedMediaResult> {
    const isPdf = input.allowDocuments === true && input.mimeType === 'application/pdf';
    if (!isPdf && !ALLOWED_MIME_TYPES.has(input.mimeType)) {
      throw new BadRequestError(
        `Unsupported file type: ${input.mimeType}. Allowed: jpeg, png, webp, gif, svg, avif.`,
      );
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const folder = input.folder ? `${this.folder}/${input.folder}` : this.folder;
    const paramsToSign = `folder=${folder}&timestamp=${timestamp}${this.apiSecret}`;
    const signature = crypto
      .createHash('sha1')
      .update(paramsToSign)
      .digest('hex');

    const form = new FormData();
    const blob = new Blob([new Uint8Array(input.buffer)], {
      type: input.mimeType,
    });
    form.append('file', blob, input.filename);
    form.append('api_key', this.apiKey);
    form.append('timestamp', String(timestamp));
    form.append('folder', folder);
    form.append('signature', signature);

    // PDFs are stored as raw files so they download as documents.
    const endpoint = `https://api.cloudinary.com/v1_1/${this.cloudName}/${isPdf ? 'raw' : 'image'}/upload`;
    const response = await fetch(endpoint, {
      method: 'POST',
      body: form,
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new AppError(
        `Cloudinary upload failed: ${errorText}`,
        502,
        'UPLOAD_PROVIDER_ERROR',
      );
    }

    const json = (await response.json()) as {
      secure_url: string;
      public_id: string;
      bytes: number;
    };

    return {
      url: json.secure_url,
      filename: json.public_id,
      mimeType: input.mimeType,
      size: json.bytes ?? input.buffer.length,
    };
  }
}
