import { describe, expect, it } from "vitest";

import { PrintingError } from "@/server/printing/errors";
import { calculatePaperSheets, roundMoney } from "@/server/printing/paper-calculator";

describe("paper-calculator", () => {
  it("matches the canonical 100-page example", () => {
    const result = calculatePaperSheets({
      totalPages: 100,
      pagesPerSide: 2,
      sides: "double",
      copies: 5,
      pricePerSheet: 2,
    });

    expect(result.printedSidesPerCopy).toBe(50);
    expect(result.sheetsPerCopy).toBe(25);
    expect(result.totalSheets).toBe(125);
    expect(result.wastageSheets).toBe(0);
    expect(result.billableSheets).toBe(125);
    expect(result.totalPaperCost).toBe(250);
  });

  it("rounds sides up for single-sided printing", () => {
    const result = calculatePaperSheets({
      totalPages: 10,
      pagesPerSide: 4,
      sides: "single",
      copies: 2,
      pricePerSheet: 1.5,
    });

    expect(result.printedSidesPerCopy).toBe(3);
    expect(result.sheetsPerCopy).toBe(3);
    expect(result.totalSheets).toBe(6);
    expect(result.totalPaperCost).toBe(9);
  });

  it("rounds up when pairing duplex sides", () => {
    const result = calculatePaperSheets({
      totalPages: 3,
      pagesPerSide: 1,
      sides: "double",
      copies: 1,
      pricePerSheet: 1,
    });

    expect(result.printedSidesPerCopy).toBe(3);
    expect(result.sheetsPerCopy).toBe(2);
    expect(result.totalSheets).toBe(2);
  });

  it("adds wastage on top of total sheets", () => {
    const result = calculatePaperSheets({
      totalPages: 100,
      pagesPerSide: 2,
      sides: "double",
      copies: 2,
      pricePerSheet: 1,
      wastagePercent: 10,
    });

    // 50 sides/copy -> 25 sheets/copy -> 50 total -> 5 wastage -> 55 billable
    expect(result.totalSheets).toBe(50);
    expect(result.wastageSheets).toBe(5);
    expect(result.billableSheets).toBe(55);
    expect(result.totalPaperCost).toBe(55);
  });

  it("rounds money to two decimals", () => {
    expect(roundMoney(1.005)).toBe(1.01);
    expect(
      calculatePaperSheets({
        totalPages: 3,
        pagesPerSide: 1,
        sides: "single",
        copies: 1,
        pricePerSheet: 0.335,
      }).totalPaperCost
    ).toBe(1.01);
  });

  it("rejects invalid inputs", () => {
    const base = {
      totalPages: 1,
      pagesPerSide: 1 as const,
      sides: "single" as const,
      copies: 1,
      pricePerSheet: 1,
    };

    expect(() => calculatePaperSheets({ ...base, totalPages: 0 })).toThrow(PrintingError);
    expect(() => calculatePaperSheets({ ...base, copies: 0 })).toThrow(PrintingError);
    expect(() =>
      calculatePaperSheets({ ...base, pagesPerSide: 3 as never })
    ).toThrow(PrintingError);
    expect(() => calculatePaperSheets({ ...base, pricePerSheet: -1 })).toThrow(PrintingError);
    expect(() =>
      calculatePaperSheets({ ...base, wastagePercent: 50 })
    ).toThrow(PrintingError);
  });
});
