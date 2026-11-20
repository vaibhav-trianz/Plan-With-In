// Existing planwithin-backend service (auth, plan generation, saving, history).
// This is a different service from the refinement orchestrator (refineClient.js),
// with its own base URL.
export const BACKEND_BASE_URL =
  process.env.REACT_APP_PLANWITHIN_BACKEND_URL || "https://planwithin-backend.onrender.com";

export const backendUrl = (path) => `${BACKEND_BASE_URL}${path}`;
export const GENERATE_PATH = "/api/plans/generate";
export const SAVE_PATH = "/api/plans/save";
export const historyPath = (userId) => `/api/plans/history/${userId}`;
