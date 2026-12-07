import { z } from 'zod';
import { emailString, numeric } from '../../../../common/dto/common.schemas.js';
import {
  compact,
  nameWithJobId,
} from '../../../../common/utils/sanitize.util.js';
import {
  JOB_APPLICATION_STATUSES,
  type JobApplication,
} from '../../entities/job-application.schema.js';

const required = (message: string, max = 200) =>
  z.string({ error: message }).trim().min(1, message).max(max);

export const createJobApplicationSchema = z.object({
  fullName: required('Full name is required'),
  email: emailString('Valid email is required'),
  phone: required('Phone is required', 30),
  jobTitle: required('Job title is required'),
  location: required('Location is required'),
  cvLink: z
    .string({ error: 'CV link must be a valid URL' })
    .trim()
    .pipe(
      z.url({ protocol: /^https?$/, error: 'CV link must be a valid URL' }),
    ),
  experienceYears: numeric('Experience must be a non-negative number')
    .refine(
      (n) => Number.isInteger(n) && n >= 0,
      'Experience must be a non-negative number',
    )
    .optional(),
  skills: z
    .array(z.string().trim().max(100), {
      error: 'Skills must be an array of strings',
    })
    .max(50)
    .optional(),
  notes: z.string().trim().max(2000).optional(),
});
export type CreateJobApplicationDto = z.infer<
  typeof createJobApplicationSchema
>;

export const updateJobApplicationStatusSchema = z.object({
  status: z.enum(JOB_APPLICATION_STATUSES, { error: 'Invalid status' }),
});
export type UpdateJobApplicationStatusDto = z.infer<
  typeof updateJobApplicationStatusSchema
>;

/** The application as the API returns it (the legacy `sanitizeJobApplication`). */
export function toJobApplicationResponse(
  application: Partial<JobApplication> & Pick<JobApplication, '_id'>,
) {
  return compact(application, {
    id: (a) => a._id,
    fullName: (a) => a.fullName,
    email: (a) => a.email,
    phone: (a) => a.phone,
    jobTitle: (a) => a.jobTitle,
    location: (a) => a.location,
    experienceYears: (a) => a.experienceYears,
    skills: (a) => a.skills,
    cvLink: (a) => a.cvLink,
    notes: (a) => a.notes,
    status: (a) => a.status,
    reviewedBy: (a) => nameWithJobId(a.reviewedBy),
    createdAt: (a) => a.createdAt,
    updatedAt: (a) => a.updatedAt,
  });
}
