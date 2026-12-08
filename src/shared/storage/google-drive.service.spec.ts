import {
  InternalServerErrorException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../../config/env.js';
import type { UploadedFile } from './google-drive.service.js';

interface CreateRequest {
  requestBody: { name: string; mimeType: string; parents?: string[] };
}

const api = vi.hoisted(() => ({
  create: vi.fn<(req: CreateRequest) => Promise<{ data: { id?: string } }>>(),
  permissions: vi.fn(async () => ({})),
  get: vi.fn(async (req: { fileId: string }) => ({
    data: {
      webViewLink: `view/${req.fileId}`,
      webContentLink: `download/${req.fileId}`,
    },
  })),
  remove: vi.fn(async (_req: { fileId: string }) => ({})),
}));
vi.mock('googleapis', () => ({
  google: {
    auth: {
      OAuth2: class {
        setCredentials() {}
      },
    },
    drive: () => ({
      files: { create: api.create, get: api.get, delete: api.remove },
      permissions: { create: api.permissions },
    }),
  },
}));

const { GoogleDriveService } = await import('./google-drive.service.js');

const configured = new ConfigService<Env, true>({
  GOOGLE_CLIENT_ID: 'client',
  GOOGLE_CLIENT_SECRET: 'secret',
  GOOGLE_REDIRECT_URI: 'https://redirect.test',
  GOOGLE_REFRESH_TOKEN: 'refresh',
  GOOGLE_DRIVE_FOLDER_ID: 'folder',
});
const pdf = (name: string): UploadedFile => ({
  originalname: name,
  mimetype: 'application/pdf',
  buffer: Buffer.from('%PDF'),
});

describe('GoogleDriveService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    let n = 0;
    api.create.mockImplementation(async () => ({ data: { id: `f${++n}` } }));
  });
  afterEach(() => vi.useRealTimers());

  it('refuses uploads with 503 when Drive is not configured', async () => {
    const drive = new GoogleDriveService(new ConfigService<Env, true>({}));
    await expect(drive.upload([pdf('a.pdf')])).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    await expect(drive.removeQuietly(['f1'])).resolves.toBeUndefined();
  });

  it('stores each file in the folder under a safe name, shared by link', async () => {
    const drive = new GoogleDriveService(configured);
    const stored = await drive.upload([pdf('bill of lading?.pdf')]);
    expect(stored).toEqual([
      { fileId: 'f1', viewLink: 'view/f1', downloadLink: 'download/f1' },
    ]);
    expect(api.create.mock.calls[0]?.[0].requestBody).toEqual({
      name: 'bill_of_lading_.pdf',
      mimeType: 'application/pdf',
      parents: ['folder'],
    });
    expect(api.permissions).toHaveBeenCalledWith({
      fileId: 'f1',
      requestBody: { role: 'reader', type: 'anyone' },
    });
  });

  it('deletes the files already stored when one upload fails', async () => {
    api.create.mockImplementation(async (req) => {
      if (req.requestBody.name === 'bad.pdf')
        throw Object.assign(new Error('quota'), { code: 403 });
      return { data: { id: 'good' } };
    });
    const drive = new GoogleDriveService(configured);
    await expect(
      drive.upload([pdf('ok.pdf'), pdf('bad.pdf')]),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
    expect(api.create).toHaveBeenCalledTimes(2);
    expect(api.remove).toHaveBeenCalledWith({ fileId: 'good' });
  });

  it('retries a transient Drive error before giving up', async () => {
    vi.useFakeTimers();
    api.create
      .mockRejectedValueOnce(Object.assign(new Error('busy'), { code: 503 }))
      .mockResolvedValueOnce({ data: { id: 'f9' } });
    const drive = new GoogleDriveService(configured);
    const pending = drive.upload([pdf('a.pdf')]);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(pending).resolves.toEqual([
      { fileId: 'f9', viewLink: 'view/f9', downloadLink: 'download/f9' },
    ]);
    expect(api.create).toHaveBeenCalledTimes(2);
  });

  it('removeQuietly logs the files Drive refuses instead of throwing', async () => {
    api.remove.mockRejectedValueOnce(new Error('gone'));
    const drive = new GoogleDriveService(configured);
    await expect(drive.removeQuietly(['x', 'y'])).resolves.toBeUndefined();
    expect(api.remove).toHaveBeenCalledTimes(2);
  });
});
