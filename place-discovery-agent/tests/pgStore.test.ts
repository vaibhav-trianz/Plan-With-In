import { InfrastructureError } from '../src/errors';
import { PgStore, SqlClient, SqlPool } from '../src/pgStore';
import { StoredRefinement } from '../src/store';

interface Recorded {
  text: string;
  values?: unknown[];
}

function fakePool(respond: (text: string, values?: unknown[]) => { rows: Array<Record<string, unknown>>; rowCount: number | null }) {
  const log: Recorded[] = [];
  let released = 0;
  const client: SqlClient = {
    query: async (text, values) => {
      log.push({ text, values });
      return respond(text, values);
    },
  };
  const pool: SqlPool = {
    query: client.query,
    connect: async () => ({ query: client.query, release: () => void (released += 1) }),
  };
  return { pool, log, released: () => released };
}

const record: StoredRefinement = {
  refinementId: 'ref-1',
  searchFailed: false,
  publishedAt: null,
  placesByPreference: {
    Games: { preference: 'Games', places: [{ name: 'Dice Den' }], reused: false, searchTag: 'board games', noPlacesFound: false },
    Eating: { preference: 'Eating', places: [], reused: true, searchTag: 'Eating', noPlacesFound: true },
  },
};

describe('PgStore', () => {
  it('writes the refinement and one row per preference in a transaction', async () => {
    const { pool, log, released } = fakePool(() => ({ rows: [], rowCount: 1 }));
    await expect(new PgStore(pool).saveIfAbsent(record)).resolves.toBe(true);
    const statements = log.map((entry) => entry.text.split(' ')[0]);
    expect(statements).toEqual(['BEGIN', 'INSERT', 'INSERT', 'INSERT', 'COMMIT']);
    const rowInsert = log.find((entry) => entry.text.includes('places_by_preference'));
    expect(rowInsert?.values).toEqual(['ref-1', 'Games', 'board games', false, false, '[{"name":"Dice Den"}]']);
    expect(released()).toBe(1);
  });

  it('reports false and rolls back when the refinement already exists', async () => {
    const { pool, log } = fakePool(() => ({ rows: [], rowCount: 0 }));
    await expect(new PgStore(pool).saveIfAbsent(record)).resolves.toBe(false);
    expect(log.map((entry) => entry.text)).toContain('ROLLBACK');
  });

  it('wraps write failures as infrastructure errors and releases the client', async () => {
    const { pool, released } = fakePool((text) => {
      if (text.startsWith('INSERT INTO refinement_search')) throw new Error('boom');
      return { rows: [], rowCount: 1 };
    });
    await expect(new PgStore(pool).saveIfAbsent(record)).rejects.toBeInstanceOf(InfrastructureError);
    expect(released()).toBe(1);
  });

  it('reads the stored refinement back in preference order', async () => {
    const { pool } = fakePool((text) => {
      if (text.includes('FROM refinement_search')) {
        return { rows: [{ refinement_id: 'ref-1', search_failed: true, published_at: new Date('2025-01-01T00:00:00Z') }], rowCount: 1 };
      }
      return {
        rows: [
          { preference: 'Games', search_tag: 'board games', reused: false, no_places_found: false, places: [{ name: 'Dice Den' }] },
          { preference: 'Eating', search_tag: 'Eating', reused: true, no_places_found: true, places: [] },
        ],
        rowCount: 2,
      };
    });
    const stored = await new PgStore(pool).get('ref-1');
    expect(stored?.searchFailed).toBe(true);
    expect(stored?.publishedAt).toBe('2025-01-01T00:00:00.000Z');
    expect(Object.keys(stored?.placesByPreference ?? {})).toEqual(['Eating', 'Games']);
    expect(stored?.placesByPreference.Games?.places).toEqual([{ name: 'Dice Den' }]);
  });

  it('returns null for an unknown refinement and wraps read failures', async () => {
    const empty = fakePool(() => ({ rows: [], rowCount: 0 }));
    await expect(new PgStore(empty.pool).get('nope')).resolves.toBeNull();
    const broken = fakePool(() => {
      throw new Error('down');
    });
    await expect(new PgStore(broken.pool).get('x')).rejects.toBeInstanceOf(InfrastructureError);
  });

  it('marks a refinement published', async () => {
    const { pool, log } = fakePool(() => ({ rows: [], rowCount: 1 }));
    await new PgStore(pool).markPublished('ref-1', '2025-01-01T00:00:00.000Z');
    expect(log[0].values).toEqual(['ref-1', '2025-01-01T00:00:00.000Z']);
    const broken = fakePool(() => {
      throw new Error('down');
    });
    await expect(new PgStore(broken.pool).markPublished('a', 'b')).rejects.toBeInstanceOf(InfrastructureError);
  });
});
