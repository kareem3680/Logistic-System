import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type Model } from 'mongoose';
import { MODEL } from '../../../../shared/database/models.js';
import type { Driver } from '../../entities/driver.schema.js';

/** All access to the `drivers` collection. Methods return plain records, never Mongoose documents. */
@Injectable()
export class DriversRepository {
  constructor(
    @InjectModel(MODEL.Driver) private readonly drivers: Model<Driver>,
  ) {}

  async setStatusForUser(
    userId: Types.ObjectId,
    companyId: string,
    status: Driver['status'],
  ): Promise<void> {
    await this.drivers.updateOne(
      { user: userId, companyId: new Types.ObjectId(companyId) },
      { $set: { status } },
    );
  }
}
