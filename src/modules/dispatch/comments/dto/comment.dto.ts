import { z } from 'zod';
import type { Load } from '../../entities/load.schema.js';

const text = (required: string) =>
  z
    .string({ error: required })
    .trim()
    .min(1, required)
    .max(500, 'Comment text must be between 1 and 500 characters');
const type = z.enum(['dispatcher', 'driver'], {
  error: 'Comment type must be either dispatcher or driver',
});

/** `type` is required from staff and ignored from drivers (theirs are always `driver`): checked in the service. */
export const addCommentSchema = z.object({
  text: text('Comment text is required'),
  type: type.optional(),
});
export type AddCommentDto = z.infer<typeof addCommentSchema>;

export const updateCommentSchema = z.object({
  text: text('Updated comment text is required'),
  type: type.optional(),
});
export type UpdateCommentDto = z.infer<typeof updateCommentSchema>;

const person = (ref: unknown) => {
  if (!ref || typeof ref !== 'object' || !('_id' in ref)) return ref;
  const { _id, name, jobId } = ref as {
    _id: unknown;
    name?: string;
    jobId?: number;
  };
  return { _id, name, jobId };
};

/** The comments as the legacy route returned them: stored fields, `_id` included, authors populated. */
export const toCommentsResponse = (
  loadId: string,
  comments: Load['comments'] | undefined,
) => ({
  loadId,
  comments: (comments ?? []).map((c) => ({
    _id: c._id,
    text: c.text,
    type: c.type,
    addedBy: person(c.addedBy),
    updatedBy: person(c.updatedBy),
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  })),
});
