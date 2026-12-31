/**
 * Builds datasets/usaddress.jsonl from the hand-labeled training data in usaddress's source
 * package. See the `usaddress` section of datasets/README.md for what is changed and why.
 *
 *   node scripts/usaddress/build.ts --training <usaddress-0.5.16/training> \
 *     [--hand scripts/usaddress/hand.jsonl] [--out datasets/usaddress.jsonl]
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { mapLabel } from "../../impls/usaddress/index.ts";
import { formatLabeled } from "../../src/data/labeled.ts";
import { refineRoad } from "../../src/data/refine.ts";
import type { Label } from "../../src/labels.ts";
import { spansFromTokens, tokenize } from "../../src/tokens.ts";
import type { Span } from "../../src/types.ts";

const { values } = parseArgs({
  options: {
    training: { type: "string" },
    hand: { type: "string", default: "scripts/usaddress/hand.jsonl" },
    out: { type: "string", default: "datasets/usaddress.jsonl" },
  },
});
if (!values.training)
  throw new Error("--training <usaddress source package's training/> is required");

// The other files there are synthetic, or OpenAddresses points that libpostal's data already has.
const FILES = ["labeled.xml", "us50_messiest_manual_label.xml", "multi_word_state_addresses.xml"];

const decode = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, "&");

interface Piece {
  start: number;
  end: number;
  native: string;
}

function readAddress(xml: string): { text: string; pieces: Piece[] } {
  let text = "";
  const pieces: Piece[] = [];
  for (const m of xml.trim().matchAll(/<(\w+)>([^<]*)<\/\1>([^<]*)/g)) {
    const start = text.length;
    text += decode(m[2]!);
    pieces.push({ start, end: text.length, native: m[1]! });
    text += decode(m[3]!);
  }
  return { text: text.trimEnd(), pieces };
}

const STREET: ReadonlySet<Label | undefined> = new Set<Label>([
  "StreetNamePreModifier",
  "StreetNamePreDirectional",
  "StreetNamePreType",
  "StreetName",
  "StreetNamePostType",
  "StreetNamePostDirectional",
]);
const LEVEL = /^(rear|lobby|front|frnt|lower|upper|level|lvl|mezzanine|basement|bsmt)$/;
const ROUTE = /^(rr|rt|hc|rural|route|cmr|psc)$/;
const BOX = /^(lock|lockbox|lbx|drawer|box|pob|p\.?|o\.?|po|p\.o\.?)$/;
const MISSPELLED_TYPE = /^(hg?wy|hgwy|pakway|py|bvd\.?|bkvd|steet|stree|strt|expwy)$/;
const NUMBER_SIGN = /^(#|no\.?|num\.?|number)$/;

/** Moves labels usaddress applies differently, or inconsistently, to this repo's conventions. */
function normalize(text: string, labels: (Label | undefined)[]): void {
  const tokens = tokenize(text);
  const word = tokens.map((t) => text.slice(t.coreStart, t.coreEnd));
  const n = word.map((w) => w.toLowerCase());
  for (let k = 0; k < tokens.length; k++) {
    const prev = labels[k - 1];
    const next = labels[k + 1];
    const glued = tokens[k]!.end === tokens[k + 1]?.start;
    if (labels[k] === "OccupancyIdentifier") {
      if (LEVEL.test(n[k]!)) labels[k] = "OccupancyType";
      else if (NUMBER_SIGN.test(n[k]!) && next === "OccupancyIdentifier")
        labels[k] = "OccupancyType";
      else if (glued && /^[a-z]{2,}\.?$/.test(n[k]!)) labels[k] = "OccupancyType";
      else if (prev === "USPSBoxType") labels[k] = "USPSBoxID";
    } else if (labels[k] === "OccupancyType" && NUMBER_SIGN.test(n[k]!) && prev === "USPSBoxType") {
      labels[k] = "USPSBoxType";
    } else if (labels[k] === "USPSBoxID" && prev === "USPSBoxGroupType") {
      labels[k] = "USPSBoxGroupID";
    } else if (labels[k] === "OccupancyType" && BOX.test(n[k]!)) {
      labels[k] = "USPSBoxType";
    } else if (labels[k] === "USPSBoxGroupID") {
      if (ROUTE.test(n[k]!) || NUMBER_SIGN.test(n[k]!)) labels[k] = "USPSBoxGroupType";
    } else if (labels[k] === "USPSBoxType" && ROUTE.test(n[k]!)) {
      labels[k] = "USPSBoxGroupType";
    }
    // usaddress has "7th/StreetName Street/PostType Southeast/PreDirectional".
    if (
      labels[k] === "StreetNamePreDirectional" &&
      (prev === "StreetNamePostType" || prev === "StreetName") &&
      !STREET.has(next)
    ) {
      labels[k] = "StreetNamePostDirectional";
    }
  }
  // A person decided which words are the street; refineRoad splits them as it does libpostal's,
  // so the same street isn't labeled two ways in two datasets.
  for (let k = 0; k < tokens.length; k++) {
    if (!STREET.has(labels[k])) continue;
    let end = k + 1;
    while (
      end < tokens.length &&
      STREET.has(labels[end]) &&
      tokens[end - 1]!.end === tokens[end - 1]!.coreEnd
    )
      end++;
    if (labels.slice(k, end).includes("StreetName")) {
      const refined = refineRoad(word.slice(k, end), []);
      const last = refined.findLastIndex((l) => l !== "StreetNamePostDirectional");
      if (labels[k + last] === "StreetNamePostType" && MISSPELLED_TYPE.test(n[k + last]!)) {
        refined[last] = "StreetNamePostType";
      }
      labels.splice(k, end - k, ...refined);
    }
    k = end - 1;
  }
}

