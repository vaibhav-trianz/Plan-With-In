export const PREFERENCES = ['Eating', 'Shopping', 'Peace', 'Games', 'Reading', 'Sightseeing'] as const;
export type Preference = (typeof PREFERENCES)[number];

export function isPreference(value: unknown): value is Preference {
  return typeof value === 'string' && (PREFERENCES as readonly string[]).includes(value);
}

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** A place record: sanitized JSON data only. */
export type Place = { [key: string]: JsonValue };

export interface PreferenceResult {
  preference: Preference;
  places: Place[];
  reused: boolean;
  searchTag: string;
  noPlacesFound: boolean;
}

export type PlacesByPreference = Partial<Record<Preference, PreferenceResult>>;

export interface PreviousEntry {
  places: Place[];
  searchTag?: string;
}

export interface DiscoveryInput {
  refinementId: string;
  lat: number;
  lng: number;
  preferencesAdded: string[];
  preferencesRemoved: string[];
  searchTags: Record<string, unknown>;
  previousPlaces: unknown;
}

export interface DiscoveryResult {
  placesByPreference: PlacesByPreference;
  noPlacesFound: Preference[];
  searchFailed: boolean;
}

export interface SearchAssignment {
  preference: Preference;
  searchTag: string;
}

export interface Logger {
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}
