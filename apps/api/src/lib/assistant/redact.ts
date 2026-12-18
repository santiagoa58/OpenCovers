/**
 * What the general tools (`readApp`, `changeApp`) never pass to the model, by field name, wherever the field is in
 * an answer (ADR-0027, amendment of 2026-12-17). Names are compared without regard to case.
 */
const CONTACT = ["email", "phone", "contact", "noticeAddress"];
const CONSENT = ["consent", "consentRecordedAt", "emailConsent"];
// Who a guest is beyond a name, and who booked: an id ties every visit of one guest together.
const IDENTITY = ["guestId", "intoGuestId", "principal", "principalReference", "ownerPrincipal", "tombstoneHash"];
const SECRETS = [
  "bookingKey",
  "secret",
  "token",
  "selfServiceToken",
  "waitlistToken",
  "captchaToken",
  "signature",
  "nonce",
  "password",
  "apiKey",
  "key",
  "idempotencyKey",
];

const lower = (names: string[]) => new Set(names.map((name) => name.toLowerCase()));
const PRIVATE = lower([...CONTACT, ...CONSENT, ...IDENTITY, ...SECRETS]);
const CONTACT_FIELDS = lower(CONTACT);
// A consent is one of a few words ("granted") or a date, not something that names anyone elsewhere in the answer.
const NAMING = lower([...CONTACT, ...IDENTITY, ...SECRETS]);

const MIN_NAMING = 4;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);

/** A record that holds a contact is a person's, so its own `id` is that person's id (a guest record's is its guest id). */
const privateHere = (object: Json, name: string): boolean =>
  PRIVATE.has(name.toLowerCase()) || (name === "id" && Object.keys(object).some((key) => CONTACT_FIELDS.has(key.toLowerCase())));

/** Every value the answer must not show, so that a value holding one of them (a page cursor, say) goes too. */
function privateValues(value: unknown, found: Set<string>): Set<string> {
  if (Array.isArray(value)) for (const item of value) privateValues(item, found);
  if (!isObject(value)) return found;
  for (const [name, item] of Object.entries(value)) {
    const naming = NAMING.has(name.toLowerCase()) || (name === "id" && privateHere(value, name));
    // A value of a few characters would match unrelated text, and says too little to name anyone.
    if (naming && (typeof item === "string" || typeof item === "number") && String(item).length >= MIN_NAMING) found.add(String(item));
    else privateValues(item, found);
  }
  return found;
}

// TODO(assistant): any string that contains a short private value is dropped, so a principal such as "widget" removes every
// `bookedVia: "widget"` and similar text and the answer reports it as private. Match whole values, not substrings.
function strip(value: unknown, hidden: Set<string>, removed: Set<string>): unknown {
  if (Array.isArray(value)) return value.map((item) => strip(item, hidden, removed));
  if (typeof value === "string") return [...hidden].some((secret) => value.includes(secret)) ? undefined : value;
  if (!isObject(value)) return value;
  const kept: Json = {};
  for (const [name, item] of Object.entries(value)) {
    const clean = privateHere(value, name) ? undefined : strip(item, hidden, removed);
    if (clean === undefined && item !== undefined) removed.add(name);
    else kept[name] = clean;
  }
  return kept;
}

/**
 * The answer without contacts, consent, guest ids, attribution and secrets, and the names of the fields that were
 * taken out, so the model can say that something is private instead of that it is missing.
 */
export function redact(value: unknown): { value: unknown; removed: string[] } {
  const removed = new Set<string>();
  const clean = strip(value, privateValues(value, new Set()), removed);
  return { value: clean, removed: [...removed].sort() };
}
