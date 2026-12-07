import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { ListQuery } from '../../../common/dto/list-query.schema.js';
import { CacheService } from '../../../shared/cache/cache.service.js';
import { CACHE } from '../../../shared/cache/cache-namespaces.js';
import { TenantService } from '../../../shared/tenant/tenant.service.js';
import { toPaletteResponse, type PaletteDto } from './dto/palette.dto.js';
import {
  PalettesRepository,
  type PaletteChanges,
} from './repository/palettes.repository.js';

const definedOnly = (body: PaletteDto): PaletteChanges =>
  Object.fromEntries(
    Object.entries(body).filter(([, value]) => value !== undefined),
  );

@Injectable()
export class PalettesService {
  private readonly logger = new Logger(PalettesService.name);

  constructor(
    private readonly palettes: PalettesRepository,
    private readonly cache: CacheService,
    private readonly tenant: TenantService,
  ) {}

  list(query: ListQuery) {
    const companyId = this.tenant.companyId();
    return this.cache.wrap(
      CACHE.palettes,
      companyId,
      `all:${JSON.stringify(query)}`,
      async () => {
        const result = await this.palettes.list(companyId, query);
        return {
          results: result.results,
          data: result.data.map(toPaletteResponse),
          paginationResult: result.paginationResult,
        };
      },
    );
  }

  findOne(id: string) {
    const companyId = this.tenant.companyId();
    return this.cache.wrap(CACHE.palettes, companyId, `id:${id}`, async () => {
      const palette = await this.palettes.findInCompany(id, companyId);
      if (!palette)
        throw new NotFoundException('🛑 Palette not found in your company');
      return toPaletteResponse(palette);
    });
  }

  async create(body: PaletteDto) {
    const { id: actorId } = this.tenant.user();
    const companyId = this.tenant.companyId();
    if (!body.mode)
      throw new BadRequestException('🛑 Mode is required to create a palette');
    if (body.active === true)
      await this.palettes.deactivateOthers(companyId, actorId);
    const palette = await this.palettes.create(
      definedOnly(body),
      companyId,
      actorId,
    );
    await this.cache.invalidate(companyId, CACHE.palettes);
    this.logger.log(
      `Palette ${String(palette._id)} created in company ${companyId}`,
    );
    return toPaletteResponse(palette);
  }

  async update(id: string, body: PaletteDto) {
    const { id: actorId } = this.tenant.user();
    const companyId = this.tenant.companyId();
    if (!(await this.palettes.exists(id, companyId))) {
      throw new NotFoundException(
        `🛑 Cannot update. No palette found with ID: ${id} in your company`,
      );
    }
    if (body.active === true)
      await this.palettes.deactivateOthers(companyId, actorId, id);
    const palette = await this.palettes.update(
      id,
      companyId,
      definedOnly(body),
      actorId,
    );
    if (!palette)
      throw new NotFoundException('🛑 Palette not found in your company');
    await this.cache.invalidate(companyId, CACHE.palettes);
    this.logger.log(`Palette ${id} updated`);
    return toPaletteResponse(palette);
  }

  async remove(id: string) {
    const companyId = this.tenant.companyId();
    if (!(await this.palettes.delete(id, companyId)))
      throw new NotFoundException('🛑 Palette not found in your company');
    await this.cache.invalidate(companyId, CACHE.palettes);
    this.logger.log(`Palette ${id} deleted`);
  }
}
