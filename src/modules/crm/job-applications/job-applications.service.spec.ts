import { NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { double, hex, oid, record } from '../../../../test/support/unit.js';
import { EmailService } from '../../../shared/email/email.service.js';
import type { JobApplication } from '../entities/job-application.schema.js';
import type { CreateJobApplicationDto } from './dto/job-application.dto.js';
import { JobApplicationsService } from './job-applications.service.js';
import { JobApplicationsRepository } from './repository/job-applications.repository.js';

const body: CreateJobApplicationDto = {
  fullName: 'Jane Doe',
  email: 'jane@apply.test',
  phone: '1',
  jobTitle: 'Dispatcher',
  location: 'Remote',
  cvLink: 'https://cv.test/jane.pdf',
};

const application = (over: Partial<JobApplication> = {}) =>
  record<JobApplication>({ _id: oid(), ...body, status: 'pending', ...over });

describe('JobApplicationsService', () => {
  let applications: ReturnType<typeof double<JobApplicationsRepository>>;
  let email: ReturnType<typeof double<EmailService>>;
  let service: JobApplicationsService;

  beforeEach(() => {
    applications = double<JobApplicationsRepository>();
    email = double<EmailService>({ sendInBackground: vi.fn() });
    service = new JobApplicationsService(applications, email);
  });

  it('create stores the application and emails the applicant a confirmation', async () => {
    applications.create = vi.fn(async () => application());
    await service.create(body);
    expect(applications.create).toHaveBeenCalledWith(body);
    const [to, subject, message] = email.sendInBackground.mock.calls[0] ?? [];
    expect(to).toBe(body.email);
    expect(subject).toBe('Application Received for Dispatcher');
    expect(message).toContain('Hello Jane Doe');
    expect(message).toContain('Logistics System');
  });

  it('create does not email when storing fails', async () => {
    applications.create = vi.fn(async () => {
      throw new Error('write failed');
    });
    await expect(service.create(body)).rejects.toThrow('write failed');
    expect(email.sendInBackground).not.toHaveBeenCalled();
  });

  it('list maps every application', async () => {
    applications.list = vi.fn(async () => ({
      results: 2,
      data: [application(), application()],
      paginationResult: {
        currentPage: 1,
        limit: 10,
        totalDocs: 2,
        totalPages: 1,
      },
      filter: {},
    }));
    const result = await service.list({});
    expect(result.results).toBe(2);
    expect(result.data).toHaveLength(2);
  });

  it('setStatus records the reviewer', async () => {
    const id = hex();
    const reviewer = hex();
    applications.setStatus = vi.fn(async () =>
      application({ status: 'accepted' }),
    );
    await service.setStatus(id, { status: 'accepted' }, reviewer);
    expect(applications.setStatus).toHaveBeenCalledWith(
      id,
      'accepted',
      reviewer,
    );
  });

  it('setStatus answers 404 for an unknown application', async () => {
    applications.setStatus = vi.fn(async () => null);
    await expect(
      service.setStatus(hex(), { status: 'rejected' }, hex()),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
