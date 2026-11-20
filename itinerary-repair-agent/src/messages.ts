import { ContractShapeError, DeadlineExceededError, ProviderRejectedError, ProviderUnavailableError } from "./errors";

/** Plain-language reason a provider call failed, safe to show the traveller. */
export function describeFailure(err: unknown): string {
  if (err instanceof DeadlineExceededError) return "the refinement ran out of time";
  if (err instanceof ProviderRejectedError) {
    return err.status === 422 ? "no feasible plan fits the new request" : "a planning service rejected the request";
  }
  if (err instanceof ProviderUnavailableError) return "a planning service did not answer in time";
  if (err instanceof ContractShapeError) return "a planning service sent an unreadable answer";
  return "an unexpected problem occurred";
}

export function noPlacesMessage(interests: string[]): string | undefined {
  const unique = [...new Set(interests.map((i) => i.trim()).filter((i) => i !== ""))];
  return unique.length === 0 ? undefined : `No places were found for: ${unique.join(", ")}.`;
}

export function joinMessages(...parts: Array<string | undefined>): string | undefined {
  const text = parts.filter((p): p is string => p !== undefined && p !== "").join(" ");
  return text === "" ? undefined : text;
}
