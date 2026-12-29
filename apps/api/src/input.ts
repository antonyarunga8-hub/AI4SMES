import { BadRequestException } from '@nestjs/common';
import { CURRENCIES } from './money.js';

export const refuse = (code: string, field: string, message: string): never => {
  throw new BadRequestException({ code, field, message });
};

/** Returns the clean value, or undefined if the value is not acceptable. */
type Check = (value: string) => unknown;
type Rule = { check: Check; required?: boolean };
export type Rules = Record<string, Rule>;

const COUNTRIES = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' });
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export const text = (longest: number): Check => (value) => (value.length <= longest && !/[^\P{Cc}\n\r\t]/u.test(value) ? value : undefined);
export const line = (longest: number): Check => (value) => (/[\n\r\t]/.test(value) ? undefined : text(longest)(value));
export const oneOf = (...allowed: string[]): Check => (value) => (allowed.includes(value) ? value : undefined);
export const email: Check = (value) => (/^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(value) && value.length <= 254 ? value.toLowerCase() : undefined);
export const phone: Check = (value) => (/^\+?[\d\s()./-]{3,30}$/.test(value) && /\d{3}/.test(value.replace(/\D/g, '')) ? value : undefined);
export const country: Check = (value) => (/^[A-Z]{2}$/.test(value) && COUNTRIES.of(value) ? value : undefined);
export const currency: Check = (value) => (CURRENCIES.has(value) ? value : undefined);
export const id: Check = (value) => (UUID.test(value) ? value : undefined);
export const amount: Check = (value) => (/^\d{1,12}(\.\d{1,4})?$/.test(value) ? value : undefined);
/** Only web addresses, because it is shown as a link. */
export const website: Check = (value) => {
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(value) ? value : `https://${value}`);
    return /^https?:$/.test(url.protocol) && url.hostname.includes('.') && !url.username && url.href.length <= 300 ? url.href : undefined;
  } catch {
    return undefined;
  }
};
/** A day without a time, for example 2027-01-31. */
export const day: Check = (value) => {
  const date = /^(19|20)\d\d-\d\d-\d\d$/.test(value) ? new Date(`${value}T00:00:00Z`) : undefined;
  return date && !Number.isNaN(+date) && date.toISOString().startsWith(value) ? date : undefined;
};

export const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

export function asObject(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) throw new BadRequestException({ code: 'INVALID_BODY', message: 'Send a JSON object.' });
  return body as Record<string, unknown>;
}

/** Checks every field sent. Unknown fields are refused. For a new record, required fields must be there. */
export function read(body: Record<string, unknown>, rules: Rules, isNew: boolean): Record<string, any> {
  const values: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(body)) {
    const rule = Object.hasOwn(rules, field) ? rules[field] : refuse('UNKNOWN_FIELD', field.slice(0, 50), 'This field does not exist.');
    if (value !== null && typeof value !== 'string') refuse('INVALID_FIELD', field, 'Send text or null.');
    const given = ((value as string | null) ?? '').trim();
    values[field] = given === '' ? null : rule.check(given);
    if (values[field] === undefined) refuse('INVALID_FIELD', field, `Check the field "${field}".`);
    if (values[field] === null && rule.required) refuse('MISSING_FIELD', field, `The field "${field}" is needed.`);
  }
  if (isNew) for (const [field, rule] of Object.entries(rules)) if (rule.required && !(field in values)) refuse('MISSING_FIELD', field, `The field "${field}" is needed.`);
  return values;
}
