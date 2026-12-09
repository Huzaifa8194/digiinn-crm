import { test } from "node:test";
import assert from "node:assert/strict";
import { parseAmount } from "../src/lib/numbers";

test("reads amounts the way people type them", () => {
  const cases: [string, number | null][] = [
    ["3,000,000", 3_000_000],
    ["3000000", 3_000_000],
    ["30,00,000", 3_000_000],
    ["3 000 000", 3_000_000],
    ["3'000'000", 3_000_000],
    ["3.000.000", 3_000_000],
    ["PKR 3,000,000/-", 3_000_000],
    ["Rs. 50,000", 50_000],
    ["$1,200.50", 1200.5],
    ["1.234,56", 1234.56],
    ["1,234.56", 1234.56],
    ["12,5", 12.5],
    ["278.5", 278.5],
    ["3M", 3_000_000],
    ["2.5 lakh", 250_000],
    ["1.2 crore", 12_000_000],
    ["950k", 950_000],
    ["15%", 15],
    ["٣٠٠٠", 3000],
    ["(1,200)", -1200],
    ["", null],
    ["abc", null],
    ["3 apples", null],
    ["1,2,3.4.5", null],
  ];
  for (const [input, want] of cases) assert.equal(parseAmount(input), want, input);
});
