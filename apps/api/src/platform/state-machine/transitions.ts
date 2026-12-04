import { HttpStatus } from '@nestjs/common';
import { ApiError } from '../http/api-error';

/**
 * A table of allowed status changes. State machine services (*.state-machine.ts)
 * use it so every transition is checked the same way (Architecture principle 3).
 */
export class Transitions<S extends string> {
  constructor(
    private readonly entity: string,
    private readonly table: Record<S, readonly S[]>,
  ) {}

  can(from: S, to: S): boolean {
    return this.table[from]?.includes(to) ?? false;
  }

  assert(from: S, to: S): void {
    if (!this.can(from, to)) {
      throw new ApiError('INVALID_TRANSITION', `A ${this.entity.toLowerCase()} cannot move from ${from} to ${to}.`, HttpStatus.CONFLICT, { from, to });
    }
  }
}