function convert(text: string, pieces: readonly Piece[]): Span[] {
  const at = (offset: number) => pieces.find((p) => p.start <= offset && offset < p.end);
  const tokens = tokenize(text);
  const labels = tokens.map((t): Label | undefined => {
    const p = at(t.coreStart);
    if (p?.native === "ZipPlus4") return "ZipCode";
    return p && mapLabel(p.native, text.slice(t.coreStart, t.coreEnd));
  });
  normalize(text, labels);
  // A name with no address is NotAddress in this repo's other data; "C/O Jane Doe" isn't.
  const nameOnly =
    labels.every((l) => l === "Recipient") && !/^(c\W?o\b|attn|attention)/i.test(text);
  return spansFromTokens(tokens, nameOnly ? labels.map((): Label => "NotAddress") : labels);
}

const hand = new Map<string, [string, Label][] | null>();
if (existsSync(values.hand)) {
  for (const line of readFileSync(values.hand, "utf8").split("\n").filter(Boolean)) {
    const o = JSON.parse(line) as { text: string; spans: [string, Label][] | null };
    hand.set(o.text, o.spans);
  }
}

const mask = (s: string) => s.toLowerCase().replace(/\s+/g, " ").replace(/\d/g, "9");

const seen = new Set<string>();
const used = new Set<string>();
const out: string[] = [];
const stats = { read: 0, duplicate: 0, relabeled: 0, dropped: 0, kept: 0 };
for (const file of FILES) {
  const xml = readFileSync(join(values.training, file), "utf8");
  for (const m of xml.matchAll(/<AddressString>([\s\S]*?)<\/AddressString>/g)) {
    stats.read++;
    const { text, pieces } = readAddress(m[1]!);
    const shape = mask(text);
    if (seen.has(shape)) {
      stats.duplicate++;
      continue;
    }
    seen.add(shape);
    if (hand.has(text)) {
      used.add(text);
      const spans = hand.get(text);
      if (!spans) {
        stats.dropped++;
        continue;
      }
      stats.relabeled++;
      out.push(JSON.stringify({ text, spans }));
      continue;
    }
    const spans = convert(text, pieces);
    out.push(formatLabeled(text, spans));
  }
}
const stale = [...hand.keys()].filter((t) => !used.has(t));
if (stale.length) throw new Error(`hand labels for texts not in the data: ${stale.join(" | ")}`);
stats.kept = out.length;
writeFileSync(values.out, out.join("\n") + "\n");
console.log(stats);
