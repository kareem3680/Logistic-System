import { NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  double,
  hex,
  oid,
  passThroughCache,
  record,
  tenantOf,
} from '../../../../test/support/unit.js';
import { CACHE } from '../../../shared/cache/cache-namespaces.js';
import type { Setting } from '../entities/setting.schema.js';
import { SettingsRepository } from './repository/settings.repository.js';
import { SettingsService } from './settings.service.js';

const setting = (over: Partial<Setting> = {}) =>
  record<Setting>({ _id: oid(), key: 'fuelPrice', value: 4, ...over });

describe('SettingsService', () => {
  let settings: ReturnType<typeof double<SettingsRepository>>;
  let cache: ReturnType<typeof passThroughCache>;
  let companyId: string;
  let service: SettingsService;

  beforeEach(() => {
    settings = double<SettingsRepository>();
    cache = passThroughCache();
    const tenant = tenantOf({ role: 'admin' });
    companyId = tenant.companyId();
    service = new SettingsService(settings, cache, tenant);
  });

  it('list reads only the caller company settings, cached per company', async () => {
    settings.findAll = vi.fn(async () => [setting()]);
    await expect(service.list()).resolves.toHaveLength(1);
    expect(settings.findAll).toHaveBeenCalledWith(companyId);
    expect(cache.wrap.mock.calls[0]?.slice(0, 3)).toEqual([
      CACHE.settings,
      companyId,
      'all',
    ]);
  });

  it('list answers 404 when the company has no settings', async () => {
    settings.findAll = vi.fn(async () => []);
    await expect(service.list()).rejects.toThrow('No settings found');
  });

  it('create refuses a key the company already has', async () => {
    settings.keyTaken = vi.fn(async () => true);
    settings.create = vi.fn();
    await expect(
      service.create({ key: 'fuelPrice', value: 4 }),
    ).rejects.toThrow('Setting key already exists for your company');
    expect(settings.keyTaken).toHaveBeenCalledWith('fuelPrice', companyId);
    expect(settings.create).not.toHaveBeenCalled();
  });

  it('create stores the setting in the caller company and clears the cache', async () => {
    settings.keyTaken = vi.fn(async () => false);
    settings.create = vi.fn(async () => setting());
    await service.create({ key: 'fuelPrice', value: 4 });
    expect(settings.create).toHaveBeenCalledWith('fuelPrice', 4, companyId);
    expect(cache.invalidate).toHaveBeenCalledWith(companyId, CACHE.settings);
  });

  it('update answers 404 for a setting outside the company and keeps the cache', async () => {
    const id = hex();
    settings.setValue = vi.fn(async () => null);
    await expect(service.update(id, 5)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(settings.setValue).toHaveBeenCalledWith(id, 5, companyId);
    expect(cache.invalidate).not.toHaveBeenCalled();
  });
});
