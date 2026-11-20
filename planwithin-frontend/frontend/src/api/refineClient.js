import axios from "axios";

// Backend base address for the refinement call, defined once here.
// Set REACT_APP_REFINEMENT_ORCHESTRATOR_URL at build time.
export const REFINE_BASE_URL =
  process.env.REACT_APP_REFINEMENT_ORCHESTRATOR_URL || "";

export const REFINE_PATH = "/api/plans/refine";

// The server owns the single retry and the time limit; this is only a guard.
export const REFINE_TIMEOUT_MS = 12000;

export const REFINE_STATUSES = ["applied", "needs_clarification", "kept_unchanged", "fallback"];

export class RefineError extends Error {
  constructor(type, message) {
    super(message);
    this.name = "RefineError";
    this.type = type; // invalid_request | time_limit | network
  }
}

const toRefineError = (err) => {
  const status = err?.response?.status;
  if (status === 400) {
    return new RefineError("invalid_request", "We could not understand that request. Please rephrase it and try again.");
  }
  if (status === 504 || err?.code === "ECONNABORTED" || err?.code === "ETIMEDOUT" || err?.code === "ERR_CANCELED") {
    return new RefineError("time_limit", "Refinement took too long, so your current plan was kept. Please try again.");
  }
  return new RefineError("network", "Could not reach the server. Check your connection and try again.");
};

// POST /api/plans/refine — no sign-in, no Authorization header, no retry.
export const refinePlan = async ({ userInput, currentPlan, requestText, placesByPreference, clarificationAnswer }) => {
  const body = { userInput, currentPlan, requestText };
  if (placesByPreference) body.placesByPreference = placesByPreference;
  if (clarificationAnswer) body.clarificationAnswer = clarificationAnswer;

  let res;
  try {
    res = await axios.post(`${REFINE_BASE_URL}${REFINE_PATH}`, body, {
      timeout: REFINE_TIMEOUT_MS,
      headers: { "Content-Type": "application/json" }
    });
  } catch (err) {
    throw toRefineError(err);
  }

  const data = res?.data || {};
  return {
    status: REFINE_STATUSES.includes(data.status) ? data.status : "kept_unchanged",
    plan: data.plan || null,
    planType: data.planType || null,
    message: data.message || "",
    userInput: data.userInput || null,
    suggestedOptions: Array.isArray(data.suggestedOptions) ? data.suggestedOptions : [],
    clarifyingQuestion: data.clarifyingQuestion || "",
    placesByPreference: data.placesByPreference || null
  };
};
