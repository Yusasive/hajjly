import type { FieldValues, Path, UseFormSetError } from 'react-hook-form';
import { ApiClientError } from './api';

/**
 * The API validates every body with the shared Zod schemas and returns
 * field errors as details.fields. This puts them on the matching inputs, so
 * Zod never has to ship to the browser (TRD 12.2 JavaScript budget).
 * Returns a message for errors that are not about a single field.
 */
export function applyServerErrors<T extends FieldValues>(err: unknown, setError: UseFormSetError<T>, fields: readonly Path<T>[]): string | undefined {
  if (!(err instanceof ApiClientError)) return 'Something went wrong. Please try again.';
  const fieldErrors = (err.details.fields ?? {}) as Record<string, string[] | undefined>;
  let placed = false;
  for (const name of fields) {
    const message = fieldErrors[name]?.[0];
    if (message) {
      setError(name, { type: 'server', message });
      placed = true;
    }
  }
  return placed ? undefined : err.message;
}
