/**
 * Shared test support: replaces the three external-call services (OpenStreetMap place search,
 * ORS routing, transport hub lookup) with counting stubs BEFORE the real app is loaded, so the
 * real routes, tools and services run without any network, MongoDB or API key.
 */
import type { Express } from "express";
import { getSharedCaches } from "../src/refine/refineContext";

process.env.REFINE_CALL_TIMEOUT_MS = "500";
process.env.REFINE_TOTAL_BUDGET_MS = "5000";

export interface Point {
  lat: number;
  lng: number;
}

export interface Leg {
  travelTimeMinutes: number;
  distanceKm: number;
  travelCost: number;
}

export interface RawPlace {
  name: string;
  lat: number;
  lng: number;
  fullAddress: string;
  address: string;
  averageTime: number;
  averageSpend: number;
}

export interface RawHub {
  name: string;
  type: string;
  lat: number;
  lng: number;
}

export interface PlaceArgs {
  lat: number;
  lng: number;
  preference: string;
  tag?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface RouteArgs {
  from: Point;
  to: Point;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface HubArgs {
  lat: number;
  lng: number;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface Calls {
  places: number;
  routing: number;
  hubs: number;
}

export interface Behaviour {
  places: (args: PlaceArgs) => Promise<RawPlace[]>;
  route: (args: RouteArgs) => Promise<Leg>;
  hubs: (args: HubArgs) => Promise<RawHub[]>;
}

export const calls: Calls = { places: 0, routing: 0, hubs: 0 };
export const seenPlaceArgs: PlaceArgs[] = [];

export function makePlaces(preference: string, around: Point, count: number): RawPlace[] {
  return Array.from({ length: count }, (_unused, index): RawPlace => {
    const name = `${preference}-${index + 1}`;
    return {
      name,
      lat: around.lat + 0.01 * (index + 1),
      lng: around.lng + 0.01 * (index + 1),
      fullAddress: `${name} street`,
      address: `${name} street`,
      averageTime: 60,
      averageSpend: 100
    };
  });
}

/** Deterministic leg: grows with the coordinate distance, so different legs differ. */
export function distanceLeg(from: Point, to: Point): Leg {
  const spread = Math.abs(to.lat - from.lat) + Math.abs(to.lng - from.lng);
  return { travelTimeMinutes: Math.round(spread * 1000) + 1, distanceKm: spread * 100, travelCost: Math.round(spread * 500) + 1 };
}

const defaultBehaviour: Behaviour = {
  places: (args) => Promise.resolve(makePlaces(args.preference, { lat: args.lat, lng: args.lng }, 4)),
  route: (args) => Promise.resolve(distanceLeg(args.from, args.to)),
  hubs: () => Promise.resolve([])
};

export const behaviour: Behaviour = { ...defaultBehaviour };

interface MapsModule {
  getNearbyPlaces: (args: PlaceArgs) => Promise<RawPlace[]>;
  getNearbyPlacesStrict: (args: PlaceArgs) => Promise<RawPlace[]>;
}
interface RoutingModule {
  getTravelTimeAndDistance: (args: RouteArgs) => Promise<Leg>;
  getTravelTimeAndDistanceStrict: (args: RouteArgs) => Promise<Leg>;
}
interface HubModule {
  getNearbyTransportHubs: (args: HubArgs) => Promise<RawHub[]>;
  getNearbyTransportHubsStrict: (args: HubArgs) => Promise<RawHub[]>;
}

const maps = require("../src/services/mapsService") as MapsModule;
const routing = require("../src/services/routingService") as RoutingModule;
const hubModule = require("../src/services/transportHubService") as HubModule;

const countedPlaces = (args: PlaceArgs): Promise<RawPlace[]> => {
  calls.places += 1;
  seenPlaceArgs.push(args);
  return behaviour.places(args);
};
const countedRoute = (args: RouteArgs): Promise<Leg> => {
  calls.routing += 1;
  return behaviour.route(args);
};
const countedHubs = (args: HubArgs): Promise<RawHub[]> => {
  calls.hubs += 1;
  return behaviour.hubs(args);
};

maps.getNearbyPlaces = countedPlaces;
maps.getNearbyPlacesStrict = countedPlaces;
routing.getTravelTimeAndDistance = countedRoute;
routing.getTravelTimeAndDistanceStrict = countedRoute;
hubModule.getNearbyTransportHubs = countedHubs;
hubModule.getNearbyTransportHubsStrict = countedHubs;

/** The real Express app, loaded after the stubs above are in place. */
export const app = require("../src/app") as Express;

/** Resets counters, behaviours and the process-wide caches between tests. */
export function resetStubs(): void {
  calls.places = 0;
  calls.routing = 0;
  calls.hubs = 0;
  seenPlaceArgs.length = 0;
  behaviour.places = defaultBehaviour.places;
  behaviour.route = defaultBehaviour.route;
  behaviour.hubs = defaultBehaviour.hubs;
  const caches = getSharedCaches();
  caches.places.clear();
  caches.legs.clear();
}

export function externalCalls(): number {
  return calls.places + calls.routing + calls.hubs;
}

export const ORIGIN: Point = { lat: 12.9, lng: 77.6 };

export type JsonObject = Record<string, unknown>;

/** A plan as the generator returns it: three activities, travel legs between, a home return. */
export function samplePlan(): JsonObject {
  const a = { lat: 12.91, lng: 77.61 };
  const b = { lat: 12.93, lng: 77.64 };
  const c = { lat: 12.95, lng: 77.67 };
  return {
    origin: { ...ORIGIN },
    steps: [
      { action: "TRAVEL", description: "Head towards A", location: "A street", time: 10, cost: 20, toPlaceName: "A" },
      { action: "ACTIVITY", description: "SIGHTSEEING: A", location: "A street", time: 90, cost: 0, preference: "sightseeing", placeName: "A", ...a },
      { action: "TRAVEL", description: "Head towards B", location: "B street", time: 10, cost: 20, toPlaceName: "B" },
      { action: "ACTIVITY", description: "EATING: B", location: "B street", time: 45, cost: 300, preference: "eating", placeName: "B", ...b },
      { action: "TRAVEL", description: "Head towards C", location: "C street", time: 10, cost: 20, toPlaceName: "C" },
      { action: "ACTIVITY", description: "PEACE: C", location: "C street", time: 90, cost: 0, preference: "peace", placeName: "C", ...c },
      { action: "RETURN", description: "Complete your journey and return home", location: "Original Starting Point", time: 10, cost: 20 }
    ],
    totalTimeUsed: 355,
    totalCost: 380
  };
}

/** Generate-style body of the existing POST /api/plans/generate route. */
export function generateBody(preferences: string[], extra: JsonObject = {}): JsonObject {
  return {
    lat: ORIGIN.lat,
    lng: ORIGIN.lng,
    totalTime: 480,
    bufferTime: 30,
    budget: { type: "ANY" },
    preferences,
    ...extra
  };
}
