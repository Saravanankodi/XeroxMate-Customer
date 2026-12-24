import { describe, expect, it } from "vitest";

import {
  findPaperPriceEntry,
  normalizeText,
  resolvePaperPrice,
  resolveServicePrice,
  type NormalizedPriceEntry,
  type ShopPricingConfig,
} from "@/server/shop/pricing-repository";

function entry(overrides: Partial<NormalizedPriceEntry>): NormalizedPriceEntry {
  return {
    id: "id",
    itemId: "",
    name: "",
    serviceType: "",
    variant: "",
    price: 0,
    isActive: true,
    version: "v1",
    ...overrides,
  };
}

function config(
  paper: NormalizedPriceEntry[] = [],
  services: NormalizedPriceEntry[] = []
): ShopPricingConfig {
  return { shopId: "shop-1", paper, services };
}

const a4Bw = entry({
  id: "a4_bw",
  itemId: "a4",
  name: "A4 Paper",
  serviceType: "A4 Paper - B/W",
  variant: "bw",
  price: 0.75,
});

const a4Color = entry({
  id: "a4_color",
  itemId: "a4",
  name: "A4 Paper",
  serviceType: "A4 Paper - Color",
  variant: "color",
  price: 3,
});

describe("normalizeText", () => {
  it("strips separators and lowercases", () => {
    expect(normalizeText("Spiral Binding - A4")).toBe("spiralbindinga4");
  });
});

describe("resolvePaperPrice", () => {
  it("matches the requested size and colour mode", () => {
    const resolved = resolvePaperPrice(config([a4Bw, a4Color]), {
      paperSize: "A4",
      colorMode: "color",
    });
    expect(resolved).toEqual({
      pricePerSheet: 3,
      priceId: "a4_color",
      version: "v1",
      name: "A4 Paper",
    });
  });

  it("falls back to black & white when colour is missing", () => {
    const resolved = resolvePaperPrice(config([a4Bw]), {
      paperSize: "A4",
      colorMode: "color",
    });
    expect(resolved.priceId).toBe("a4_bw");
    expect(resolved.pricePerSheet).toBe(0.75);
  });

  it("matches size from the free-text name/service type", () => {
    const byName = entry({
      id: "legal-bw",
      name: "Legal size",
      serviceType: "B/W legal print",
      variant: "bw",
      price: 1,
    });
    const found = findPaperPriceEntry(config([byName]), {
      paperSize: "Legal",
      colorMode: "bw",
    });
    expect(found?.id).toBe("legal-bw");
  });

  it("throws when the shop has no price for the size", () => {
    expect(() =>
      resolvePaperPrice(config([a4Bw]), { paperSize: "A3", colorMode: "bw" })
    ).toThrowError(/not configured/i);
  });
});

describe("resolveServicePrice", () => {
  const spiral = entry({
    id: "spiral",
    itemId: "spiral",
    name: "Spiral Binding",
    serviceType: "Spiral Binding",
    variant: "binding",
    price: 20,
  });
  const lamination = entry({
    id: "lamination",
    itemId: "lamination",
    name: "Lamination",
    serviceType: "Lamination",
    variant: "finishing",
    price: 0,
  });

  it("matches a binding label against the service catalogue", () => {
    const resolved = resolveServicePrice(config([], [spiral]), "binding", "Spiral binding");
    expect(resolved).toEqual({
      price: 20,
      priceId: "spiral",
      version: "v1",
      name: "Spiral Binding",
    });
  });

  it("ignores 'no' selections", () => {
    expect(resolveServicePrice(config([], [spiral]), "binding", "No binding")).toBeNull();
  });

  it("returns null for zero-priced services", () => {
    expect(
      resolveServicePrice(config([], [lamination]), "finishing", "Document lamination")
    ).toBeNull();
  });

  it("does not match a service in the wrong variant", () => {
    expect(resolveServicePrice(config([], [spiral]), "finishing", "Spiral binding")).toBeNull();
  });
});
