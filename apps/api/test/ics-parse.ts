// A strict reader for the calendar files the API sends. It throws on anything RFC 5545 forbids that a calendar app
// might tolerate, so a malformed file fails a test and not a guest's calendar.

export interface IcsProp {
  name: string;
  params: string;
  /** The value as written, still escaped. */
  raw: string;
  /** The value with TEXT escapes undone. */
  value: string;
}

export interface ParsedIcs {
  calendar: IcsProp[];
  event: IcsProp[];
  alarm: IcsProp[];
  get(name: string): string | undefined;
}

const TEXT_PROPS = new Set(["SUMMARY", "DESCRIPTION", "LOCATION"]);

function unescapeText(raw: string): string {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw.charAt(i);
    if (ch !== "\\") {
      if (ch === "," || ch === ";") throw new Error(`unescaped ${ch} in TEXT: ${raw}`);
      out += ch;
      continue;
    }
    const next = raw[i + 1];
    if (next === "n" || next === "N") out += "\n";
    else if (next === "\\" || next === ";" || next === ",") out += next;
    else throw new Error(`bad escape \\${next} in TEXT: ${raw}`);
    i += 1;
  }
  return out;
}

/** The logical lines of a file: each physical line that starts with a space or tab continues the one before. */
function unfold(source: string): string[] {
  if (!source.endsWith("\r\n")) throw new Error("must end with CRLF");
  if (/(^|[^\r])\n/.test(source)) throw new Error("bare LF");
  const logical: string[] = [];
  for (const line of source.slice(0, -2).split("\r\n")) {
    if (Buffer.byteLength(line) > 75) throw new Error(`line over 75 octets: ${line}`);
    if (!line.startsWith(" ") && !line.startsWith("\t")) {
      logical.push(line);
      continue;
    }
    if (logical.length === 0) throw new Error("continuation with nothing to continue");
    logical[logical.length - 1] += line.slice(1);
  }
  return logical;
}

/** Whether the line has a control character other than the tab. */
function hasControlCharacter(line: string): boolean {
  return [...line].some((ch) => {
    const code = ch.charCodeAt(0);
    return code <= 0x08 || (code >= 0x0a && code <= 0x1f) || code === 0x7f;
  });
}

function parseContentLine(line: string): { name: string; params: string; raw: string } {
  if (hasControlCharacter(line)) throw new Error(`control character in: ${line}`);
  const m = /^([A-Z][A-Z0-9-]*)((?:;[^:]*)?):(.*)$/.exec(line);
  if (!m) throw new Error(`not a content line: ${line}`);
  const [, name, params, raw] = m as unknown as [string, string, string, string];
  return { name, params, raw };
}

function endComponent(stack: string[], name: string) {
  if (stack.pop() !== name) throw new Error(`END:${name} does not match BEGIN`);
}

function addProperty(places: Record<string, IcsProp[]>, where: string, prop: IcsProp) {
  const place = places[where];
  if (!place) throw new Error(`property ${prop.name} outside VCALENDAR/VEVENT: ${where}`);
  place.push(prop);
}

/** The properties of the calendar, its event and the event's alarm, each line checked against the component it is in. */
function readComponents(logical: string[]): Pick<ParsedIcs, "calendar" | "event" | "alarm"> {
  const calendar: IcsProp[] = [];
  const event: IcsProp[] = [];
  const alarm: IcsProp[] = [];
  const places: Record<string, IcsProp[]> = { VCALENDAR: calendar, "VCALENDAR/VEVENT": event, "VCALENDAR/VEVENT/VALARM": alarm };
  const stack: string[] = [];
  for (const line of logical) {
    const { name, params, raw } = parseContentLine(line);
    if (name === "BEGIN") stack.push(raw);
    else if (name === "END") endComponent(stack, raw);
    else addProperty(places, stack.join("/"), { name, params, raw, value: TEXT_PROPS.has(name) ? unescapeText(raw) : raw });
  }
  if (stack.length !== 0) throw new Error("unclosed component");
  return { calendar, event, alarm };
}

/** The properties RFC 5545 and the calendar apps need in the event, in the shape they need them. */
function checkEvent({ calendar, event }: Pick<ParsedIcs, "calendar" | "event">, get: (name: string) => string | undefined) {
  const calGet = (n: string) => calendar.find((p) => p.name === n)?.value;
  if (calGet("VERSION") !== "2.0") throw new Error("VERSION must be 2.0");
  if (!calGet("PRODID")) throw new Error("PRODID missing");
  for (const required of ["UID", "DTSTAMP", "DTSTART", "DTEND", "SUMMARY", "SEQUENCE", "STATUS"]) {
    if (get(required) === undefined) throw new Error(`${required} missing`);
  }
  for (const stamp of ["DTSTAMP", "DTSTART", "DTEND"]) {
    if (!/^\d{8}T\d{6}Z$/.test(get(stamp) ?? "")) throw new Error(`${stamp} must be UTC: ${get(stamp)}`);
  }
  if ((get("DTEND") ?? "") <= (get("DTSTART") ?? "")) throw new Error("DTEND must be after DTSTART");
  if (!/^\d+$/.test(get("SEQUENCE") ?? "")) throw new Error("SEQUENCE must be a non-negative integer");
  if (event.filter((p) => p.name === "UID").length !== 1) throw new Error("exactly one UID");
}

export function parseIcs(source: string): ParsedIcs {
  const parsed = readComponents(unfold(source));
  const get = (name: string) => parsed.event.find((p) => p.name === name)?.value;
  checkEvent(parsed, get);
  return { ...parsed, get };
}
