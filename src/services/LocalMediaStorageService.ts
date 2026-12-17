import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';

import type {
  IMediaStorageService,
  UploadedMediaResult,
  UploadMediaInput,
} from '../domain/services/IMediaStorageService';
import { BadRequestError } from '../utils/errors';

const ALLOWED_MIME_TYPES = new Map<string, string>([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
  ['image/svg+xml', '.svg'],
  ['image/avif', '.avif'],
]);

export class LocalMediaStorageService implements IMediaStorageService {
  constructor(
    private readonly uploadDir: string,
    private readonly publicBaseUrl: string,
  ) {}

  async upload(input: UploadMediaInput): Promise<UploadedMediaResult> {
    const ext =
      input.allowDocuments && input.mimeType === 'application/pdf'
        ? '.pdf'
        : ALLOWED_MIME_TYPES.get(input.mimeType);
    if (!ext) {
      throw new BadRequestError(
        `Unsupported file type: ${input.mimeType}. Allowed: jpeg, png, webp, gif, svg, avif.`,
      );
    }

    const sub = input.folder ? input.folder.replace(/[^a-zA-Z0-9_-]/g, '') : '';
    const dir = sub ? path.join(this.uploadDir, sub) : this.uploadDir;
    await fs.mkdir(dir, { recursive: true });

    const safeStem = path
      .basename(input.filename, path.extname(input.filename))
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .slice(0, 40);
    const uniqueName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}-${safeStem || 'image'}${ext}`;
    const targetPath = path.join(dir, uniqueName);

    await fs.writeFile(targetPath, input.buffer);

    const base = this.publicBaseUrl.replace(/\/+$/, '');
    return {
      url: `${base}/uploads/${sub ? `${sub}/` : ''}${uniqueName}`,
      filename: uniqueName,
      mimeType: input.mimeType,
      size: input.buffer.length,
    };
  }
}
