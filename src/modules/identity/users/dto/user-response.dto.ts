import { compact } from '../../../../common/utils/sanitize.util.js';
import type { User } from '../../entities/user.schema.js';

type UserView = Partial<User> & Pick<User, '_id'>;

/** The user as the API returns it (the legacy `sanitizeUser`). */
export function toUserResponse(user: UserView) {
  return compact(user, {
    id: (u) => u._id,
    name: (u) => u.name,
    active: (u) => u.active,
    email: (u) => u.email,
    phone: (u) => u.phone,
    role: (u) => u.role,
    hireDate: (u) => u.hireDate,
    position: (u) => u.position,
    jobId: (u) => u.jobId,
  });
}
