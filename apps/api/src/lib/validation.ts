import type { z } from 'zod';
import { badRequest } from './errors.js';

/** Zod issues are surfaced without values so secrets/ciphertext never leak into errors or logs. */
function safeIssues(error: z.ZodError): unknown[] {
  return error.issues.map((issue) => ({ path: issue.path.join('.'), code: issue.code, message: issue.message }));
}

export function parse<T extends z.ZodType>(schema: T, value: unknown, label = 'request'): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw badRequest(`Invalid ${label}`, safeIssues(result.error));
  }
  return result.data;
}
