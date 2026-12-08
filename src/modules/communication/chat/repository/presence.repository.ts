import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type Model } from 'mongoose';
import { MODEL } from '../../../../shared/database/models.js';
import type { Presence } from '../../entities/presence.schema.js';

const oid = (id: string) => new Types.ObjectId(id);

export interface PresenceState {
  userId: string;
  isOnline: boolean;
  lastSeen: Date | null;
}

/** Online state per user, always written and read within the user's company. */
@Injectable()
export class PresenceRepository {
  constructor(
    @InjectModel(MODEL.Presence) private readonly presence: Model<Presence>,
  ) {}

  async setOnline(userId: string, companyId: string): Promise<void> {
    await this.presence.updateOne(
      { userId: oid(userId) },
      {
        $set: { online: true, lastSeen: null, companyId: oid(companyId) },
      },
      { upsert: true },
    );
  }

  async setOffline(userId: string, companyId: string, at: Date): Promise<void> {
    await this.presence.updateOne(
      { userId: oid(userId) },
      { $set: { online: false, lastSeen: at, companyId: oid(companyId) } },
      { upsert: true },
    );
  }

  /** The stored state of these users in the company; users never seen are absent. */
  async of(userIds: readonly string[], companyId: string) {
    const rows = await this.presence
      .find({ userId: { $in: userIds.map(oid) }, companyId: oid(companyId) })
      .select('userId online lastSeen')
      .lean<Pick<Presence, 'userId' | 'online' | 'lastSeen'>[]>();
    return new Map(
      rows.map((row) => [
        String(row.userId),
        { online: row.online, lastSeen: row.lastSeen ?? null },
      ]),
    );
  }
}
