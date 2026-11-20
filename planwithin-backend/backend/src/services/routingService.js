const axios = require("axios");
const ORS_URL = "https://api.openrouteservice.org/v2/directions/driving-car/geojson";

/**
 * Builds the ORS request body for a leg
 */
function buildRouteBody(from, to) {
  return {
    coordinates: [
      [parseFloat(from.lng), parseFloat(from.lat)],
      [parseFloat(to.lng), parseFloat(to.lat)]
    ],
    preference: "fastest"
  };
}

/**
 * Builds the ORS request headers
 */
function buildRouteHeaders() {
  return {
    Authorization: process.env.ORS_API_KEY,
    "Content-Type": "application/json"
  };
}

/**
 * Turns an ORS summary into time, distance and cost
 */
function summaryToLeg(summary) {
  const distanceKm = summary.distance / 1000;

  return {
    // 2.3x multiplier for realistic urban traffic conditions
    travelTimeMinutes: Math.ceil((summary.duration / 60) * 2.3),
    distanceKm: +distanceKm.toFixed(2),
    travelCost: Math.ceil(distanceKm * 12) // Estimated ₹12/km
  };
}

/**
 * Calculates travel time and cost using OpenRouteService
 */
async function getTravelTimeAndDistance({ from, to }) {
  if (!from?.lat || !to?.lat) {
    throw new Error("Invalid coordinate parameters for routing service");
  }

  try {
    const response = await axios.post(
      ORS_URL,
      buildRouteBody(from, to),
      {
        headers: buildRouteHeaders()
      }
    );

    const summary = response.data.features[0].properties.summary;
    return summaryToLeg(summary);
  } catch (error) {
    console.error("Routing Error: Falling back to distance estimation.");
    const fallbackDist = 5; 
    return {
      travelTimeMinutes: Math.ceil(fallbackDist * 3), // Fallback: 3 mins per km
      distanceKm: fallbackDist,
      travelCost: fallbackDist * 12
    };
  }
}

/**
 * Strict variant of getTravelTimeAndDistance: same ORS request and cost formula,
 * but throws on timeout, error status or malformed answer and never estimates.
 * @param {Object} params - from, to, timeoutMs, signal
 */
async function getTravelTimeAndDistanceStrict({ from, to, timeoutMs, signal }) {
  const coordinates = [from?.lat, from?.lng, to?.lat, to?.lng].map(parseFloat);
  if (!coordinates.every(Number.isFinite)) {
    throw new Error("Invalid coordinate parameters for routing service");
  }

  const config = { headers: buildRouteHeaders() };
  if (timeoutMs) config.timeout = timeoutMs;
  if (signal) config.signal = signal;

  const response = await axios.post(ORS_URL, buildRouteBody(from, to), config);

  if (typeof response.status === "number" && (response.status < 200 || response.status >= 300)) {
    throw new Error(`Routing rejected with status ${response.status}`);
  }

  const summary = response.data?.features?.[0]?.properties?.summary;
  if (!summary || !Number.isFinite(summary.distance) || !Number.isFinite(summary.duration)) {
    throw new Error("Routing service returned a malformed answer");
  }

  return summaryToLeg(summary);
}

module.exports = { getTravelTimeAndDistance, getTravelTimeAndDistanceStrict };
