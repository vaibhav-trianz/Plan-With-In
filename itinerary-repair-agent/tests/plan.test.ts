import { computeAffected, dropActivities, exceedsHalf, groupSegments, legKey, neighbouringLegs, replaceAffected, withTotals } from "../src/plan";
import type { Diff } from "../src/types";
import { makePlace, makePlan } from "./helpers";

const names = (n: number): string[] => Array.from({ length: n }, (_, i) => `p${i}`);
const diff = (extra: Partial<Diff>): Diff => ({ needsClarification: false, ...extra });

describe("threshold check", () => {
  it("with 10 activity steps, 5 affected goes to repair and 6 affected to regeneration", () => {
    const plan = makePlan(names(10));
    const five = computeAffected(plan, diff({ preferencesRemoved: names(5) }));
    const six = computeAffected(plan, diff({ preferencesRemoved: names(6) }));
    expect(five.activityCount).toBe(10);
    expect(five.affectedCount).toBe(5);
    expect(exceedsHalf(five)).toBe(false);
    expect(exceedsHalf(six)).toBe(true);
  });

  it("with 4 activity steps, 2 affected goes to repair and 3 affected to regeneration", () => {
    const plan = makePlan(names(4));
    expect(exceedsHalf(computeAffected(plan, diff({ preferencesRemoved: names(2) })))).toBe(false);
    expect(exceedsHalf(computeAffected(plan, diff({ preferencesRemoved: names(3) })))).toBe(true);
  });

  it("counts added interests as slots next to removed steps", () => {
    const plan = makePlan(names(4));
    const summary = computeAffected(plan, diff({ preferencesRemoved: ["p0"], preferencesAdded: ["zoo", "beach", "mall"] }));
    expect(summary.affectedCount).toBe(4);
    expect(exceedsHalf(summary)).toBe(true);
  });

  it("a budget-only change affects nothing", () => {
    const summary = computeAffected(makePlan(names(4)), diff({ budget: 500 }));
    expect(summary.affectedCount).toBe(0);
    expect(summary.replaceIndices).toEqual([]);
    expect(exceedsHalf(summary)).toBe(false);
  });

  it("resolves steps the diff lists by index and ignores non-activity entries", () => {
    const plan = makePlan(names(3));
    const summary = computeAffected(plan, diff({ affectedSteps: [1, 0, { index: 3 }, "5", 99] }));
    expect(summary.replaceIndices).toEqual([1, 3, 5]);
  });
});

