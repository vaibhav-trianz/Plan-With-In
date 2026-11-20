const axios = require("axios");

const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search";

/**
 * Reduces a free search tag to letters, digits, space and hyphen (max 40 characters).
 * @param {unknown} tag
 * @returns {string|null} sanitized tag, or null when nothing usable is left
 */
function sanitizeSearchTag(tag) {
  if (typeof tag !== "string") return null;
  const cleaned = tag.replace(/[^\p{L}\p{M}\p{N} -]/gu, "").slice(0, 40).trim();
  return cleaned || null;
}

/**
 * Maps frontend user preferences to OpenStreetMap (OSM) search queries
 * @param {string} preference 
 * @param {string} [tag] - optional search tag that overrides the table value
 * @returns {string} OSM keyword
 */
function mapPreferenceToOSM(preference, tag) {
  const sanitizedTag = sanitizeSearchTag(tag);
  if (sanitizedTag) return sanitizedTag;

  const mapping = {
    shopping: "mall",
    eating: "restaurant",
    peace: "park",
    reading: "library",
    games: "cinema",
    sightseeing: "tourism"
  };

  return mapping[preference?.toLowerCase()] || "park";
}

/**
 * Builds the Nominatim request options shared by the lenient and strict search
 */
function buildPlaceSearchOptions(lat, lng, osmTag) {
  return {
    params: {
      q: osmTag,
      format: "json",
      limit: 10, // Fetch top 10 results for better selection variety
      addressdetails: 1,
      // Defines a ~15-20km bounding box around user location
      viewbox: `${lng - 0.15},${lat + 0.15},${lng + 0.15},${lat - 0.15}`,
      bounded: 1
    },
    headers: {
      // Custom User-Agent as required by Nominatim Usage Policy
      "User-Agent": "PlanWithIn/1.0 (academic-project)"
    }
  };
}

/**
 * Standardizes raw Nominatim results for the Plan Generator
 */
function toPlaceObjects(data) {
  return data.map(p => ({
    name: p.display_name.split(",")[0],
    lat: Number(p.lat),
    lng: Number(p.lon),
    fullAddress: p.display_name, 
    address: p.display_name,
    averageTime: 60, // Default duration in minutes
    averageSpend: 200 // Default estimated spend
  }));
}

/**
 * Fetches points of interest (POI) from OpenStreetMap (Nominatim API)
 * @param {Object} coords - lat, lng, preference and optional search tag
 */
async function getNearbyPlaces({ lat, lng, preference, tag }) {
  if (!lat || !lng) {
    throw new Error("Geographic coordinates are required for place discovery");
  }

  try {
    const osmTag = mapPreferenceToOSM(preference, tag);

    const response = await axios.get(
      NOMINATIM_SEARCH_URL,
      buildPlaceSearchOptions(lat, lng, osmTag)
    );

    // Standardize result objects for the Plan Generator
    return toPlaceObjects(response.data);
  } catch (error) {
    console.error("OSM API Discovery Failure:", error.message);
    return []; // Return empty array to prevent generator crashes
  }
}

/**
 * Strict variant of getNearbyPlaces: throws on network error, timeout, non-2xx
 * status or malformed answer, so an empty list always means "nothing found".
 * @param {Object} params - lat, lng, preference, tag, timeoutMs, signal
 */
async function getNearbyPlacesStrict({ lat, lng, preference, tag, timeoutMs, signal }) {
  if (!lat || !lng) {
    throw new Error("Geographic coordinates are required for place discovery");
  }

  const osmTag = mapPreferenceToOSM(preference, tag);
  const options = buildPlaceSearchOptions(lat, lng, osmTag);
  if (timeoutMs) options.timeout = timeoutMs;
  if (signal) options.signal = signal;

  const response = await axios.get(NOMINATIM_SEARCH_URL, options);

  if (typeof response.status === "number" && (response.status < 200 || response.status >= 300)) {
    throw new Error(`OSM place search rejected with status ${response.status}`);
  }
  if (!Array.isArray(response.data)) {
    throw new Error("OSM place search returned a malformed answer");
  }

  return toPlaceObjects(response.data);
}

module.exports = { getNearbyPlaces, getNearbyPlacesStrict, mapPreferenceToOSM };
