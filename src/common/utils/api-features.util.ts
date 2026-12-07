import { BadRequestException } from '@nestjs/common';
import {
  isValidObjectId,
  Types,
  type FilterQuery,
  type Model,
  type PopulateOptions,
  type SortOrder,
} from 'mongoose';
import type { ListQuery } from '../dto/list-query.schema.js';
import { escapeRegex } from './sanitize.util.js';

export type FieldKind = 'string' | 'number' | 'boolean' | 'objectId' | 'date';

/** What a list endpoint lets the client filter, search, select and sort on. Anything else is ignored. */
export interface ListSpec {
  filters: Record<string, FieldKind>;
  search?: string[];
  select?: string[];
  sort?: string[];
}

export interface PaginationResult {
  currentPage: number;
  limit: number;
  totalDocs: number;
  totalPages: number;
  next?: number;
  prev?: number;
}

export interface ListResult<T> {
  results: number;
  data: T[];
  paginationResult: PaginationResult;
}

const RESERVED = new Set([
  'limit',
  'page',
  'fields',
  'sort',
  'keyword',
  'from',
  'to',
]);
const RANGE = /^(.+)\[(gte|gt|lte|lt)\]$/;
const MAX_LIMIT = 500;

const first = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

function castValue(field: string, kind: FieldKind, raw: string): unknown {
  switch (kind) {
    case 'number': {
      const n = Number(raw);
      if (raw.trim() === '' || !Number.isFinite(n))
        throw new BadRequestException(`Invalid ${field}`);
      return n;
    }
    case 'boolean':
      if (raw !== 'true' && raw !== 'false')
        throw new BadRequestException(`Invalid ${field}`);
      return raw === 'true';
    case 'objectId':
      if (!isValidObjectId(raw) || !/^[a-f\d]{24}$/i.test(raw))
        throw new BadRequestException(`Invalid ${field}`);
      return new Types.ObjectId(raw);
    case 'date': {
      const d = new Date(raw);
      if (Number.isNaN(d.getTime()))
        throw new BadRequestException(`Invalid ${field}`);
      return d;
    }
    default:
      return raw;
  }
}

function parseDate(name: string, raw: string): Date {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime()))
    throw new BadRequestException(`Invalid date format for '${name}'`);
  return d;
}

export interface BuiltListQuery {
  filter: Record<string, unknown>;
  sort: Record<string, SortOrder>;
  select: string;
  page: number;
  limit: number;
  skip: number;
}

/**
 * Port of the legacy `ApiFeatures`: exact filters, `field[gte|gt|lte|lt]` ranges, `from`/`to` on `createdAt`,
 * `keyword` search, `fields`, `sort`, `page`, `limit`. Only fields named in the spec are honoured, values are cast to
 * their type (no operator injection), and the keyword is matched literally.
 */
export function buildListQuery(
  query: ListQuery,
  spec: ListSpec,
  options: { endOfDayTo?: boolean } = {},
): BuiltListQuery {
  const filter: Record<string, unknown> = {};

  for (const [key, rawValue] of Object.entries(query)) {
    if (RESERVED.has(key)) continue;
    const raw = first(rawValue);
    if (raw === undefined) continue;

    const range = RANGE.exec(key);
    if (range) {
      const [, field, op] = range;
      if (!field || !op) continue;
      const kind = spec.filters[field];
      if (kind !== 'number' && kind !== 'date') continue;
      const current =
        (filter[field] as Record<string, unknown> | undefined) ?? {};
      current[`$${op}`] = castValue(field, kind, raw);
      filter[field] = current;
      continue;
    }

    const kind = spec.filters[key];
    if (!kind) continue;
    filter[key] = castValue(key, kind, raw);
  }

  const from = first(query.from);
  const to = first(query.to);
  if (from || to) {
    const range: Record<string, Date> = {};
    if (from) range.$gte = parseDate('from', from);
    if (to) {
      const end = parseDate('to', to);
      if (options.endOfDayTo) end.setUTCHours(23, 59, 59, 999);
      range.$lte = end;
    }
    filter.createdAt = range;
  }

  const keyword = first(query.keyword)?.trim();
  if (keyword && spec.search?.length) {
    const pattern = escapeRegex(keyword.slice(0, 100));
    filter.$or = spec.search.map((field) => ({
      [field]: { $regex: pattern, $options: 'i' },
    }));
  }

  const sort: Record<string, SortOrder> = {};
  const sortParam = first(query.sort);
  if (sortParam) {
    for (const part of sortParam.split(',')) {
      const desc = part.startsWith('-');
      const field = desc ? part.slice(1) : part;
      if (
        field === 'createdAt' ||
        field === 'updatedAt' ||
        spec.sort?.includes(field) ||
        field in spec.filters
      ) {
        sort[field] = desc ? -1 : 1;
      }
    }
  }
  if (!Object.keys(sort).length) sort.createdAt = -1;

  const fieldsParam = first(query.fields);
  const requested = fieldsParam
    ? fieldsParam
        .split(',')
        .filter(
          (field) => spec.select?.includes(field) || field in spec.filters,
        )
    : [];
  const select = requested.length ? requested.join(' ') : '-__v';

  const page = Math.max(parseInt(first(query.page) ?? '', 10) || 1, 1);
  const limit = Math.min(
    Math.max(parseInt(first(query.limit) ?? '', 10) || 10, 1),
    MAX_LIMIT,
  );

  return { filter, sort, select, page, limit, skip: (page - 1) * limit };
}

export function paginationOf(
  page: number,
  limit: number,
  totalDocs: number,
): PaginationResult {
  const result: PaginationResult = {
    currentPage: page,
    limit,
    totalDocs,
    totalPages: Math.ceil(totalDocs / limit),
  };
  if (page * limit < totalDocs) result.next = page + 1;
  if ((page - 1) * limit > 0) result.prev = page - 1;
  return result;
}

/**
 * Runs a paginated list. `scope` (the tenant and any server-side constraints) is applied last, so nothing from the
 * query string can widen it.
 */
export async function findPaginated<T, Row = T>(
  model: Model<T>,
  query: ListQuery,
  spec: ListSpec,
  scope: FilterQuery<T>,
  options: {
    populate?: PopulateOptions | PopulateOptions[];
    endOfDayTo?: boolean;
  } = {},
): Promise<ListResult<Row> & { filter: FilterQuery<T> }> {
  const built = buildListQuery(query, spec, { endOfDayTo: options.endOfDayTo });
  const filter = (
    Object.keys(built.filter).length ? { $and: [scope, built.filter] } : scope
  ) as FilterQuery<T>;
  const totalDocs = await model.countDocuments(filter);

  let cursor = model
    .find(filter)
    .select(built.select)
    .sort(built.sort)
    .skip(built.skip)
    .limit(built.limit)
    .lean<Row[]>();
  if (options.populate)
    cursor = cursor.populate(options.populate as PopulateOptions[]);
  const data = await cursor.exec();

  return {
    results: data.length,
    data,
    paginationResult: paginationOf(built.page, built.limit, totalDocs),
    filter,
  };
}
