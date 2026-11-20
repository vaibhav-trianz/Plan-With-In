import { JsonValue, Place } from './types';

// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;

const MAX_TEXT_LENGTH = 200;
const MAX_KEY_LENGTH = 60;
const MAX_ARRAY_ITEMS = 50;
const MAX_OBJECT_KEYS = 40;
const MAX_DEPTH = 4;
const MAX_PLACES = 50;

/** Removes control characters and limits the length. The text is otherwise left exactly as received. */
export function sanitizeText(value: string, maxLength: number = MAX_TEXT_LENGTH): string {
  return value.replace(CONTROL_CHARACTERS, '').trim().slice(0, maxLength);
}

function sanitizeValue(value: unknown, depth: number): JsonValue | undefined {
  if (typeof value === 'string') return sanitizeText(value);
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'boolean') return value;
  if (value === null) return null;
  if (depth >= MAX_DEPTH) return undefined;
  if (Array.isArray(value)) {
    const items: JsonValue[] = [];
    for (const item of value.slice(0, MAX_ARRAY_ITEMS)) {
      const cleaned = sanitizeValue(item, depth + 1);
      if (cleaned !== undefined) items.push(cleaned);
    }
    return items;
  }
  if (typeof value === 'object') {
    const result: { [key: string]: JsonValue } = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>).slice(0, MAX_OBJECT_KEYS)) {
      const cleanedKey = sanitizeText(key, MAX_KEY_LENGTH);
      const cleaned = sanitizeValue(entry, depth + 1);
      if (cleanedKey !== '' && cleaned !== undefined) result[cleanedKey] = cleaned;
    }
    return result;
  }
  return undefined;
}

/** Sanitizes one place record; anything that is not a plain object is dropped. */
export function sanitizePlace(raw: unknown): Place | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const cleaned = sanitizeValue(raw, 0);
  if (typeof cleaned !== 'object' || cleaned === null || Array.isArray(cleaned)) return null;
  return cleaned;
}

/** Sanitizes a list of places, dropping entries that are not objects and capping the list length. */
export function sanitizePlaces(raw: unknown): Place[] {
  if (!Array.isArray(raw)) return [];
  const places: Place[] = [];
  for (const item of raw.slice(0, MAX_PLACES)) {
    const place = sanitizePlace(item);
    if (place) places.push(place);
  }
  return places;
}
