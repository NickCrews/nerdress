/**
 * Puerto Rico addresses, which name the urbanización, condominium or barrio and put the street
 * type first: "Urb Las Gladiolas, 150 Calle A, San Juan, PR 00926", "Carr 2 Km 14.5, Bayamon".
 * The Urb, Cond, Res or Bo is LandmarkName. As in `src/data/refine.ts`, Calle before a number or
 * letter is StreetNamePreType, and before a word it is part of the name ("Calle Sol").
 */
import { int, pick, pickWeighted, type GeneratedDataset, type Part } from "../src/data/datasets.ts";

const CITIES: readonly (readonly [string, readonly string[]])[] = [
  ["San Juan", ["00901", "00907", "00909", "00915", "00917", "00920", "00921", "00924", "00926"]],
  ["Bayamon", ["00956", "00957", "00959", "00961"]],
  ["Bayamón", ["00956", "00961"]],
  ["Carolina", ["00979", "00982", "00983", "00985", "00987"]],
  ["Ponce", ["00716", "00717", "00728", "00730", "00731"]],
  ["Caguas", ["00725", "00727"]],
  ["Guaynabo", ["00965", "00966", "00968", "00969", "00971"]],
  ["Mayaguez", ["00680", "00682"]],
  ["Mayagüez", ["00680"]],
  ["Arecibo", ["00612"]],
  ["Toa Baja", ["00949"]],
  ["Toa Alta", ["00953"]],
  ["Trujillo Alto", ["00976"]],
  ["Humacao", ["00791"]],
  ["Aguadilla", ["00603"]],
  ["Fajardo", ["00738"]],
  ["Vega Baja", ["00693"]],
  ["Vega Alta", ["00692"]],
  ["Cayey", ["00736"]],
  ["Guayama", ["00784"]],
  ["Isabela", ["00662"]],
  ["Manati", ["00674"]],
  ["Dorado", ["00646"]],
  ["Yauco", ["00698"]],
  ["Lares", ["00669"]],
  ["Rio Grande", ["00745"]],
  ["Juana Diaz", ["00795"]],
  ["San German", ["00683"]],
];

const AREAS = [
  ...["Las Lomas", "Villa Nevarez", "El Paraiso", "Santa Rosa", "Country Club", "Levittown"],
  ...["Villa Fontana", "Rio Canas", "Los Angeles", "San Gerardo", "Valle Verde", "La Rambla"],
  ...["Bella Vista", "Monte Claro", "Jardines de Caparra", "Alturas de Flamboyan", "El Señorial"],
  ...["Santa Juanita", "Royal Town", "Mansiones de Rio Piedras", "Villas del Rey", "La Riviera"],
];
const STREET_NAMES = [
  ...["Luna", "San Jorge", "Loiza", "Del Parque", "Las Flores", "Hostos", "Betances", "Comercio"],
  ...["Jazmin", "Orquidea", "Robles", "Marginal", "Muñoz Rivera", "Barbosa", "Degetau", "Violeta"],
  ...["Baldorioty", "Diamante", "Esmeralda", "Ruiseñor", "Capitan Espada", "Duarte", "Guayama"],
];
const URB = { Urb: 45, URB: 20, "Urb.": 20, Urbanizacion: 8, Urbanización: 7 };
const BUILDINGS = { Cond: 45, "Cond.": 20, COND: 15, Condominio: 12, Res: 8 };
const BARRIOS = { Bo: 45, "Bo.": 30, BO: 15, Barrio: 10 };
const CALLE = { Calle: 65, CALLE: 25, calle: 10 };
const STATES = { PR: 78, "Puerto Rico": 18, "P.R.": 4 };

function calle(rng: () => number): Part[] {
  const type = pickWeighted(rng, CALLE);
  if (rng() < 0.4) {
    const id = rng() < 0.6 ? String(int(rng, 1, 60)) : String.fromCharCode(65 + int(rng, 0, 25));
    return [[type, "StreetNamePreType"], " ", [id, "StreetName"]];
  }
  return [[`${type} ${pick(rng, STREET_NAMES)}`, "StreetName"]];
}

function houseNumber(rng: () => number): string {
  const n = int(rng, 1, 2500);
  if (rng() < 0.65) return String(n);
  return `${String.fromCharCode(65 + int(rng, 0, 19))}${rng() < 0.7 ? "-" : ""}${int(rng, 1, 60)}`;
}

export default {
  description: "Puerto Rico: Urb Las Lomas, 150 Calle A, San Juan, PR 00926; Carr 2 Km 14.5",
  count: 20_000,
  generate(ctx) {
    const { rng } = ctx;
    const sep = rng() < 0.65 ? ", " : " ";
    const named = (types: Record<string, number>): Part => [
      `${pickWeighted(rng, types)} ${pick(rng, AREAS)}`,
      "LandmarkName",
    ];
    const street: Part[] = [[houseNumber(rng), "AddressNumber"], " ", ...calle(rng)];
    const apt = (): Part[] => [
      [pickWeighted(rng, { Apt: 80, Apto: 12, "#": 8 }), "OccupancyType"],
      " ",
      [
        `${int(rng, 1, 1200)}${rng() < 0.3 ? pick(rng, ["A", "B", "C"]) : ""}`,
        "OccupancyIdentifier",
      ],
    ];
    const r = rng();
    let line: Part[];
    if (r < 0.45) line = [named(URB), sep, ...street];
    else if (r < 0.6) line = [...street, sep, named(URB)];
    else if (r < 0.72) line = [named(BUILDINGS), sep, ...apt()];
    else if (r < 0.8) line = [...street, " ", ...apt()];
    else if (r < 0.88) line = [named(BARRIOS), sep, ...street];
    else {
      const km = `${int(rng, 0, 120)}${rng() < 0.75 ? `.${int(rng, 0, 9)}` : ""}`;
      line = [
        [pick(rng, ["Carr", "Carr.", "CARR", "Carretera"]), "StreetNamePreType"],
        " ",
        [String(int(rng, 1, 199)), "StreetName"],
        " ",
        [pick(rng, ["Km", "KM", "km", "Km."]), "AddressNumberPrefix"],
        " ",
        [km, "AddressNumber"],
      ];
      if (rng() < 0.4) line.push(sep, named(BARRIOS));
    }
    if (rng() < 0.1) return line;
    const [city, zips] = pick(rng, CITIES);
    line.push(", ", [city, "PlaceName"], rng() < 0.85 ? ", " : " ");
    line.push([pickWeighted(rng, STATES), "StateName"]);
    if (rng() < 0.9) line.push(" ", [pick(rng, zips), "ZipCode"]);
    return line;
  },
} satisfies GeneratedDataset;
