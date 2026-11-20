import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { Deadline } from '../src/deadline';
import {
  buildRefineGraph,
  NODE,
  routeAfterOutcome,
  routeAfterPlacesGate,
  routeAfterReadPlaces,
  routeConstraints,
} from '../src/graph';
import type { RefineStateType } from '../src/state';
import { createHarness, refineBody } from './helpers';

const root = join(__dirname, '..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? sourceFiles(full) : full.endsWith('.ts') ? [full] : [];
  });
}

const baseState = (patch: Partial<RefineStateType>): RefineStateType =>
  ({ refinementId: 'r1', request: refineBody, ...patch }) as RefineStateType;

describe('guardrails', () => {
  it('the package has no LLM client and declares no model dependency', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    const banned = /openai|anthropic|bedrock|ollama|@langchain\/(?!core|langgraph)|langchain$/i;
    expect(Object.keys(pkg.dependencies).filter((d) => banned.test(d))).toEqual([]);
    for (const file of sourceFiles(join(root, 'src'))) {
      const text = readFileSync(file, 'utf8');
      expect(text).not.toMatch(/from ['"](openai|@anthropic-ai|@aws-sdk\/client-bedrock|@langchain\/(?!core|langgraph))/);
      expect(text).not.toMatch(/ChatOpenAI|ChatAnthropic|ChatBedrock/);
    }
  });

  it('the graph registers every step of the flow and has no model node', () => {
    const { runtime, config } = createHarness();
    const graph = buildRefineGraph({
      clients: runtime.clients,
      bus: runtime.bus,
      store: runtime.store,
      deadline: new Deadline(config.timeLimitMs),
    });
    const names = Object.keys(graph.nodes);
    for (const node of Object.values(NODE)) expect(names).toContain(node);
    expect(names.filter((n) => /llm|model|agent/i.test(n))).toEqual([]);
    expect(NODE.start).toBe('start');
    expect(NODE.constraints).toBe('decision_002_constraints_break_after_repair');
    expect(NODE.end).toBe('end');
  });
});

describe('routing decisions', () => {
  const planEvent = (feasible: boolean) =>
    ({ name: 'PlanRepairChecked', payload: { refinementId: 'r1', feasible, plan: {} } }) as const;

  it('constraints decision: infeasible repair goes to the fallback, feasible goes to the end', () => {
    expect(routeConstraints(baseState({ outcomeEvent: planEvent(false) }))).toBe('fallback');
    expect(routeConstraints(baseState({ outcomeEvent: planEvent(true) }))).toBe('end');
    expect(
      routeConstraints(baseState({ outcomeEvent: { name: 'PlanRegenerated', payload: { refinementId: 'r1', plan: {} } } })),
    ).toBe('end');
  });

  it('after the outcome wait, a regenerated plan goes straight to the end', () => {
    expect(
      routeAfterOutcome(baseState({ outcomeEvent: { name: 'PlanRegenerated', payload: { refinementId: 'r1', plan: {} } } })),
    ).toBe('end');
    expect(routeAfterOutcome(baseState({ outcomeEvent: planEvent(true) }))).toBe(NODE.constraints);
    expect(routeAfterOutcome(baseState({ result: { status: 'kept_unchanged' } }))).toBe('end');
  });

  it('after the places gate, clarification, failed search and earlier halts end the run', () => {
    expect(routeAfterPlacesGate(baseState({}))).toBe('read_places');
    expect(routeAfterPlacesGate(baseState({ result: { status: 'kept_unchanged' } }))).toBe('end');
    expect(
      routeAfterPlacesGate(baseState({ diffEvent: { refinementId: 'r1', needsClarification: true } })),
    ).toBe('end');
    expect(
      routeAfterPlacesGate(baseState({ placesEvent: { refinementId: 'r1', searchFailed: true } })),
    ).toBe('end');
  });

  it('after reading places, a failed search or an earlier halt ends the run', () => {
    expect(routeAfterReadPlaces(baseState({ places: { placesByPreference: {}, searchFailed: false } }))).toBe(
      'await_outcome',
    );
    expect(routeAfterReadPlaces(baseState({ places: { placesByPreference: {}, searchFailed: true } }))).toBe('end');
    expect(routeAfterReadPlaces(baseState({ result: { status: 'kept_unchanged' } }))).toBe('end');
  });
});
