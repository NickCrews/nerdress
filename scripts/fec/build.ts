/**
 * Builds datasets/fec.jsonl from the committee addresses in the FEC's bulk committee master
 * files. See the `fec` section of datasets/README.md for what is kept and why.
 *
 *   node scripts/fec/build.ts --committees <dir of cm.txt files> [--hand scripts/fec/hand.jsonl] \
 *     [--out datasets/fec.jsonl] [--residue data/raw/fec-residue.jsonl]
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { fromParts, type Part } from "../../src/data/datasets.ts";
import { hashUnit } from "../../src/data/lines.ts";
import { formatLabeled, parseLabeled } from "../../src/data/labeled.ts";
import { STATE_CODES } from "../../src/data/refine.ts";
import type { Label } from "../../src/labels.ts";
import { labelAt, spansFromTokens, tokenize } from "../../src/tokens.ts";
import type { Span } from "../../src/types.ts";
import { labelCity, labelZip, toWordParts, words } from "../ak-apoc/rules.ts";
import { labelLine } from "./rules.ts";

const { values } = parseArgs({
  options: {
    committees: { type: "string", default: "data/raw/fec" },
    hand: { type: "string", default: "scripts/fec/hand.jsonl" },
    out: { type: "string", default: "datasets/fec.jsonl" },
    residue: { type: "string", default: "data/raw/fec-residue.jsonl" },
    count: { type: "string", default: "25000" },
  },
});

const clean = (s: string | undefined) =>
  (s ?? "")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;.-]+$/, "")
    .replace(/^[\s,;]+|[\s,;]+$/g, "");

/** House, Senate and President committees: often a candidate's home. */
const CANDIDATE_TYPES = new Set(["H", "S", "P"]);

interface Row {
  name: string;
  lines: string[];
  city: string;
  state: string;
  zip: string;
  candidate: boolean;
}

function readRows(): Row[] {
  const files = readdirSync(values.committees, { recursive: true })
    .map(String)
    .filter((f) => /cm[^/]*\.txt$/.test(f))
    .sort();
  if (!files.length) throw new Error(`no cm*.txt files in ${values.committees}`);
  return files.flatMap((f) =>
    readFileSync(join(values.committees, f), "latin1")
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const c = line.split("|");
        return {
          name: clean(c[1]),
          lines: [clean(c[3]), clean(c[4])].filter(Boolean),
          city: clean(c[5]),
          state: clean(c[6]),
          zip: clean(c[7]),
          candidate: CANDIDATE_TYPES.has(c[9] ?? ""),
        };
      }),
  );
}

/** Lines that differ only in digits or case have their labels at the same offsets. */
const mask = (s: string) => s.toUpperCase().replace(/\d/g, "9");

/**
 * Labels written by hand for what the rules don't cover: a row's street lines joined with ", ", or
 * "CITY " and its city.
 */
const hand = new Map<string, Span[]>();
if (existsSync(values.hand)) {
  for (const ex of parseLabeled(readFileSync(values.hand, "utf8"), "fec", values.hand))
    hand.set(mask(ex.text), ex.spans);
}

