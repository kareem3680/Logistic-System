import { Policy } from '@nestjs/authorization';
import type { Role } from '../../../../common/constants/index.js';
import type { AuthUser } from '../../../../common/interfaces/user.interface.js';

const isIn = (user: AuthUser | null, roles: readonly Role[]) =>
  !!user && roles.includes(user.role);
/** Tenant roles also need a company: a token without one never reaches company data. */
const inCompany = (user: AuthUser | null, roles: readonly Role[]) =>
  isIn(user, roles) && !!user?.companyId;

/** Route-level role checks, matching the Express app's `allowedTo(...)` lists. Record ownership is checked in services. */
@Policy()
export class RolesPolicy {
  superAdmin(user: AuthUser | null) {
    return isIn(user, ['super-admin']);
  }

  superAdminOrAdmin(user: AuthUser | null) {
    return isIn(user, ['super-admin']) || inCompany(user, ['admin']);
  }

  superAdminOrStaff(user: AuthUser | null) {
    return (
      isIn(user, ['super-admin']) || inCompany(user, ['admin', 'employee'])
    );
  }

  admin(user: AuthUser | null) {
    return inCompany(user, ['admin']);
  }

  staff(user: AuthUser | null) {
    return inCompany(user, ['admin', 'employee']);
  }

  staffOrDriver(user: AuthUser | null) {
    return inCompany(user, ['admin', 'employee', 'driver']);
  }

  driver(user: AuthUser | null) {
    return inCompany(user, ['driver']);
  }

  /** Any user of a company, whatever the role. */
  member(user: AuthUser | null) {
    return !!user?.companyId;
  }

  /** Any signed-in user, super-admins included. */
  signedIn(user: AuthUser | null) {
    return !!user;
  }
}
