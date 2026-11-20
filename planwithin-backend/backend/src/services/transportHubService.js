const HUB_QUERIES = [
  `railway=station`,
  `aeroway=aerodrome`
];

const HUB_USER_AGENT = "PlanWithIn/1.0 (Academic Project)";

function buildHubUrl(lat, lng, query) {
  return `https://nominatim.openstreetmap.org/search?format=json&limit=3&lat=${lat}&lon=${lng}&radius=8000&q=${query}`;
}

/**
 * Normalize data for consistency in the frontend
 */
function toHubObjects(results) {
  return results.map(hub => ({
    name: hub.display_name?.split(",")[0] || "Transport Hub",
    type: hub.address?.aeroway ? "AIRPORT" : "RAILWAY",
    lat: Number(hub.lat),
    lng: Number(hub.lon)
  }));
}

/**
 * Identifies major transport hubs (Airports/Railways) near the user
 */
async function getNearbyTransportHubs({ lat, lng }) {
  const queries = HUB_QUERIES;

  const results = [];

  for (const query of queries) {
    try {
      const url = buildHubUrl(lat, lng, query);
      
      const res = await fetch(url, {
        headers: { "User-Agent": HUB_USER_AGENT }
      });

      const data = await res.json();

      if (Array.isArray(data)) {
        results.push(...data);
      }
    } catch (err) {
      console.error(`Transport Hub Fetch Failed (${query}):`, err.message);
    }
  }

  return toHubObjects(results);
}

/**
 * Strict variant of getNearbyTransportHubs: both queries run in parallel and any
 * failure or timeout is thrown, so an empty list means no hub exists.
 * @param {Object} params - lat, lng, timeoutMs, signal
 */
async function getNearbyTransportHubsStrict({ lat, lng, timeoutMs, signal }) {
  const signals = [];
  if (signal) signals.push(signal);
  if (timeoutMs) signals.push(AbortSignal.timeout(timeoutMs));
  const requestSignal = signals.length > 0 ? AbortSignal.any(signals) : undefined;

  const perQuery = await Promise.all(
    HUB_QUERIES.map(async query => {
      const res = await fetch(buildHubUrl(lat, lng, query), {
        headers: { "User-Agent": HUB_USER_AGENT },
        signal: requestSignal
      });

      if (!res.ok) {
        throw new Error(`Transport hub lookup rejected with status ${res.status}`);
      }

      const data = await res.json();
      if (!Array.isArray(data)) {
        throw new Error("Transport hub lookup returned a malformed answer");
      }
      return data;
    })
  );

  return toHubObjects(perQuery.flat());
}

module.exports = { getNearbyTransportHubs, getNearbyTransportHubsStrict };
