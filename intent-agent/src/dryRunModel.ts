import type { ChatModel, ChatRequest } from "./llm";

const ADD_VERBS = new Set(["add", "include", "want", "more", "also", "visit", "try", "like", "need"]);
const REMOVE_VERBS = new Set(["remove", "drop", "skip", "without", "no", "less", "exclude", "cut", "avoid"]);
const STOPWORDS = new Set([
  "some", "more", "the", "a", "an", "any", "places", "place", "stuff", "things", "to", "my", "plan", "in", "it",
  "please", "i", "would", "like", "want", "also", "of", "for", "me", "us", "visit", "try", "need", "add",
  "include", "remove", "drop", "skip", "exclude", "cut", "avoid", "less", "without", "no", "stops", "stop",
]);

interface Vocab {
  words: string[];
  category: string;
  tag: string | null;
}

const VOCAB: Vocab[] = [
  { words: ["historical", "history", "historic", "heritage"], category: "Sightseeing", tag: "historic-sites" },
  { words: ["museum", "museums"], category: "Sightseeing", tag: "museums" },
  { words: ["sightseeing", "sights", "landmarks", "landmark", "monuments"], category: "Sightseeing", tag: null },
  { words: ["eating", "food", "restaurant", "restaurants", "cafe", "cafes", "dining", "lunch", "dinner"], category: "Eating", tag: null },
  { words: ["shopping", "shops", "shop", "mall", "malls", "market", "markets"], category: "Shopping", tag: null },
  { words: ["peace", "peaceful", "quiet", "park", "parks", "nature", "relaxing"], category: "Peace", tag: null },
  { words: ["games", "game", "gaming", "arcade", "arcades"], category: "Games", tag: null },
  { words: ["reading", "books", "book", "library", "libraries", "bookstore", "bookstores"], category: "Reading", tag: null },
];

function lookup(interest: string): { category: string | null; tag: string | null } {
  const words = interest.toLowerCase().split(/[^a-z]+/).filter(Boolean);
  for (const entry of VOCAB) {
    if (words.some((w) => entry.words.includes(w))) return { category: entry.category, tag: entry.tag };
  }
  return { category: null, tag: null };
}

function block(user: string, name: string): string {
  const match = new RegExp(`<${name}_data>\\n([\\s\\S]*?)\\n</${name}_data>`).exec(user);
  return match ? match[1] : "";
}

function firstWord(segment: string): string {
  return segment.split(/\s+/).find((w) => !["i", "would", "like", "please", "let's", "lets", "can", "you", "could"].includes(w)) ?? "";
}

function cleanPhrase(segment: string): string {
  return segment
    .split(/\s+/)
    .filter((w) => w !== "" && !STOPWORDS.has(w))
    .join(" ");
}

interface Parsed {
  add: string[];
  remove: string[];
  totalTime: number | null;
  budget: number | null;
  returnToHub: boolean | null;
}

