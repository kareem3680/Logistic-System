import { HttpException, HttpStatus } from '@nestjs/common';

export interface FieldError {
  type: 'field';
  msg: string;
  path: string;
  location: string;
}

/** A 400 carrying express-validator style errors: the legacy `{ errors: [...] }` body. */
export class ValidationFailedException extends HttpException {
  constructor(readonly errors: FieldError[]) {
    super({ errors }, HttpStatus.BAD_REQUEST);
  }
}
