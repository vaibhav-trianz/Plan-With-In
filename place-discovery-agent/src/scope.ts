import { readFileSync } from 'fs';
import path from 'path';
import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { z } from 'zod';
import { ScopeModel } from './llm';
import { sanitizePlaces, sanitizeText } from './sanitize';
import {
  DiscoveryInput,
  Logger,
  PREFERENCES,
  Preference,
  PreviousEntry,
  SearchAssignment,
  isPreference,
} from './types';

export const ALLOWED_TOOLS = ['search_places', 'reuse_places'] as const;
export const MAX_MODEL_ATTEMPTS = 2;
const MAX_TAG_LENGTH = 80;

const PROMPT_PATH = path.resolve(__dirname, '..', 'prompts', 'plan_search_scope.md');
let cachedPrompt: string | undefined;

export function loadScopePrompt(): string {
  if (cachedPrompt === undefined) cachedPrompt = readFileSync(PROMPT_PATH, 'utf8');
  return cachedPrompt;
}

/** Turns a search-tag value from the diff or a previous result into a clean string. */
export function normalizeTag(value: unknown): string | undefined {
  let text: string | undefined;
  if (typeof value === 'string') {
    text = value;
  } else if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
    text = value.join(', ');
  }
  if (text === undefined) return undefined;
  const cleaned = sanitizeText(text, MAX_TAG_LENGTH);
  return cleaned === '' ? undefined : cleaned;
}

/** Reads the places already fetched for earlier refinements, keyed by preference. */
export function readPreviousPlaces(raw: unknown): Map<Preference, PreviousEntry> {
  const previous = new Map<Preference, PreviousEntry>();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return previous;
  for (const [key, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!isPreference(key)) continue;
    if (Array.isArray(entry)) {
      previous.set(key, { places: sanitizePlaces(entry) });
    } else if (typeof entry === 'object' && entry !== null) {
      const record = entry as Record<string, unknown>;
      previous.set(key, { places: sanitizePlaces(record.places), searchTag: normalizeTag(record.searchTag) });
    }
  }
  return previous;
}

export interface SearchScope {
  /** Interests that are new or whose search tag changed, with the tag the diff gave (if any). */
  mustSearch: Map<Preference, string | undefined>;
  /** Previously fetched interests that stay as they are. */
  reuse: Map<Preference, PreviousEntry>;
  previous: Map<Preference, PreviousEntry>;
}

function sameTag(a: string | undefined, b: string | undefined): boolean {
  return a !== undefined && b !== undefined && a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Deterministic rule for which interests need a search: only new or changed ones. */
export function computeScope(input: DiscoveryInput): SearchScope {
  const previous = readPreviousPlaces(input.previousPlaces);
  const removed = new Set(input.preferencesRemoved.filter(isPreference));
  const mustSearch = new Map<Preference, string | undefined>();

  for (const name of input.preferencesAdded) {
    if (isPreference(name) && !removed.has(name)) {
      mustSearch.set(name, normalizeTag(input.searchTags[name]));
    }
  }

  const reuse = new Map<Preference, PreviousEntry>();
  for (const [preference, entry] of previous) {
    if (removed.has(preference) || mustSearch.has(preference)) continue;
    const diffTag = normalizeTag(input.searchTags[preference]);
    if (diffTag !== undefined && !sameTag(diffTag, entry.searchTag)) {
      mustSearch.set(preference, diffTag);
    } else {
      reuse.set(preference, entry);
    }
  }
  return { mustSearch, reuse, previous };
}

const ProposalSchema = z.object({
  actions: z.array(
    z.object({
      tool: z.string(),
      preference: z.string(),
      searchTag: z.string().optional(),
    }),
  ),
});

export type ScopeProposal = z.infer<typeof ProposalSchema>;

function extractJson(content: unknown): unknown {
  const text =
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content
            .map((part) => (typeof part === 'object' && part !== null && 'text' in part ? String((part as { text: unknown }).text) : ''))
            .join('')
        : '';
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return undefined;
  return JSON.parse(text.slice(start, end + 1));
}

/** Asks the model which interests to search; returns null when it gives no usable answer. */
export async function proposeScope(
  model: ScopeModel,
  scope: SearchScope,
  input: DiscoveryInput,
  logger: Logger,
): Promise<ScopeProposal | null> {
  const context = {
    previous: [...scope.previous].map(([preference, entry]) => ({
      preference,
      searchTag: entry.searchTag ?? null,
      placeCount: entry.places.length,
    })),
    added: input.preferencesAdded.filter(isPreference),
    removed: input.preferencesRemoved.filter(isPreference),
    tags: Object.fromEntries(
      PREFERENCES.flatMap((name) => {
        const tag = normalizeTag(input.searchTags[name]);
        return tag === undefined ? [] : [[name, tag]];
      }),
    ),
    candidates: [...scope.mustSearch].map(([preference, searchTag]) => ({ preference, searchTag: searchTag ?? null })),
  };
  const messages = [new SystemMessage(loadScopePrompt()), new HumanMessage(JSON.stringify(context))];

  for (let attempt = 1; attempt <= MAX_MODEL_ATTEMPTS; attempt += 1) {
    try {
      const reply = await model.invoke(messages);
      const parsed = ProposalSchema.safeParse(extractJson(reply.content));
      if (parsed.success) return parsed.data;
      logger.warn('scope proposal did not match the expected shape', { attempt });
    } catch (error) {
      logger.warn('scope proposal call failed', {
        attempt,
        reason: error instanceof Error ? error.message : 'unknown',
      });
    }
  }
  return null;
}

export interface GuardedPlan {
  searches: SearchAssignment[];
  reuse: Map<Preference, PreviousEntry>;
}

/**
 * Code guard: whatever the model proposed, only new or changed interests are searched.
 * Calls to tools outside the allowlist and searches of unchanged interests are rejected and logged.
 */
export function guardProposal(proposal: ScopeProposal | null, scope: SearchScope, logger: Logger): GuardedPlan {
  const modelTags = new Map<Preference, string>();
  for (const action of proposal?.actions ?? []) {
    if (!(ALLOWED_TOOLS as readonly string[]).includes(action.tool)) {
      logger.warn('rejected model action: tool not in allowlist', { tool: sanitizeText(action.tool, 40) });
      continue;
    }
    if (!isPreference(action.preference)) {
      logger.warn('rejected model action: unknown preference', { tool: action.tool });
      continue;
    }
    if (action.tool === 'search_places') {
      if (!scope.mustSearch.has(action.preference)) {
        logger.warn('rejected model action: search of an unchanged interest', { preference: action.preference });
        continue;
      }
      const tag = normalizeTag(action.searchTag);
      if (tag !== undefined) modelTags.set(action.preference, tag);
    } else if (scope.mustSearch.has(action.preference)) {
      logger.warn('rejected model action: reuse of a new or changed interest', { preference: action.preference });
    }
  }

  const searches: SearchAssignment[] = [];
  for (const [preference, diffTag] of scope.mustSearch) {
    searches.push({ preference, searchTag: diffTag ?? modelTags.get(preference) ?? preference });
  }
  return { searches, reuse: scope.reuse };
}
