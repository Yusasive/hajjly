import { PipeTransform } from '@nestjs/common';
import type { ZodType } from 'zod';

/**
 * Validates a request body against a shared Zod schema from @hajjly/shared, so
 * web and API use the same rules. A ZodError is rendered by ErrorFilter as 400.
 */
export class ZodPipe<T extends ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}

  transform(value: unknown) {
    return this.schema.parse(value);
  }
}
