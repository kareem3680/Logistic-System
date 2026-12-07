const isEmpty = (value: unknown): boolean => {
  if (value instanceof Date) return false;
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') {
    if (typeof (value as { toHexString?: unknown }).toHexString === 'function')
      return false;
    return Object.keys(value).length === 0;
  }
  return false;
};

type FieldMap<T> = Record<string, (source: T) => unknown>;

/** Maps a record to a response object, dropping empty values (the legacy API's response shape). */
export function compact<T>(
  source: T,
  fields: FieldMap<T>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, read] of Object.entries(fields)) {
    let value: unknown;
    try {
      value = read(source);
    } catch {
      continue;
    }
    if (!isEmpty(value)) out[key] = value;
  }
  return out;
}

/** "Name (jobId)" label used by the legacy responses. */
export function nameWithJobId(person: unknown): string | undefined {
  if (!person || typeof person !== 'object') return undefined;
  const { name, jobId } = person as { name?: string; jobId?: number };
  if (!name) return undefined;
  return jobId ? `${name} (${jobId})` : name;
}

export function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A field of a populated reference; undefined when the reference is a bare ObjectId or missing. */
export function refValue(ref: unknown, key: string): unknown {
  return ref && typeof ref === 'object' ? Reflect.get(ref, key) : undefined;
}
