import {
  BadRequestException,
  HttpException,
  Injectable,
  PayloadTooLargeException,
  type CallHandler,
  type ExecutionContext,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { extname } from 'node:path';
import type { Observable } from 'rxjs';
import type { UploadedFile } from '../../shared/storage/google-drive.service.js';

/** The multipart file fields the legacy routes accepted: up to two PDFs each. */
export interface PdfUploads {
  documents?: UploadedFile[];
  documentsForDriver?: UploadedFile[];
}

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const PDF_SIGNATURE = Buffer.from('%PDF-');

const Base = FileFieldsInterceptor(
  [
    { name: 'documents', maxCount: 2 },
    { name: 'documentsForDriver', maxCount: 2 },
  ],
  {
    limits: { fileSize: MAX_FILE_BYTES },
    fileFilter: (_req, file, accept) => {
      if (
        file.mimetype === 'application/pdf' &&
        extname(file.originalname).toLowerCase() === '.pdf'
      ) {
        accept(null, true);
      } else {
        accept(
          new BadRequestException(
            `Only PDF files are allowed. Invalid type: ${file.mimetype}`,
          ),
          false,
        );
      }
    },
  },
);

/** PDF uploads held in memory (the services pass them to Google Drive), with the legacy limits and messages. */
@Injectable()
export class PdfUploadInterceptor extends Base {
  override async intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Promise<Observable<unknown>> {
    let handled: Observable<unknown>;
    try {
      handled = await super.intercept(context, next);
    } catch (error) {
      throw toUploadError(error);
    }
    const { files } = context
      .switchToHttp()
      .getRequest<{ files?: PdfUploads }>();
    for (const file of [
      ...(files?.documents ?? []),
      ...(files?.documentsForDriver ?? []),
    ]) {
      // The declared type and the extension come from the client; the files are shared by public Drive links.
      if (
        !file.buffer.subarray(0, PDF_SIGNATURE.length).equals(PDF_SIGNATURE)
      ) {
        throw new BadRequestException(
          `Only PDF files are allowed. "${file.originalname}" is not a PDF.`,
        );
      }
    }
    return handled;
  }
}

function toUploadError(error: unknown): HttpException {
  if (error instanceof PayloadTooLargeException) {
    return new BadRequestException('File too large. Max size is 5MB per file.');
  }
  if (error instanceof HttpException) {
    const message = error.message;
    if (/unexpected file field|too many files/i.test(message)) {
      return new BadRequestException(
        'Too many files uploaded. Only 2 files are allowed at once.',
      );
    }
    return error.getStatus() === 400 ? error : new BadRequestException(message);
  }
  return new BadRequestException(`Upload failed: ${(error as Error).message}`);
}