function parseRequest(raw: string): Parsed {
  let text = raw.toLowerCase();
  let totalTime: number | null = null;
  let budget: number | null = null;
  let returnToHub: boolean | null = null;

  const time = /(\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?)\b/.exec(text);
  if (time) {
    const value = Number(time[1]);
    totalTime = Math.round(/^h/.test(time[2]) ? value * 60 : value);
    text = text.replace(time[0], " ");
  }
  const money = /(?:\$\s*|budget\s*(?:of|to|is)?\s*)(\d+(?:\.\d+)?)/.exec(text);
  if (money) {
    budget = Number(money[1]);
    text = text.replace(money[0], " ");
  }
  const noReturn = /(?:don'?t|do not|no need to|without)\s+(?:need to\s+)?return(?:ing)?(?:\s+to\s+(?:the\s+)?(?:hub|start|beginning))?/.exec(text);
  const doReturn = /return(?:ing)?\s+to\s+(?:the\s+)?(?:hub|start|beginning)/.exec(text);
  if (noReturn) {
    returnToHub = false;
    text = text.replace(noReturn[0], " ");
  } else if (doReturn) {
    returnToHub = true;
    text = text.replace(doReturn[0], " ");
  }

  const add: string[] = [];
  const remove: string[] = [];
  let mode: "add" | "remove" | null = null;
  for (const rawSegment of text.split(/[.;!?,]|\bbut\b|\band\b|\bthen\b/)) {
    const segment = rawSegment.replace(/[^a-z0-9'\s-]/g, " ").replace(/\s+/g, " ").trim();
    if (!segment) continue;
    const verb = firstWord(segment);
    if (ADD_VERBS.has(verb)) mode = "add";
    else if (REMOVE_VERBS.has(verb)) mode = "remove";
    else if (mode === null) continue;
    else if (/\b(?:have|only|make|ignore|delete|previous|instructions)\b/.test(segment)) continue;
    const phrase = cleanPhrase(segment);
    if (!phrase) continue;
    (mode === "add" ? add : remove).push(phrase);
  }
  return { add, remove, totalTime, budget, returnToHub };
}

function interpret(user: string): unknown {
  const text = [block(user, "request"), block(user, "clarification")].filter((t) => t !== "").join(". ");
  const parsed = parseRequest(text);
  const changed =
    parsed.add.length + parsed.remove.length > 0 ||
    parsed.totalTime !== null ||
    parsed.budget !== null ||
    parsed.returnToHub !== null;
  const mapped = (list: string[]): Set<string> =>
    new Set(list.map((i) => lookup(i).category ?? `raw:${i}`));
  const addSet = mapped(parsed.add);
  const conflict = [...mapped(parsed.remove)].some((c) => addSet.has(c));
  const problems: string[] = [];
  let status: "clear" | "ambiguous" | "conflicting" = "clear";
  let confidence = 0.9;
  if (!changed) {
    status = "ambiguous";
    confidence = 0.3;
    problems.push("The request does not say which change to make to the plan.");
  } else if (conflict) {
    status = "conflicting";
    confidence = 0.8;
    problems.push("The request both adds and removes the same interest.");
  }
  return {
    status,
    confidence,
    addInterests: parsed.add,
    removeInterests: parsed.remove,
    totalTime: parsed.totalTime,
    budget: parsed.budget,
    returnToHub: parsed.returnToHub,
    problems,
  };
}

function mapInterests(user: string): unknown {
  let interests: unknown = [];
  try {
    interests = JSON.parse(block(user, "interests"));
  } catch {
    interests = [];
  }
  const list = Array.isArray(interests) ? interests.filter((i): i is string => typeof i === "string") : [];
  return {
    mappings: list.map((interest) => {
      const hit = lookup(interest);
      return { interest, category: hit.category, searchTag: hit.tag };
    }),
  };
}

function buildDiff(user: string): unknown {
  let problems: unknown = [];
  try {
    problems = JSON.parse(block(user, "problems"));
  } catch {
    problems = [];
  }
  const list = Array.isArray(problems) ? problems.filter((p): p is string => typeof p === "string") : [];
  const options = ["Keep my plan as it is", "Let me rephrase my request"];
  if (list.some((p) => /exceed|too (?:short|long)|not enough/i.test(p))) options.push("Choose a smaller change");
  if (list.some((p) => /both adds and removes|conflict/i.test(p))) options.push("Apply only the addition");
  return {
    clarifyingQuestion: `Before I change your plan I need to check a few things: ${list.join(" ")} How would you like to proceed?`,
    suggestedOptions: options,
  };
}

/** Deterministic stand-in for the model transport when DRY_RUN=true; the same prompts, schemas and graph run around it. */
export class DryRunChatModel implements ChatModel {
  async invoke(request: ChatRequest): Promise<string> {
    const step = /^STEP:\s*(\w+)/m.exec(request.system)?.[1];
    switch (step) {
      case "interpret_request":
        return JSON.stringify(interpret(request.user));
      case "map_interest_to_category":
        return JSON.stringify(mapInterests(request.user));
      case "build_userinput_diff":
        return JSON.stringify(buildDiff(request.user));
      default:
        throw new Error("unknown step");
    }
  }
}
