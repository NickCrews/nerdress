import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { words } from "../scripts/ak-apoc/rules.ts";
import { labelLine } from "../scripts/fec/rules.ts";
import type { Label } from "../src/labels.ts";

const SHORT: Partial<Record<Label, string>> = {
  Recipient: "R",
  AddressNumber: "AN",
  StreetNamePreDirectional: "PRE",
  StreetName: "S",
  StreetNamePreType: "PT",
  StreetNamePostType: "T",
  StreetNamePostDirectional: "POST",
  OccupancyType: "OT",
  OccupancyIdentifier: "OI",
  LandmarkName: "LM",
  USPSBoxGroupType: "GT",
  USPSBoxGroupID: "GI",
  USPSBoxType: "BT",
  USPSBoxID: "BI",
};

const label = (text: string, numberedElsewhere = false) =>
  labelLine(words(text), 0, numberedElsewhere)
    ?.map((l) => (l ? SHORT[l] : "-"))
    .join(" ");

describe("FEC street line rules", () => {
  const cases: [string, string | undefined][] = [
    ["ONE LIBERTY PLAZA", "AN S T"],
    ["1101 PENNSYLVANIA AVE, NW, 6TH FLOOR", "AN S T POST OI OT"],
    ["3400 CHASE TOWER", "OI LM LM"],
    ["SUITE 338 510 FRANCIS STREET", "OT OI AN S T"],
    ["PO BOX 1414 100 STATE STREET", "BT BT BI AN S T"],
    ["RT 1 BOX 52", "GT GI BT BI"],
    ["19TH & MARKET STREETS", "S - S T"],
    ["1628 - 11TH STREET NW", "AN - S T POST"],
    ["C/O BOND, BEEBE & BARTON, 4200 WISCONSIN AVE", "R R R R R R R AN S T"],
    ["4327 TROOST AVE/PO BOX 27044", "AN S T - BT BT BI"],
    // A city and ZIP typed into the street line, not a floor.
    ["44 WOODLAND DR VERO BEACH FL 32962", undefined],
  ];
  for (const [text, want] of cases) it(text, () => assert.equal(label(text), want));

  it("reads a number word as a building's name when a numbered street follows", () => {
    assert.equal(label("TWO STAMFORD PLAZA", true), "LM LM LM");
  });
});
