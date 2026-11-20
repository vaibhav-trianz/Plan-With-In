/** Removes personal data (emails, phone numbers, exact addresses, names, login names) from free text. */

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE = /(?<![\w.])\+?\d[\d\s().-]{7,}\d(?![\w])/g;
const STREET_SUFFIXES = ["street", "st", "road", "rd", "avenue", "ave", "lane", "ln", "drive", "dr", "boulevard", "blvd"];
const suffixPattern = STREET_SUFFIXES.flatMap((w) => [w, w[0].toUpperCase() + w.slice(1)]).join("|");
const STREET_ADDRESS = new RegExp(
  `\\b\\d{1,5}[A-Za-z]?\\s+(?:[A-Z][A-Za-z0-9.'-]*\\s+){1,3}(?:${suffixPattern})\\b\\.?`,
  "g",
);
const LOGIN_NAME = /\b(?:user\s*name|username|login(?:\s*name)?|user\s*id)\s*[:=]?\s*[^\s,;]+/gi;
const SELF_NAME = /\b(?:[Mm]y\s+name\s+is|[Ii]\s+am\s+called|[Cc]all\s+me)\s+[A-Z][\p{L}'-]*(?:\s+[A-Z][\p{L}'-]*){0,2}/gu;
const COORDINATE = /-?\d{1,3}\.\d{4,}/g;

/** Returns the text with personal data replaced by neutral placeholders. */
export function redactText(input: string): string {
  return input
    .replace(EMAIL, "[email]")
    .replace(LOGIN_NAME, "[login]")
    .replace(SELF_NAME, "[name]")
    .replace(STREET_ADDRESS, "[address]")
    .replace(COORDINATE, "[coordinate]")
    .replace(PHONE, "[phone]");
}
