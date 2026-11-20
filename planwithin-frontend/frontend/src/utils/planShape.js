// Shared plan-shape helpers: turn the raw plan produced by the backend into the
// display plan used by the plan page (first load and every refined plan).

// The generate response may wrap the plan in `bestPlan`; unwrap it.
export const unwrapRawPlan = (raw) => (raw && raw.bestPlan ? raw.bestPlan : raw);

export const normalizeStep = (s) => {
  const safeName = s.name || s.description || "";
  const nameLower = safeName.toLowerCase();
  const isTravel = nameLower.includes("travel");
  const isReturn = nameLower.includes("return") || nameLower.includes("complete");

  // CASCADING FALLBACK LOGIC
  // 1. Try specific return key -> 2. Try general travel key -> 3. Try general cost key -> 4. Default
  const stepCost = isReturn
    ? (Number(s.travelCostToStart) || Number(s.travelCost) || Number(s.cost) || 0)
    : isTravel
    ? (Number(s.travelCost) || Number(s.cost) || 0)
    : (Number(s.averageSpend) || Number(s.cost) || 0);

  const stepTime = isReturn
    ? (Number(s.travelTimeToStart) || Number(s.travelTimeFromStart) || Number(s.duration) || Number(s.time) || 0)
    : isTravel
    ? (Number(s.travelTimeFromStart) || Number(s.duration) || Number(s.time) || 0)
    : (Number(s.averageTime) || Number(s.time) || 0);

  return {
    action: isTravel ? "TRANSPORT" : isReturn ? "END" : (s.category || "VISIT"),
    description: safeName || "Activity",
    location: (isTravel || isReturn) ? "" : (s.city || s.location || ""),
    time: Math.round(stepTime),
    cost: Math.round(stepCost)
  };
};

// Raw backend plan -> { totalTimeUsed, totalCost, steps } display plan.
// Totals are calculated purely from what is displayed to keep the header accurate.
export const normalizePlan = (raw) => {
  const sourcePlan = unwrapRawPlan(raw) || {};
  const steps = (sourcePlan.steps || []).map(normalizeStep);
  return {
    totalTimeUsed: steps.reduce((sum, s) => sum + s.time, 0),
    totalCost: steps.reduce((sum, s) => sum + s.cost, 0),
    steps
  };
};
