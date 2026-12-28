import { expect, it } from "vitest";
import { modelAnswerDifferences } from "../../src/lib/modelAnswer";

function marked(model: string, answer: string) {
  return modelAnswerDifferences(model, answer).map(({ start, end }) => model.slice(start, end));
}

it("finds misspelled and missing words while retaining the rest of the sentence", () => {
  expect(
    marked(
      "It looks like the spare pump is out of order.",
      "It looks like the spare pomp out of order.",
    ),
  ).toEqual(["pump", "is"]);
});

it("skips extra submitted words without marking matching model words", () => {
  expect(marked("The pump is off.", "Now the The spare pump is completely off today.")).toEqual([]);
});

it("retains case, signs and decimal points in technical values", () => {
  expect(marked("It draws 1.5 mW at −2 V.", "It draws 15 MW at 2 V.")).toEqual(["1.5", "mW", "−2"]);
});

it("matches contractions and canonically equivalent text while preserving model offsets", () => {
  expect(marked("It’s a café pump.", "It's  a cafe\u0301 pomp")).toEqual(["pump"]);
});

it("marks every model word when the answer contains no comparable tokens", () => {
  expect(marked("The fan stopped.", "?!")).toEqual(["The", "fan", "stopped"]);
});
