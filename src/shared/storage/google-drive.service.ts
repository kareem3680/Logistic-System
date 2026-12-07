import {
  Injectable,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { google, type drive_v3 } from 'googleapis';
import { PassThrough } from 'node:stream';
import type { Env } from '../../config/env.js';

/** A file stored on Drive, as the documents arrays keep it. */
export interface StoredDocument {
  fileId: string;
  viewLink: string;
  downloadLink: string;
}

export interface UploadedFile {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
}

const RETRYABLE = new Set([429, 500, 503]);

/**
 * Google Drive storage for uploaded PDFs, as the Express app used it: an OAuth client with a refresh token, files
 * in GOOGLE_DRIVE_FOLDER_ID, each shared as "anyone with the link can view" so the stored links open without a
 * Google account.
 */
@Injectable()
export class GoogleDriveService {
  private readonly logger = new Logger(GoogleDriveService.name);
  private readonly drive?: drive_v3.Drive;
  private readonly folderId?: string;

  constructor(config: ConfigService<Env, true>) {
    const clientId = config.get('GOOGLE_CLIENT_ID', { infer: true });
    const refreshToken = config.get('GOOGLE_REFRESH_TOKEN', { infer: true });
    this.folderId = config.get('GOOGLE_DRIVE_FOLDER_ID', { infer: true });
    if (!clientId || !refreshToken) return;

    const auth = new google.auth.OAuth2(
      clientId,
      config.get('GOOGLE_CLIENT_SECRET', { infer: true }),
      config.get('GOOGLE_REDIRECT_URI', { infer: true }),
    );
    auth.setCredentials({ refresh_token: refreshToken });
    this.drive = google.drive({ version: 'v3', auth });
  }

  /** Uploads the files in parallel; if any fails, the ones already stored are deleted again. */
  async upload(files: readonly UploadedFile[]): Promise<StoredDocument[]> {
    const drive = this.client();
    const results = await Promise.allSettled(
      files.map((file) => this.uploadOne(drive, file)),
    );
    const stored = results.flatMap((r) =>
      r.status === 'fulfilled' ? [r.value] : [],
    );
    const failed = results.find(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );
    if (failed) {
      await this.removeQuietly(stored.map((doc) => doc.fileId));
      throw failed.reason;
    }
    return stored;
  }

  /** Deletes files, logging (not throwing) the ones Drive refuses: used to undo an upload. */
  async removeQuietly(fileIds: readonly string[]): Promise<void> {
    if (!fileIds.length || !this.drive) return;
    const drive = this.drive;
    const results = await Promise.allSettled(
      fileIds.map((fileId) => drive.files.delete({ fileId })),
    );
    const failed = fileIds.filter((_, i) => results[i]?.status === 'rejected');
    if (failed.length)
      this.logger.error(`Could not delete Drive files: ${failed.join(', ')}`);
  }

  private client(): drive_v3.Drive {
    if (!this.drive)
      throw new ServiceUnavailableException(
        '🚫 File storage is not configured',
      );
    return this.drive;
  }

  private async uploadOne(
    drive: drive_v3.Drive,
    file: UploadedFile,
  ): Promise<StoredDocument> {
    const name = file.originalname.replace(/[^\w.-]/g, '_');
    const mimeType = file.mimetype || 'application/pdf';
    try {
      const created = await this.retry(() => {
        const body = new PassThrough();
        body.end(file.buffer);
        return drive.files.create({
          requestBody: {
            name,
            mimeType,
            ...(this.folderId ? { parents: [this.folderId] } : {}),
          },
          media: { mimeType, body },
          fields: 'id',
        });
      });
      const fileId = created.data.id;
      if (!fileId) throw new Error('Drive returned no file id');
      await drive.permissions.create({
        fileId,
        requestBody: { role: 'reader', type: 'anyone' },
      });
      const { data } = await drive.files.get({
        fileId,
        fields: 'webViewLink, webContentLink',
      });
      return {
        fileId,
        viewLink: data.webViewLink ?? '',
        downloadLink: data.webContentLink ?? '',
      };
    } catch (error) {
      this.logger.error(
        `Drive upload failed for "${name}": ${(error as Error).message}`,
      );
      throw new InternalServerErrorException(
        `🚫 Failed to upload "${name}" to Google Drive`,
      );
    }
  }

  private async retry<T>(
    fn: () => Promise<T>,
    attempts = 3,
    delayMs = 1000,
  ): Promise<T> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await fn();
      } catch (error) {
        const code = Number((error as { code?: unknown }).code);
        if (attempt >= attempts || !RETRYABLE.has(code)) throw error;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
}
