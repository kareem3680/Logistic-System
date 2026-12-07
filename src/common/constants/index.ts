export const ROLES = ['super-admin', 'admin', 'employee', 'driver'] as const;
export type Role = (typeof ROLES)[number];

export const CURRENCIES = ['USD', 'EUR', 'EGP', 'GBP', 'SAR'] as const;
export type Currency = (typeof CURRENCIES)[number];

export const MESSAGES = {
  notLoggedIn: '🚫 You are not logged in. Please login and try again.',
  invalidToken: '🛑 Invalid token',
  tokenExpired: '⏰ Token expired. Please login again.',
  userNotFound: '🛑 User not found',
  companyMismatch: '🛑 Company mismatch',
  passwordChanged: '🛑 Password changed recently. Please login again.',
  deactivated: '🛑 Your account has been deactivated. Please contact support.',
  forbidden: '🚫 You are not authorized to access this route',
  companyMissing: 'Company not found',
  tooManyRequests: '🛑 Too many requests from this IP, please try again later.',
  internal: 'Something went wrong, please try again later',
} as const;
