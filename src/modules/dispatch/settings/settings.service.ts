import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { CacheService } from '../../../shared/cache/cache.service.js';
import { CACHE } from '../../../shared/cache/cache-namespaces.js';
import { TenantService } from '../../../shared/tenant/tenant.service.js';
import { toSettingResponse, type CreateSettingDto } from './dto/setting.dto.js';
import { SettingsRepository } from './repository/settings.repository.js';

@Injectable()
export class SettingsService {
  private readonly logger = new Logger(SettingsService.name);

  constructor(
    private readonly settings: SettingsRepository,
    private readonly cache: CacheService,
    private readonly tenant: TenantService,
  ) {}

  list() {
    const companyId = this.tenant.companyId();
    return this.cache.wrap(CACHE.settings, companyId, 'all', async () => {
      const settings = await this.settings.findAll(companyId);
      if (!settings.length) throw new NotFoundException('🛑 No settings found');
      return settings.map(toSettingResponse);
    });
  }

  async create({ key, value }: CreateSettingDto) {
    const companyId = this.tenant.companyId();
    if (await this.settings.keyTaken(key, companyId)) {
      throw new BadRequestException(
        '🛑 Setting key already exists for your company',
      );
    }
    const setting = await this.settings.create(key, value, companyId);
    await this.cache.invalidate(companyId, CACHE.settings);
    this.logger.log(`Setting ${key} created in company ${companyId}`);
    return toSettingResponse(setting);
  }

  async update(id: string, value: number) {
    const companyId = this.tenant.companyId();
    const setting = await this.settings.setValue(id, value, companyId);
    if (!setting)
      throw new NotFoundException(
        `🛑 No setting found for ID: ${id} in your company`,
      );
    await this.cache.invalidate(companyId, CACHE.settings);
    this.logger.log(`Setting ${id} updated in company ${companyId}`);
    return toSettingResponse(setting);
  }
}
