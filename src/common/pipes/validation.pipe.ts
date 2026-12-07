import {
  StandardSchemaValidationPipe,
  type ArgumentMetadata,
} from '@nestjs/common';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import {
  ValidationFailedException,
  type FieldError,
} from '../exceptions/validation-failed.exception.js';

const pathOf = (issue: StandardSchemaV1.Issue) =>
  (issue.path ?? [])
    .map((segment) =>
      typeof segment === 'object' ? String(segment.key) : String(segment),
    )
    .join('.');

/**
 * Validates every parameter that declares a `schema` and answers with the legacy express-validator body:
 * `{ errors: [{ type, msg, path, location }] }`. Values are not echoed back (they may hold passwords).
 */
export class ValidationPipe extends StandardSchemaValidationPipe {
  constructor() {
    super({ transform: true });
  }

  override async transform<T = unknown>(
    value: T,
    metadata: ArgumentMetadata,
  ): Promise<T> {
    try {
      return await super.transform(value, metadata);
    } catch (error) {
      if (error instanceof IssuesError) {
        const location = metadata.type === 'param' ? 'params' : metadata.type;
        throw new ValidationFailedException(
          error.issues.map<FieldError>((issue) => ({
            type: 'field',
            msg: issue.message,
            path: [metadata.data, pathOf(issue)].filter(Boolean).join('.'),
            location,
          })),
        );
      }
      throw error;
    }
  }

  protected override exceptionFactory = (
    issues: readonly StandardSchemaV1.Issue[],
  ) => new IssuesError(issues);
}

class IssuesError extends Error {
  constructor(readonly issues: readonly StandardSchemaV1.Issue[]) {
    super('validation failed');
  }
}
