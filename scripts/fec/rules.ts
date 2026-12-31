/** Rules for the FEC's street lines, on top of the ones APOC's needed. */
import type { Label } from "../../src/labels.ts";
import { DIRECTIONALS, OCCUPANCY_TYPES, refineRoad } from "../../src/data/refine.ts";
import { STREET_SUFFIXES } from "../../src/data/street-suffixes.ts";
import { labelAddress, type Word } from "../ak-apoc/rules.ts";

type Labels = (Label | undefined)[];

const NUMBER_WORDS = /^(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)$/;
const ORDINALS =
  /^(\d+(st|nd|rd|th)?|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|ground|top|main)$/;
const FLOOR = /^(fl|floor|flr)$/;
const DESIGNATOR =
  /^(#|ste|suite|su|unit|apt|apartment|room|rm|bldg|building|pmb|no|num|number|mailbox|mc|ms|msc|md|mac|mail|code|stop|drop|dept)$/;
const UNIT_ID =
  /^#?-?[a-z]{0,3}-?\d+[a-z]{0,2}([-/][a-z0-9]+)*$|^[a-z]$|^[a-z]{1,3}\d*(-[a-z0-9]*\d[a-z0-9]*)+$/;
const BUILDING =
  /^(tower|towers|building|bldg|center|centre|plaza|airport|station|mall|complex|headquarters|pavilion|campus|house|park)$/;
/** Names of streets that lead with their type; every word is StreetName. */
const LEADING_TYPE_NAMES =
  /^(avenue|ave) (of the (americas|stars|arts|states)|de lafayette)$|^el camino real$|^the (green|alameda|embarcadero)$|^(calle|camino|paseo|via|avenida) [a-z]+( [a-z]+)?$/;
const NOT_IN_ROAD =
  /^(and|&|c\/o|co|attn|of|at|off|the|inc|llc|llp|corp|box|po|p\.?o|pob|pmb|lockbox|none|n\/a|general|delivery|campaign|committee|pac|mile|building|tower|center|centre|plaza|office|dept)$/;

/** Number of words in the "C/O" or "Attn:" that starts `ws`, or 0; the tokenizer splits "C/O". */
function careOf(ws: readonly Word[]): number {
  if (/^(attn|attention|att):?$/.test(ws[0]?.n ?? "") || /^%(?!\d)/.test(ws[0]?.text ?? ""))
    return 1;
  for (const len of [1, 2, 3]) {
    if (
      /^c\/o:?$/i.test(
        ws
          .slice(0, len)
          .map((w) => w.text)
          .join(""),
      )
    )
      return len;
  }
  return 0;
}

/** A firm or a department on a line of its own. */
const ORGANIZATION =
  /^(inc|llc|llp|lllp|pllc|pc|p\.c|pa|p\.a|ltd|corp|corporation|company|associates|assoc|cpas?|bank|committee|department|dept|division)$/;
const ROUTE =
  /^(?:r\.?r|r r|rt|rte|route|rural route|rfd|r f d|r\.f\.d|star route|star rte|star rt|hc|hcr|hc route)$/;

const bare = (w: Word) => w.n.replace(/\./g, "");
const isDirectional = (w: Word | undefined) => w !== undefined && DIRECTIONALS.has(bare(w));

/** Whole-word directionals ("NW", "N W") covering all of `ws`. */
const directionals = (ws: readonly Word[]) =>
  (ws.length === 1 && isDirectional(ws[0])) ||
  (ws.length === 2 && /^[ns]$/.test(bare(ws[0]!)) && /^[ew]$/.test(bare(ws[1]!)));

/** "Suite 600", "Ste 100 PMB 12", "11th Floor North", "Fl 7", "MC 2250", or undefined. */
function units(ws: readonly Word[]): Label[] | undefined {
  const out: Label[] = [];
  let k = 0;
  while (k < ws.length) {
    const n = ws[k]!.n;
    if (k > 0 && k === ws.length - 1 && /^(north|south|east|west)$/.test(n)) {
      out.push("OccupancyIdentifier");
      break;
    }
    if (ORDINALS.test(n) && FLOOR.test(ws[k + 1]?.n ?? "")) {
      out.push("OccupancyIdentifier", "OccupancyType");
      k += 2;
      continue;
    }
    const start = k;
    while (k < ws.length && (DESIGNATOR.test(ws[k]!.n) || FLOOR.test(ws[k]!.n))) {
      out.push("OccupancyType");
      k++;
    }
    const id = ws[k]?.n;
    // "N Bldg Ste 300": N belongs to the building.
    if (/^(bldg|building)$/.test(ws[k - 1]?.n ?? "") && DESIGNATOR.test(ws[k]?.n ?? ""))
      return undefined;
    if (id === undefined || !UNIT_ID.test(id)) return undefined;
    // "Vero Beach FL 32962"
    if (/^fl$/.test(ws[k - 1]?.n ?? "") && /^\d{5}$/.test(id)) return undefined;
    if (k === start && !id.startsWith("#")) return undefined;
    if (k === start && start > 0 && out.at(-1) === "OccupancyType") return undefined;
    out.push("OccupancyIdentifier");
    k++;
  }
  return out.length ? out : undefined;
}

/** A house number and a road that `ak-apoc`'s rules send to a person but refineRoad can split. */
function street(ws: readonly Word[]): Label[] | undefined {
  if (ws.length < 2 || ws.length > 7 || !/^\d+(-?[a-z])?$/.test(ws[0]!.n)) return undefined;
  const road = ws.slice(1);
  const name = road.map((w) => w.n).join(" ");
  if (LEADING_TYPE_NAMES.test(name)) {
    return ["AddressNumber", ...road.map((): Label => "StreetName")];
  }
  const plain = road.every(
    (w) =>
      !NOT_IN_ROAD.test(w.n) &&
      (!OCCUPANCY_TYPES.has(w.n) || isDirectional(w)) &&
      (/^\p{L}[\p{L}'’.-]*$/u.test(w.text) || /^\d+(st|nd|rd|th)?$/.test(w.n)),
  );
  if (!plain) return undefined;
  const notes: string[] = [];
  const labels = refineRoad(
    road.map((w) => w.text),
    notes,
  );
  if (notes.includes("road:stacked-type") || notes.includes("road:lone-type-or-directional")) {
    return undefined;
  }
  // A number that isn't the whole name is a unit or a second address.
  const twoRoads = road.some(
    (w, j) =>
      j > 0 &&
      j < road.length - 1 &&
      labels[j] === "StreetName" &&
      /^(st|street|rd|road|ave|avenue|dr|drive|ln|lane|blvd|ct|hwy|highway|cir|circle)$/.test(w.n),
  );
  if (twoRoads) return undefined;
  const digits = road.filter((w) => /^\d+$/.test(w.n)).length;
  const names = labels.filter((l) => l === "StreetName").length;
  if (digits && names !== 1) return undefined;
  const typed = labels.includes("StreetNamePostType");
  if (!typed && !digits) return undefined;
  const type = road[labels.indexOf("StreetNamePostType")];
  if (type && !STREET_SUFFIXES.has(type.n)) return undefined;
  return ["AddressNumber", ...labels];
}

/** "Lilly Corporate Center", "East Tower", or undefined. */
function building(ws: readonly Word[], only: boolean): Label[] | undefined {
  const last = ws.at(-1)!.n;
  const numbered = NUMBER_WORDS.test(ws[0]!.n) || /\d/.test(ws[0]!.text);
  if (ws.length < 2 || ws.length > 5 || !BUILDING.test(last)) return undefined;
  if (numbered && (only || /\d/.test(ws[0]!.text))) return undefined;
  if (ws.slice(1).some((w) => /\d/.test(w.text) || (NOT_IN_ROAD.test(w.n) && w !== ws.at(-1))))
    return undefined;
  return ws.map(() => "LandmarkName");
}

/** "Rt 1 Box 52", "RFD #1 Box 12-A", "Star Route Box 3". A box is what makes "Route 1" rural. */
function ruralRoute(ws: readonly Word[]): Label[] | undefined {
  const box = ws.findIndex((w) => w.n === "box");
  if (box < 1 || box > 5) return undefined;
  let k = box;
  const out: Label[] = [];
  if (/^#?\d{1,3}[a-z]?$/.test(ws[k - 1]!.n)) k--;
  const mark = /^(#|no)$/.test(ws[k - 1]?.n ?? "") ? 1 : 0;
  if (
    !ROUTE.test(
      ws
        .slice(0, k - mark)
        .map((w) => w.n)
        .join(" "),
    )
  )
    return undefined;
  if (k === box && !/^star/.test(ws[0]!.n)) return undefined;
  for (let j = 0; j < k; j++) out.push("USPSBoxGroupType");
  if (k < box) out.push("USPSBoxGroupID");
  out.push("USPSBoxType");
  const id = ws.slice(box + 1);
  if (/^(#|no)$/.test(id[0]?.n ?? "")) {
    out.push("USPSBoxType");
    id.shift();
  }
  if (!id.length || id.length > 2 || !/^#?[a-z]{0,2}-?\d+[a-z]{0,2}(-[a-z0-9]+)*$/.test(id[0]!.n))
    return undefined;
  if (id[1] && !/^[a-z]$/.test(id[1].n)) return undefined;
  return [...out, ...id.map((): Label => "USPSBoxID")];
}

function box(ws: readonly Word[]): Label[] | undefined {
  const labels = ruralRoute(ws) ?? labelAddress(ws);
  return labels?.every((l) => l.startsWith("USPSBox")) ? labels : undefined;
}

function segment(ws: readonly Word[], only: boolean): Labels | undefined {
  const care = careOf(ws);
  if (care) {
    const k = ws.findIndex((w, j) => j >= care && /^#?\d/.test(w.text));
    if (k === -1) return ws.map(() => "Recipient");
    const rest = segment(ws.slice(k), only);
    return rest?.includes("AddressNumber")
      ? [...ws.slice(0, k).map((): Label => "Recipient"), ...rest]
      : undefined;
  }
  const route = ruralRoute(ws);
  if (route) return route;
  if (ws.map((w) => w.n).join(" ") === "general delivery") return ["USPSBoxType", "USPSBoxType"];
  if (/^(tower|towers|building|bldg|hob)$/.test(ws.at(-1)!.n) && /^\d+$/.test(ws[0]!.n)) {
    // A suite in a named building: "3400 Chase Tower, 600 Travis St", "2466 Rayburn HOB".
    if (!/^\d{2,}$/.test(ws[0]!.n) || (ws.length < 3 && ws.at(-1)!.n !== "hob")) return undefined;
    if (
      ws
        .slice(1)
        .some(
          (w) =>
            /\d/.test(w.text) ||
            STREET_SUFFIXES.has(w.n) ||
            (DESIGNATOR.test(w.n) && w !== ws.at(-1)),
        )
    )
      return undefined;
    return ws.map((_, k) => (k ? "LandmarkName" : "OccupancyIdentifier"));
  }
  const known = labelAddress(ws) ?? units(ws) ?? street(ws);
  if (known) return known;
  // "One Liberty Plaza" is a house number and street unless the line has another one, which
  // makes it the building's name ("Two Stamford Plaza, 281 Tresser Blvd").
  if (NUMBER_WORDS.test(ws[0]!.n) && ws.length >= 3 && (only || !BUILDING.test(ws.at(-1)!.n))) {
    const digits: Word[] = [{ ...ws[0]!, n: "1", text: "1" }, ...ws.slice(1)];
    const labels = labelAddress(digits) ?? street(digits);
    if (labels) return labels;
  }
  const crossing = intersection(ws);
  if (crossing) return crossing;
  const named = building(ws, only);
  if (named) return named;
  // A street and what follows it, from the first place the rest reads as units or a building.
  for (let k = 2; k < ws.length; k++) {
    const rest = units(ws.slice(k)) ?? unitsThenBuilding(ws.slice(k)) ?? box(ws.slice(k));
    const head = rest && segment(ws.slice(0, k), only);
    if (head) return [...head, ...rest];
    // "Suite 338 510 Francis Street", "PO Box 1414 100 State Street", "6th Floor Citizens Bank Building"
    const lead = units(ws.slice(0, k)) ?? box(ws.slice(0, k));
    const tail =
      lead && (/^\d/.test(ws[k]!.text) ? segment(ws.slice(k), only) : building(ws.slice(k), only));
    if (tail && (tail[0] === "AddressNumber" || tail[0] === "LandmarkName"))
      return [...lead, ...tail];
  }
  return unitsThenBuilding(ws);
}

/** "7th and Walnut", "Broad & Walnut Sts": the joining word has no label. */
function intersection(ws: readonly Word[]): Labels | undefined {
  const k = ws.findIndex((w) => /^(and|at)$/.test(w.n) || w.text === "&");
  if (k < 1 || k === ws.length - 1 || ws.length > 9) return undefined;
  const side = (road: readonly Word[]): Label[] | undefined => {
    if (road.length > 4 || road.some((w) => NOT_IN_ROAD.test(w.n))) return undefined;
    // "Cover & Rossiter PA" is a firm, and "GSB Bldg City Line & Belmont Aves" starts with a building.
    if (road.some((w) => /^(bldg|cor|corner|ctr|pa|pc)$/.test(w.n))) return undefined;
    // "24 Avenue at Port Imperial" is a house number.
    if (/^\d+$/.test(road[0]!.n)) return undefined;
    const labels = refineRoad(
      road.map((w) => w.text),
      [],
    );
    const known =
      labels.some((l) => /PreType|PostType/.test(l)) ||
      road.every((w) => /^\p{L}+$|^\d+(st|nd|rd|th|d)$/u.test(w.n));
    // The plural types of "19th & Market Streets" aren't in USPS's list.
    if (road.length > 1 && /^(sts|streets|aves|avenues|roads|rds)$/.test(road.at(-1)!.n)) {
      labels[labels.length - 1] = "StreetNamePostType";
    }
    return known ? labels : undefined;
  };
  const a = side(ws.slice(0, k));
  const b = side(ws.slice(k + 1));
  const typed =
    [...(a ?? []), ...(b ?? [])].some((l) => l !== "StreetName") || /^\d/.test(ws[0]!.n);
  return a && b && typed ? [...a, undefined, ...b] : undefined;
}

/** "Suite 600 East Tower" */
function unitsThenBuilding(ws: readonly Word[]): Label[] | undefined {
  const k = ws.length - 2;
  if (k < 2 || !/^(tower|building|bldg)$/.test(ws.at(-1)!.n) || !isDirectional(ws[k]))
    return undefined;
  const head = units(ws.slice(0, k));
  return head && [...head, "LandmarkName", "LandmarkName"];
}

/** A "/" or " - " between two fields, but not the one in "C/O", "N/A" or "M/S". */
const isBreak = (ws: readonly Word[], k: number) =>
  k > 0 && /^[/-]$/.test(ws[k]!.text) && (ws[k - 1]!.text.length > 1 || /\d/.test(ws[k - 1]!.text));

/** Labels for every word of a street line, or undefined when no rule covers it. */
export function labelLine(
  ws: readonly Word[],
  line: number,
  numberedElsewhere: boolean,
): Labels | undefined {
  if (!ws.length || ws.some((w) => /[()[\]@]/.test(w.text))) return undefined;
  if (careOf(ws) && BUILDING.test(ws.at(-1)!.n)) return undefined;
  if (careOf(ws) && !ws.some((w) => /\d/.test(w.text))) {
    return ws.map(() => "Recipient");
  }
  const only = !numberedElsewhere;
  // "1628 - 11th Street NW"
  if (
    /^\d+$/.test(ws[0]!.text) &&
    ws[1]?.text === "-" &&
    /^\d+(st|nd|rd|th)$/.test(ws[2]?.n ?? "")
  ) {
    const rest = labelLine([ws[0]!, ...ws.slice(2)], line, numberedElsewhere);
    return rest && [rest[0], undefined, ...rest.slice(1)];
  }
  const out: Labels = [];
  let start = 0;
  let careFirm = false;
  for (let k = 0; k < ws.length; k++) {
    if (k === start && isBreak(ws, k)) {
      if (!k || k === ws.length - 1) return undefined;
      out.push(undefined);
      start = k + 1;
      continue;
    }
    if (!ws[k]!.sep && k < ws.length - 1 && !isBreak(ws, k + 1)) continue;
    let seg = ws.slice(start, k + 1);
    const first = start === 0 && line === 0;
    // "Street, NW Suite 600"
    if (!first && start > 0 && /PostType|StreetName$/.test(out.at(-1) ?? "")) {
      const len = [2, 1].find((n) => seg.length >= n && directionals(seg.slice(0, n)));
      if (len && !(seg.length > len && !units(seg.slice(len)))) {
        out.push(...new Array<Label>(len).fill("StreetNamePostDirectional"));
        seg = seg.slice(len);
        start = k + 1;
        if (!seg.length) continue;
      }
    }
    const bareUnit = !first && seg.length === 1 && /\d/.test(seg[0]!.n) && UNIT_ID.test(seg[0]!.n);
    let labels: Labels | undefined = bareUnit ? ["OccupancyIdentifier"] : segment(seg, only);
    const lettersOnly = !seg.some((w) => /\d/.test(w.text));
    // Not only after "C/O": "C/O Bond, Beebe & Barton, 4200 Wisconsin Ave".
    if (
      !labels &&
      lettersOnly &&
      (careFirm || (seg.length > 1 && ORGANIZATION.test(seg.at(-1)!.n)))
    ) {
      labels = seg.map(() => "Recipient");
    }
    if (!labels) return undefined;
    careFirm = careOf(seg) > 0 || (careFirm && labels.every((l) => l === "Recipient"));
    out.push(...labels);
    start = k + 1;
  }
  return out;
}
