import { Body, Param, Query, type PipeTransform } from '@nestjs/common';
import { z } from 'zod';
import { ApiError } from './errors.js';

/** Validates one part of a request. Messages name the field and never repeat what was sent. */
class ZodPipe<T extends z.ZodType> implements PipeTransform {
  constructor(private readonly schema: T) {}
  transform(value: unknown): z.output<T> {
    const result = this.schema.safeParse(value ?? {});
    if (result.success) return result.data;
    const issue = result.error.issues[0]!;
    const field = issue.path.join('.');
    throw ApiError.invalid('invalid_request', field ? `${field}: ${issue.message}` : issue.message);
  }
}

export const ZBody = (schema: z.ZodType) => Body(new ZodPipe(schema));
export const ZQuery = (schema: z.ZodType) => Query(new ZodPipe(schema));
export const ZParam = (name: string, schema: z.ZodType) => Param(name, new ZodPipe(schema));

const NO_CONTROL = /^[^\p{Cc}\p{Cs}]*$/u;
export const text = (max: number) => z.string().trim().min(1).max(max).regex(NO_CONTROL, 'Contains characters that are not allowed.');
export const optionalText = (max: number) =>
  z.string().trim().max(max).regex(NO_CONTROL, 'Contains characters that are not allowed.').transform((v) => v || undefined).optional();
export const uuid = z.uuid();
export const orderId = z.string().toUpperCase().regex(/^ORD-[0-9A-HJKMNP-TV-Z]{10}$/, 'Not an order ID.');
export const instant = z.iso.datetime({ offset: true }).transform((v) => new Date(v));
export const note = z.object({ note: text(500) });
export const paging = {
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
};
/** Empty query values mean "no filter". */
export const filter = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), schema.optional());
