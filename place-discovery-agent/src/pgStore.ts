import { Pool } from 'pg';
import { RefinementStore, StoredRefinement } from './store';
import { InfrastructureError } from './errors';
import { Place, PlacesByPreference, PREFERENCES, PreferenceResult, isPreference } from './types';

export interface SqlClient {
  query(text: string, values?: unknown[]): Promise<{ rows: Array<Record<string, unknown>>; rowCount: number | null }>;
}

export interface SqlPool extends SqlClient {
  connect(): Promise<SqlClient & { release(): void }>;
}

/** Wraps a pg Pool in the narrow interface the store needs. */
export function wrapPgPool(pool: Pool): SqlPool {
  return {
    query: (text, values) => pool.query(text, values),
    connect: async () => {
      const client = await pool.connect();
      return { query: (text, values) => client.query(text, values), release: () => client.release() };
    },
  };
}

/** Postgres-backed store over the refinement_search and places_by_preference tables. */
export class PgStore implements RefinementStore {
  constructor(private readonly pool: SqlPool) {}

  async get(refinementId: string): Promise<StoredRefinement | null> {
    try {
      const header = await this.pool.query(
        'SELECT refinement_id, search_failed, published_at FROM refinement_search WHERE refinement_id = $1',
        [refinementId],
      );
      if (header.rows.length === 0) return null;
      const rows = await this.pool.query(
        'SELECT preference, search_tag, reused, no_places_found, places FROM places_by_preference WHERE refinement_id = $1',
        [refinementId],
      );
      const placesByPreference: PlacesByPreference = {};
      for (const name of PREFERENCES) {
        const row = rows.rows.find((candidate) => candidate.preference === name);
        if (row && isPreference(row.preference)) {
          const entry: PreferenceResult = {
            preference: row.preference,
            places: row.places as Place[],
            reused: row.reused === true,
            searchTag: String(row.search_tag),
            noPlacesFound: row.no_places_found === true,
          };
          placesByPreference[name] = entry;
        }
      }
      const published = header.rows[0].published_at;
      return {
        refinementId,
        searchFailed: header.rows[0].search_failed === true,
        placesByPreference,
        publishedAt: published instanceof Date ? published.toISOString() : published ? String(published) : null,
      };
    } catch (error) {
      throw new InfrastructureError(`storage read failed: ${error instanceof Error ? error.message : 'unknown'}`);
    }
  }

  async saveIfAbsent(record: StoredRefinement): Promise<boolean> {
    let client: (SqlClient & { release(): void }) | undefined;
    try {
      client = await this.pool.connect();
      await client.query('BEGIN');
      const inserted = await client.query(
        'INSERT INTO refinement_search (refinement_id, search_failed, published_at) VALUES ($1, $2, $3) ON CONFLICT (refinement_id) DO NOTHING',
        [record.refinementId, record.searchFailed, record.publishedAt],
      );
      if (inserted.rowCount === 0) {
        await client.query('ROLLBACK');
        return false;
      }
      for (const entry of Object.values(record.placesByPreference)) {
        await client.query(
          'INSERT INTO places_by_preference (refinement_id, preference, search_tag, reused, no_places_found, places) VALUES ($1, $2, $3, $4, $5, $6::jsonb)',
          [
            record.refinementId,
            entry.preference,
            entry.searchTag,
            entry.reused,
            entry.noPlacesFound,
            JSON.stringify(entry.places),
          ],
        );
      }
      await client.query('COMMIT');
      return true;
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => undefined);
      throw new InfrastructureError(`storage write failed: ${error instanceof Error ? error.message : 'unknown'}`);
    } finally {
      client?.release();
    }
  }

  async markPublished(refinementId: string, publishedAt: string): Promise<void> {
    try {
      await this.pool.query('UPDATE refinement_search SET published_at = $2 WHERE refinement_id = $1', [
        refinementId,
        publishedAt,
      ]);
    } catch (error) {
      throw new InfrastructureError(`storage update failed: ${error instanceof Error ? error.message : 'unknown'}`);
    }
  }
}
