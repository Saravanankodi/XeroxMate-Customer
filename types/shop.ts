export type FulfillmentMode = "pickup" | "delivery";

export type ShopPricing = {
  basePrintCostPerPage: number;
  colorSurchargePerPage: number;
  duplexSurchargePerPage: number;
  deliveryFee: number;
  minimumOrderAmount: number;
  currency: "INR";
};

export type PrintShopApi = {
  id: string;
  name: string;
  address: string;
  locality: string;
  contactPhone: string;
  isActive: boolean;
  /** Legacy/UI display field derived from isActive for existing selection UI. */
  open: boolean;
  distance: string;
  rating: number;
  reviews: number;
  reviewCount: number;
  openingHours: string;
  fulfillment: FulfillmentMode[];
  /** Legacy field used by existing UI totals; equals pricing.basePrintCostPerPage. */
  printCost: number;
  pricing: ShopPricing;
  notes: string;
  createdAt: string | null;
  updatedAt: string | null;
};

export type ShopsResponse = {
  shops: PrintShopApi[];
};

export type ShopResponse = {
  shop: PrintShopApi;
};
