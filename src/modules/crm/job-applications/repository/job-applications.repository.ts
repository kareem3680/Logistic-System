import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Types, type Model } from 'mongoose';
import type { ListQuery } from '../../../../common/dto/list-query.schema.js';
import {
  findPaginated,
  type ListSpec,
} from '../../../../common/utils/api-features.util.js';
import { MODEL } from '../../../../shared/database/models.js';
import type { JobApplication } from '../../entities/job-application.schema.js';

const APPLICATION_LIST: ListSpec = {
  filters: {
    fullName: 'string',
    email: 'string',
    phone: 'string',
    jobTitle: 'string',
    location: 'string',
    experienceYears: 'number',
    status: 'string',
    createdAt: 'date',
  },
  search: [
    'fullName',
    'email',
    'phone',
    'jobTitle',
    'location',
    'cvLink',
    'notes',
    'status',
  ],
};

const REVIEWER = [{ path: 'reviewedBy', select: 'name jobId' }];

export type NewJobApplication = Pick<
  JobApplication,
  'fullName' | 'email' | 'phone' | 'jobTitle' | 'location' | 'cvLink'
> &
  Partial<Pick<JobApplication, 'experienceYears' | 'skills' | 'notes'>>;

/**
 * All access to the `jobapplications` collection. Applications are to the platform itself (no company), so only
 * platform staff read them.
 */
@Injectable()
export class JobApplicationsRepository {
  constructor(
    @InjectModel(MODEL.JobApplication)
    private readonly applications: Model<JobApplication>,
  ) {}

  async create(data: NewJobApplication): Promise<JobApplication> {
    const application = await this.applications.create(data);
    return application.toObject();
  }

  async list(query: ListQuery) {
    return findPaginated<JobApplication>(
      this.applications,
      query,
      APPLICATION_LIST,
      {},
      { populate: REVIEWER },
    );
  }

  async setStatus(
    id: string,
    status: JobApplication['status'],
    reviewedBy: string,
  ) {
    return this.applications
      .findByIdAndUpdate(
        id,
        { $set: { status, reviewedBy: new Types.ObjectId(reviewedBy) } },
        { new: true },
      )
      .populate(REVIEWER)
      .lean<JobApplication>();
  }
}