function partsOf(text: string, spans: readonly Span[]): Part[] {
  const parts: Part[] = [];
  let at = 0;
  for (const s of spans) {
    if (s.start > at) parts.push(text.slice(at, s.start));
    parts.push([text.slice(s.start, s.end), s.label]);
    at = s.end;
  }
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

/** Lines no rule covers, rural routes, intersections and Puerto Rico. */
const isRare = (street: string, state: string, parts: readonly Part[]) =>
  hand.has(mask(street)) ||
  state === "PR" ||
  parts.some((p) =>
    typeof p === "string" ? /^ (and|&|at) $/i.test(p) : p[1] === "USPSBoxGroupType",
  );

function streetParts(lines: readonly string[]): Part[] | undefined {
  const joined = lines.join(", ");
  const spans = hand.get(mask(joined));
  if (spans) return partsOf(joined, spans);
  const parts: Part[] = [];
  const numbered = joined
    .split(", ")
    .some((s, i) => i > 0 && /^\d+ \p{L}+ (?!floor|fl\b)/iu.test(s));
  for (const [i, line] of lines.entries()) {
    const ws = words(line);
    const labels = labelLine(ws, i, numbered);
    if (!labels) return undefined;
    if (i) parts.push(", ");
    parts.push(...toWordParts(line, ws, labels));
  }
  return parts;
}

const byShape = new Map<string, { text: string; parts: Part[]; rare: boolean }>();
const names = new Map<string, Part[]>();
const residue = new Map<string, { text: string; n: number; context: string }>();
const stats = { rows: 0, skipped: 0, unlabeled: 0, shapes: 0, kept: 0 };
for (const row of readRows()) {
  stats.rows++;
  // "ZZ" is a foreign address. A row can lack any other field, as a form can.
  const state = STATE_CODES.has(row.state.toLowerCase()) ? row.state : "";
  const zip = labelZip(row.zip, state) === "ZipCode" ? row.zip : "";
  if (row.state === "ZZ" || !(row.lines.length || row.city)) {
    stats.skipped++;
    continue;
  }
  // A name typed into an address field, with no address, is NotAddress like the ones in `junk`.
  if (!row.candidate && hashUnit(`name:${row.name}`) < 0.01 && !names.has(row.name)) {
    const ws = words(row.name);
    names.set(
      row.name,
      toWordParts(
        row.name,
        ws,
        ws.map(() => "NotAddress"),
      ),
    );
  }
  const street = row.lines.join(", ");
  const shape = `${street}|${row.city}`.toUpperCase().replace(/\d/g, "9");
  if (byShape.has(shape)) continue;
  const parts = streetParts(row.lines);
  const byHand = hand.get(mask(`CITY ${row.city}`));
  const city = !row.city
    ? []
    : byHand
      ? partsOf(
          row.city,
          byHand.map((s) => ({ ...s, start: s.start - 5, end: s.end - 5 })),
        )
      : labelCity(row.city, row.state);
  if (!parts || !city) {
    stats.unlabeled++;
    const key = parts ? `CITY ${row.city}` : street;
    const seen = residue.get(mask(key));
    if (seen) seen.n++;
    else {
      const context = [row.name, street, `${row.city} ${row.state} ${row.zip}`].join(" | ");
      residue.set(mask(key), { text: key, n: 1, context });
    }
    continue;
  }
  const h = hashUnit(shape);
  // How a form or a mailing label would join the fields.
  const style = row.candidate || row.name.length < 3 ? 0 : Math.floor(h * 4);
  const sep = style === 3 ? "\n" : ", ";
  const all: Part[] = [];
  if (style >= 2) {
    const ws = words(row.name);
    all.push(
      ...toWordParts(
        row.name,
        ws,
        ws.map(() => "Recipient"),
      ),
      sep,
    );
  }
  for (const p of parts) all.push(p === ", " ? sep : p);
  const last: Part[] = state ? [[state, "StateName"]] : [];
  if (zip) last.push(...(state ? [" "] : []), [zip, "ZipCode"]);
  for (const field of [city, last]) {
    if (field.length)
      all.push(
        ...(all.length && all.at(-1) !== sep ? [field === last ? ", " : sep] : []),
        ...field,
      );
  }
  byShape.set(shape, {
    text: fromParts(all).text,
    parts: all,
    rare: isRare(street, row.state, parts),
  });
}
stats.shapes = byShape.size;
const picked = [...byShape.values()]
  .map((e) => ({ ...e, h: hashUnit(`pick:${e.text}`) }))
  // Rare forms all stay; a sample as small as this one would hold a handful of each.
  .sort((a, b) => Number(b.rare) - Number(a.rare) || a.h - b.h || (a.text < b.text ? -1 : 1))
  .slice(0, Number(values.count));
const out: string[] = [];
for (const parts of [...picked.map((p) => p.parts), ...names.values()]) {
  const { text, spans: written } = fromParts(parts);
  // Fields with the same label on consecutive lines are one span to a token parser.
  const tokens = tokenize(text);
  const spans = spansFromTokens(
    tokens,
    tokens.map((t) => labelAt(written, t)),
  );
  out.push(formatLabeled(text, spans));
}
stats.kept = out.length;
writeFileSync(values.out, out.join("\n") + "\n");
writeFileSync(
  values.residue,
  [...residue.values()]
    .sort((a, b) => b.n - a.n)
    .map((r) => JSON.stringify(r))
    .join("\n") + "\n",
);
console.log(stats);
