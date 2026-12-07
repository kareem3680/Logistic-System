import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type Model } from 'mongoose';
import type { ListQuery } from '../../../../common/dto/list-query.schema.js';
import {
  findPaginated,
  type ListSpec,
} from '../../../../common/utils/api-features.util.js';
import { MODEL } from '../../../../shared/database/models.js';
import type { Palette } from '../../entities/palette.schema.js';

const PALETTE_LIST: ListSpec = {
  filters: {
    mode: 'string',
    customName: 'string',
    title: 'string',
    active: 'boolean',
    createdAt: 'date',
  },
  search: ['mode', 'customName', 'title'],
};

export type PaletteChanges = Partial<
  Pick<
    Palette,
    | 'mode'
    | 'customName'
    | 'title'
    | 'active'
    | 'background'
    | 'primary'
    | 'secondary'
    | 'text'
  >
>;

const oid = (id: string) => new Types.ObjectId(id);

/** All access to the `palettes` collection, always within one company. Methods return plain records. */
@Injectable()
export class PalettesRepository {
  constructor(
    @InjectModel(MODEL.Palette) private readonly palettes: Model<Palette>,
  ) {}

  async list(companyId: string, query: ListQuery) {
    return findPaginated<Palette>(this.palettes, query, PALETTE_LIST, {
      companyId: oid(companyId),
    });
  }

  async findInCompany(id: string, companyId: string) {
    return this.palettes
      .findOne({ _id: id, companyId: oid(companyId) })
      .lean<Palette>();
  }

  async exists(id: string, companyId: string): Promise<boolean> {
    return !!(await this.palettes.exists({
      _id: id,
      companyId: oid(companyId),
    }));
  }

  /** Leaves at most one active palette per company: every other active one is switched off. */
  async deactivateOthers(
    companyId: string,
    updatedBy: string,
    exceptId?: string,
  ): Promise<void> {
    await this.palettes.updateMany(
      {
        companyId: oid(companyId),
        active: true,
        ...(exceptId ? { _id: { $ne: oid(exceptId) } } : {}),
      },
      { $set: { active: false, updatedBy: oid(updatedBy) } },
    );
  }

  async create(
    data: PaletteChanges,
    companyId: string,
    createdBy: string,
  ): Promise<Palette> {
    const palette = await this.palettes.create({
      ...data,
      companyId: oid(companyId),
      createdBy: oid(createdBy),
    });
    return palette.toObject();
  }

  async update(
    id: string,
    companyId: string,
    changes: PaletteChanges,
    updatedBy: string,
  ) {
    return this.palettes
      .findOneAndUpdate(
        { _id: id, companyId: oid(companyId) },
        { $set: { ...changes, updatedBy: oid(updatedBy) } },
        { new: true, runValidators: true },
      )
      .lean<Palette>();
  }

  async delete(id: string, companyId: string): Promise<boolean> {
    return !!(await this.palettes
      .findOneAndDelete({ _id: id, companyId: oid(companyId) })
      .lean());
  }
}
