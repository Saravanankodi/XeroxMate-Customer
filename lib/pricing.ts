/**
 * Shared money helpers used by both client and server pricing code.
 *
 * Platform fee policy: 4% of the pre-fee order total (printing + delivery +
 * wrapper, after any discount). The fee is added on top of that base.
 */

export const PLATFORM_FEE_PERCENT = 4;

export function roundMoney(amount: number) {
  return Math.round((amount + Number.EPSILON) * 100) / 100;
}

export function computePlatformFee(baseAmount: number) {
  return roundMoney(Math.max(0, baseAmount) * (PLATFORM_FEE_PERCENT / 100));
}

export type OrderAmountBreakdown = {
  printingCost: number;
  deliveryFee: number;
  wrapperFee: number;
  discount: number;
  /** Pre-fee base: printing + delivery + wrapper − discount. */
  baseAmount: number;
  platformFee: number;
  totalAmount: number;
};

export function computeOrderAmounts(input: {
  printingCost: number;
  deliveryFee?: number;
  wrapperFee?: number;
  discount?: number;
}): OrderAmountBreakdown {
  const printingCost = roundMoney(Math.max(0, input.printingCost));
  const deliveryFee = roundMoney(Math.max(0, input.deliveryFee ?? 0));
  const wrapperFee = roundMoney(Math.max(0, input.wrapperFee ?? 0));
  const discount = roundMoney(Math.max(0, input.discount ?? 0));
  const baseAmount = roundMoney(
    Math.max(0, printingCost + deliveryFee + wrapperFee - discount)
  );
  const platformFee = computePlatformFee(baseAmount);

  return {
    printingCost,
    deliveryFee,
    wrapperFee,
    discount,
    baseAmount,
    platformFee,
    totalAmount: roundMoney(baseAmount + platformFee),
  };
}
