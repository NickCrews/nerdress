/**
 * Intersections, given in place of a house number: "5th Ave & Pine St, Seattle, WA", "3rd and
 * Main", "Oak St / Elm St". Each street has its own labels and the word or sign between them is
 * unlabeled, as in ak-voterfile. "Corner of 5th and Main" describes a place, so all of it is
 * LandmarkName, also as there.
 */
import { pick, pickWeighted, type GeneratedDataset, type Part } from "../src/data/datasets.ts";
import { streetName, withLocality } from "./_forms.ts";

const JOINERS = { " & ": 38, " and ": 30, " AND ": 6, " / ": 8, "/": 5, " @ ": 6, " at ": 7 };
const CORNERS = ["Corner of", "corner of", "CORNER OF", "Corner", "NE corner of", "SW corner of"];

function withoutType(street: Part[]): Part[] {
  const last = street.at(-1);
  const typed = street.length === 3 && typeof last === "object" && last[1] === "StreetNamePostType";
  return typed ? street.slice(0, 1) : street;
}

export default {
  description: "Intersections: 5th Ave & Pine St, Seattle, WA; 3rd and Main; Corner of Oak and Elm",
  count: 30_000,
  generate(ctx) {
    const { rng } = ctx;
    let a = streetName(ctx);
    let b = streetName(ctx);
    const r = rng();
    if (r < 0.3) a = withoutType(a);
    if (r < 0.12) b = withoutType(b);
    const joiner = pickWeighted(rng, JOINERS);
    let line: Part[] = [...a, joiner, ...b];
    // The tokenizer keeps "204/11th" whole, as it does "1/2".
    if (
      joiner === "/" &&
      /\d\/\d/.test(line.map((p) => (typeof p === "string" ? p : p[0])).join(""))
    )
      return undefined;
    if (rng() < 0.1) {
      const words = line.map((p) => (typeof p === "string" ? p : p[0])).join("");
      if (/[,;]/.test(words)) return undefined;
      line = [[`${pick(rng, CORNERS)} ${words}`, "LandmarkName"]];
    }
    return withLocality(ctx, line, 0.85);
  },
} satisfies GeneratedDataset;