describe("repair helpers", () => {
  const plan = makePlan(["museum", "park", "cafe", "mall"]);

  it("replaces only the affected activity step and leaves every other step identical", () => {
    const summary = computeAffected(plan, diff({ preferencesRemoved: ["park"], preferencesAdded: ["zoo"] }));
    const result = replaceAffected(plan.steps, summary, ["museum", "cafe", "mall", "zoo"], { zoo: [makePlace("Zoo One", 12.95, 77.55)] });
    expect(result.changedActivities).toEqual([3]);
    expect(result.steps[3].description).toBe("ZOO: Zoo One");
    expect(result.steps[2].description).toBe("Head towards Zoo One");
    result.steps.forEach((step, i) => {
      if (i !== 2 && i !== 3) expect(step).toBe(plan.steps[i]);
    });
    expect(result.addedNames).toEqual(["zoo one"]);
    expect(result.noPlaces).toEqual([]);
  });

  it("never picks a candidate that is already in the plan", () => {
    const summary = computeAffected(plan, diff({ preferencesRemoved: ["park"] }));
    const existing = "museum spot 0";
    const places = { museum: [makePlace(existing, 12.9, 77.5), makePlace("New Museum", 12.91, 77.51)] };
    const result = replaceAffected(plan.steps, summary, ["museum"], places);
    expect(result.steps[3].description).toBe("MUSEUM: New Museum");
    const names = result.steps.filter((s) => s.action === "ACTIVITY").map((s) => s.description);
    expect(new Set(names).size).toBe(names.length);
  });

  it("keeps the old step and records no places when no unused candidate exists for a changed interest", () => {
    const summary = computeAffected(plan, diff({ preferencesRemoved: ["park"] }));
    const result = replaceAffected(plan.steps, summary, ["museum"], { museum: [makePlace("museum spot 0", 12.9, 77.5)] });
    expect(result.steps).toEqual(plan.steps);
    expect(result.changedActivities).toEqual([]);
    expect(result.noPlaces).toEqual(["museum"]);
  });

  it("skips the slot of a new interest when no candidate exists", () => {
    const summary = computeAffected(plan, diff({ preferencesAdded: ["zoo"] }));
    const result = replaceAffected(plan.steps, summary, ["museum", "zoo"], { zoo: [] });
    expect(result.steps).toEqual(plan.steps);
    expect(result.noPlaces).toEqual(["zoo"]);
  });

  it("inserts a new interest before the return step with its travel leg", () => {
    const summary = computeAffected(plan, diff({ preferencesAdded: ["zoo"] }));
    const result = replaceAffected(plan.steps, summary, ["zoo"], { zoo: [makePlace("Zoo One", 12.95, 77.55)] });
    expect(result.steps).toHaveLength(plan.steps.length + 2);
    expect(result.steps[result.steps.length - 1].action).toBe("RETURN");
    expect(result.steps[result.changedActivities[0]].description).toBe("ZOO: Zoo One");
    expect(neighbouringLegs(result.steps, result.changedActivities)).toEqual([result.changedActivities[0] - 1, result.changedActivities[0] + 1]);
  });

  it("prefers the candidate nearest the neighbouring activities, then the best rating", () => {
    const summary = computeAffected(plan, diff({ preferencesRemoved: ["park"], preferencesAdded: ["zoo"] }));
    const far = makePlace("Far Zoo", 20, 80, 5);
    const near = makePlace("Near Zoo", 12.93, 77.53, 3);
    const result = replaceAffected(plan.steps, summary, ["zoo"], { zoo: [far, near] });
    expect(result.steps[3].description).toBe("ZOO: Near Zoo");
  });

  it("marks only the legs next to changed steps and groups independent segments", () => {
    expect(neighbouringLegs(plan.steps, [3])).toEqual([2, 4]);
    expect(groupSegments([8, 0, 2, 6])).toEqual([[0, 2], [6, 8]]);
  });

  it("keys a leg by its two end places and the travel mode", () => {
    const base = legKey(plan.steps, 2, plan.address);
    expect(base).toContain("driving-car");
    expect(legKey(plan.steps, 2, plan.address)).toBe(base);
    const moved = plan.steps.map((s, i) => (i === 3 ? { ...s, location: "Elsewhere" } : s));
    expect(legKey(moved, 2, plan.address)).not.toBe(base);
    const walking = plan.steps.map((s, i) => (i === 2 ? { ...s, mode: "foot-walking" } : s));
    expect(legKey(walking, 2, plan.address)).not.toBe(base);
  });

  it("drops an activity with its leading leg and marks the following leg for recomputation", () => {
    const result = dropActivities(plan.steps, new Set([5]));
    expect(result.steps).toHaveLength(plan.steps.length - 2);
    expect(result.steps.filter((s) => s.action === "ACTIVITY")).toHaveLength(3);
    expect(result.legIndices).toEqual([4]);
    expect(result.steps[4].action).toBe("TRAVEL");
  });

  it("sums time and cost into the totals", () => {
    const totals = withTotals(plan);
    expect(totals.totalTimeUsed).toBe(plan.steps.reduce((s, x) => s + (x.time ?? 0), 0));
    expect(totals.totalCost).toBe(plan.steps.reduce((s, x) => s + (x.cost ?? 0), 0));
  });
});
