import { z } from 'zod';
import { emailString } from '../../../../common/dto/common.schemas.js';
import { compact } from '../../../../common/utils/sanitize.util.js';
import type { CompanyRecord } from '../repository/companies.repository.js';

const name = z
  .string({ error: 'Company name is required' })
  .trim()
  .min(1, 'Company name is required')
  .min(2, 'Company name must be between 2 and 100 characters')
  .max(100, 'Company name must be between 2 and 100 characters');

export const createCompanySchema = z.object({
  name,
  email: emailString('Please provide a valid email address'),
  phone: z.string().trim().max(30).optional(),
});
export type CreateCompanyDto = z.infer<typeof createCompanySchema>;

export const updateCompanySchema = createCompanySchema.partial();
export type UpdateCompanyDto = z.infer<typeof updateCompanySchema>;

export function toCompanyResponse(company: CompanyRecord) {
  return compact(company, {
    id: (c) => c._id,
    name: (c) => c.name,
    email: (c) => c.email,
    phone: (c) => c.phone,
    active: (c) => c.active,
    createdBy: (c) => c.createdBy?.name,
    updatedBy: (c) => c.updatedBy?.name,
    createdAt: (c) => c.createdAt,
    updatedAt: (c) => c.updatedAt,
  });
}
