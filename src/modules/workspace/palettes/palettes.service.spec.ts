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
import type { Palette } from '../entities/palette.schema.js';
import { PalettesService } from './palettes.service.js';
import { PalettesRepository } from './repository/palettes.repository.js';

const palette = (over: Partial<Palette> = {}) =>
  record<Palette>({ _id: oid(), mode: 'dark', ...over });

describe('PalettesService', () => {
  let palettes: ReturnType<typeof double<PalettesRepository>>;
  let cache: ReturnType<typeof passThroughCache>;
  let tenant: ReturnType<typeof tenantOf>;
  let companyId: string;
  let actorId: string;
  let service: PalettesService;

  beforeEach(() => {
    palettes = double<PalettesRepository>({
      deactivateOthers: vi.fn(async () => undefined),
    });
    cache = passThroughCache();
    tenant = tenantOf({ role: 'admin' });
    companyId = tenant.companyId();
    actorId = tenant.user().id;
    service = new PalettesService(palettes, cache, tenant);
  });

  it('findOne answers 404 for a palette outside the company', async () => {
    palettes.findInCompany = vi.fn(async () => null);
    await expect(service.findOne(hex())).rejects.toThrow(
      'Palette not found in your company',
    );
  });

  it('create requires a mode', async () => {
    palettes.create = vi.fn();
    await expect(service.create({ title: 'No mode' })).rejects.toThrow(
      'Mode is required to create a palette',
    );
    expect(palettes.create).not.toHaveBeenCalled();
  });

  it('create of an active palette deactivates the others in the company first', async () => {
    palettes.create = vi.fn(async () => palette({ active: true }));
    await service.create({ mode: 'dark', active: true, title: undefined });
    expect(palettes.deactivateOthers).toHaveBeenCalledWith(companyId, actorId);
    expect(palettes.create).toHaveBeenCalledWith(
      { mode: 'dark', active: true },
      companyId,
      actorId,
    );
    expect(cache.invalidate).toHaveBeenCalledWith(companyId, CACHE.palettes);
  });

  it('create of an inactive palette leaves the others alone', async () => {
    palettes.create = vi.fn(async () => palette());
    await service.create({ mode: 'light' });
    expect(palettes.deactivateOthers).not.toHaveBeenCalled();
  });

  it('update answers 404 for a palette outside the company', async () => {
    const id = hex();
    palettes.exists = vi.fn(async () => false);
    await expect(service.update(id, {})).rejects.toThrow(
      `Cannot update. No palette found with ID: ${id} in your company`,
    );
  });

  it('update activating a palette deactivates every other one', async () => {
    const id = hex();
    palettes.exists = vi.fn(async () => true);
    palettes.update = vi.fn(async () => palette({ active: true }));
    await service.update(id, { active: true });
    expect(palettes.deactivateOthers).toHaveBeenCalledWith(
      companyId,
      actorId,
      id,
    );
    expect(palettes.update).toHaveBeenCalledWith(
      id,
      companyId,
      { active: true },
      actorId,
    );
  });

  it('remove answers 404 for a palette outside the company and keeps the cache', async () => {
    palettes.delete = vi.fn(async () => false);
    await expect(service.remove(hex())).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(cache.invalidate).not.toHaveBeenCalled();
  });
});
