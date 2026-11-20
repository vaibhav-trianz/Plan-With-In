import { TtlCache } from "./cache";
import type { Plan } from "./types";

/** What the fallback needs to remember about a refinement. */
export interface RefinementRecord {
  refinementId: string;
  /** Normalized plan as it stood before the refinement. */
  currentPlan: Plan;
  /** Plan produced by the repair, when one was produced. */
  repairedPlan?: Plan;
  /** Lower-cased names of places the repair put into the plan. */
  addedNames: string[];
  /** Interests for which the place search found nothing. */
  noPlacesFound: string[];
}

/** In-process refinement state with a short lifetime. */
export class RefinementStore {
  private readonly cache: TtlCache<RefinementRecord>;

  constructor(ttlMs: number) {
    this.cache = new TtlCache<RefinementRecord>(ttlMs);
  }

  save(record: RefinementRecord): void {
    this.cache.set(record.refinementId, record);
  }

  get(refinementId: string): RefinementRecord | undefined {
    return this.cache.get(refinementId);
  }
}
