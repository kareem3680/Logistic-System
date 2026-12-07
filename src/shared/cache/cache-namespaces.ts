export const CACHE = {
  companies: 'companies',
  drivers: 'drivers',
  trucks: 'trucks',
  customers: 'customers',
  loads: 'loads',
  palettes: 'palettes',
  settings: 'settings',
  timeOff: 'timeOff',
  maintenances: 'maintenances',
  serviceCenters: 'service-centers',
} as const;

/** Companies are cached across tenants (super-admin only), under this pseudo company id. */
export const PLATFORM_SCOPE = 'platform';
