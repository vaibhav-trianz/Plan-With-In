import { Place, Preference } from './types';

interface CacheEntry {
  places: Place[];
  storedAt: number;
}

const DEFAULT_TTL_MS = 30 * 60 * 1000;
const DEFAULT_MAX_ENTRIES = 200;

/** Small in-memory cache of fetched places keyed by rounded location, preference and search tag. */
export class PlaceCache {
  private readonly entries = new Map<string, CacheEntry>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly ttlMs: number = DEFAULT_TTL_MS,
    private readonly maxEntries: number = DEFAULT_MAX_ENTRIES,
  ) {}

  static key(lat: number, lng: number, preference: Preference, searchTag: string): string {
    return `${lat.toFixed(2)}|${lng.toFixed(2)}|${preference}|${searchTag.trim().toLowerCase()}`;
  }

  get(key: string): Place[] | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (this.now() - entry.storedAt > this.ttlMs) {
      this.entries.delete(key);
      return undefined;
    }
    return entry.places;
  }

  set(key: string, places: Place[]): void {
    if (this.entries.size >= this.maxEntries && !this.entries.has(key)) {
      const oldest = this.entries.keys().next();
      if (!oldest.done) this.entries.delete(oldest.value);
    }
    this.entries.set(key, { places, storedAt: this.now() });
  }
}
