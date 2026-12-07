import { z } from 'zod';
import { emailString } from '../../../../common/dto/common.schemas.js';
import { compact, refValue } from '../../../../common/utils/sanitize.util.js';
import type { Customer } from '../../entities/customer.schema.js';

const name = z
  .string({ error: 'Customer name is required' })
  .trim()
  .min(3, 'Name must be at least 3 characters')
  .max(50, 'Name must be at most 50 characters');
const type = z.enum(['shipper', 'receiver'], { error: 'Invalid type value' });
const feedback = z.string().trim().max(300, 'Feedback too long');

export const createCustomerSchema = z.object({
  name: z
    .string({ error: 'Customer name is required' })
    .trim()
    .min(1, 'Customer name is required')
    .pipe(name),
  phone: z
    .string({ error: 'Phone number is required' })
    .trim()
    .min(1, 'Phone number is required'),
  email: emailString('Invalid email format').optional(),
  address: z
    .string({ error: 'address is required' })
    .trim()
    .min(1, 'address is required'),
  type: z
    .string({ error: 'Type is required' })
    .min(1, 'Type is required')
    .pipe(type),
  feedback: feedback.optional(),
});
export type CreateCustomerDto = z.infer<typeof createCustomerSchema>;

export const updateCustomerSchema = z.object({
  name: name.optional(),
  email: emailString('Invalid email format').optional(),
  phone: z.string().trim().min(1).optional(),
  address: z.string().trim().min(1).optional(),
  type: type.optional(),
  feedback: feedback.optional(),
});
export type UpdateCustomerDto = z.infer<typeof updateCustomerSchema>;

/** The customer as the API returns it (the legacy `sanitizeCustomer`). */
export function toCustomerResponse(
  customer: Partial<Customer> & Pick<Customer, '_id'>,
) {
  return compact(customer, {
    id: (c) => c._id,
    name: (c) => c.name,
    phone: (c) => c.phone,
    email: (c) => c.email,
    address: (c) => c.address,
    type: (c) => c.type,
    feedback: (c) => c.feedback,
    customerId: (c) => c.customerId,
    createdBy: (c) => refValue(c.createdBy, 'name'),
    updatedBy: (c) => refValue(c.updatedBy, 'name'),
    createdAt: (c) => c.createdAt,
    updatedAt: (c) => c.updatedAt,
  });
}
