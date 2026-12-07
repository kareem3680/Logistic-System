import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type Model } from 'mongoose';
import { MODEL } from '../../../../shared/database/models.js';
import type { Setting } from '../../entities/setting.schema.js';

const oid = (id: string) => new Types.ObjectId(id);

/** All access to the `settings` collection: numeric values by key, one set per company. */
@Injectable()
export class SettingsRepository {
  constructor(
    @InjectModel(MODEL.Setting) private readonly settings: Model<Setting>,
  ) {}

  async findAll(companyId: string) {
    return this.settings.find({ companyId: oid(companyId) }).lean<Setting[]>();
  }

  async findByKeys(companyId: string, keys: readonly string[]) {
    return this.settings
      .find({ companyId: oid(companyId), key: { $in: keys } })
      .lean<Setting[]>();
  }

  async keyTaken(key: string, companyId: string): Promise<boolean> {
    return !!(await this.settings.exists({ key, companyId: oid(companyId) }));
  }

  async create(
    key: string,
    value: number,
    companyId: string,
  ): Promise<Setting> {
    const setting = await this.settings.create({
      key,
      value,
      companyId: oid(companyId),
    });
    return setting.toObject();
  }

  async setValue(id: string, value: number, companyId: string) {
    return this.settings
      .findOneAndUpdate(
        { _id: oid(id), companyId: oid(companyId) },
        { $set: { value } },
        { new: true, runValidators: true },
      )
      .lean<Setting>();
  }
}
