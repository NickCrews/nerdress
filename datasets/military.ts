/**
 * Military mail (APO, FPO, DPO): "PSC 1234, Box 5678, APO AE 09204", "Unit 2050 Box 4190, APO AP
 * 96278", "Unit 15041, APO AP 96224", "CMR 450 Box 12, APO AE 09128", sometimes after a name, or a
 * ship and its fleet post office. The PSC, Unit or CMR number is the box's route
 * (USPSBoxGroupType, USPSBoxGroupID); APO, FPO or DPO is the PlaceName and AA, AE or AP the
 * StateName, as USPS Publication 28 has them in the city and state positions.
 */
import { int, pick, pickWeighted, type GeneratedDataset, type Part } from "../src/data/datasets.ts";
import { personName } from "../src/data/not-address.ts";
import { recipient, routeBox, routeSeparator } from "./_forms.ts";

const GROUPS = { PSC: 44, Unit: 28, UNIT: 8, CMR: 16, OPC: 2, UMR: 2 };

const RANKS = ["SGT", "SSG", "CPT", "PFC", "LT", "MAJ", "Sgt", "Capt.", "SrA", "PO2"];
const SHIPS = [
  ...["USS Carl Vinson (CVN-70)", "USS Boxer (LHD-4)", "USS Decatur (DDG 73)", "USS Chosin"],
  ...["USS Essex LHD 2", "USS Ronald Reagan", "USCGC Healy", "USCGC Munro (WMSL 755)", "USS Ohio"],
];
const POST_OFFICES = { APO: 70, FPO: 22, DPO: 8 };

/** ZIP ranges of each military "state": AA 340xx, AE 090xx-098xx, AP 962xx-966xx. */
function stateAndZip(rng: () => number): [string, string] {
  const state = pick(rng, ["AE", "AE", "AP", "AA"] as const);
  const pad = (n: number, w: number) => String(n).padStart(w, "0");
  const zip =
    state === "AA"
      ? `340${pad(int(rng, 0, 99), 2)}`
      : state === "AE"
        ? `09${pad(int(rng, 0, 899), 3)}`
        : `96${int(rng, 2, 6)}${pad(int(rng, 0, 99), 2)}`;
  return [state, rng() < 0.1 ? `${zip}-${pad(int(rng, 0, 9999), 4)}` : zip];
}

export default {
  description: "Military mail: PSC 1234, Box 5678, APO AE 09204; Unit 2050 Box 4190, APO AP 96278",
  count: 25_000,
  generate(ctx) {
    const { rng } = ctx;
    const group = pickWeighted(rng, GROUPS);
    const line: Part[] = [];
    const ship = rng() < 0.06;
    if (ship) line.push([pick(rng, SHIPS), "Recipient"]);
    else {
      if (rng() < 0.12) {
        const name = personName(rng);
        const ranked = rng() < 0.6 && !name.includes(",") ? `${pick(rng, RANKS)} ${name}` : name;
        line.push(...recipient([ranked], ", "), pick(rng, [", ", "\n", " "]));
      }
      const id = String(int(rng, group === "CMR" ? 400 : 1000, rng() < 0.15 ? 99_999 : 9999));
      line.push([group, "USPSBoxGroupType"], " ", [id, "USPSBoxGroupID"]);
      // Many units have no box numbers.
      if (group.toLowerCase() !== "unit" || rng() < 0.75) {
        line.push(routeSeparator(rng), ...routeBox(rng));
      }
    }
    const [state, zip] = stateAndZip(rng);
    const sep = rng() < 0.6 ? ", " : " ";
    line.push(sep, [pickWeighted(rng, POST_OFFICES), "PlaceName"]);
    line.push(rng() < 0.8 ? " " : ", ", [state, "StateName"]);
    if (rng() < 0.92) line.push(" ", [zip, "ZipCode"]);
    return line;
  },
} satisfies GeneratedDataset;
