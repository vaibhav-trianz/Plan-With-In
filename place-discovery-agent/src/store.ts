import { PlacesByPreference } from './types';

export interface StoredRefinement {
  refinementId: string;
  searchFailed: boolean;
  placesByPreference: PlacesByPreference;
  publishedAt: string | null;
}

export interface RefinementStore {
  get(refinementId: string): Promise<StoredRefinement | null>;
  /** Inserts the refinement unless one with the same id exists; returns whether it was inserted. */
  saveIfAbsent(record: StoredRefinement): Promise<boolean>;
  markPublished(refinementId: string, publishedAt: string): Promise<void>;
}

export class MemoryStore implements RefinementStore {
  private readonly records = new Map<string, StoredRefinement>();

  async get(refinementId: string): Promise<StoredRefinement | null> {
    const record = this.records.get(refinementId);
    return record ? structuredClone(record) : null;
  }

  async saveIfAbsent(record: StoredRefinement): Promise<boolean> {
    if (this.records.has(record.refinementId)) return false;
    this.records.set(record.refinementId, structuredClone(record));
    return true;
  }

  async markPublished(refinementId: string, publishedAt: string): Promise<void> {
    const record = this.records.get(refinementId);
    if (record) record.publishedAt = publishedAt;
  }
}
