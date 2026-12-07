import { z } from 'zod';

/** Query string of the legacy list endpoints. Filter keys are validated per resource by `buildListQuery`. */
export const listQuerySchema = z
  .record(z.string(), z.union([z.string(), z.array(z.string())]))
  .default({});

export type ListQuery = Record<string, string | string[] | undefined>;
