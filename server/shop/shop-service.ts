import "server-only";

import { getShopById, listActiveShops } from "@/server/shop/shop-repository";

export async function getActiveShopsForCustomer() {
  return listActiveShops();
}

export async function getShopForCustomer(shopId: string) {
  const shop = await getShopById(shopId);
  if (!shop || !shop.isActive) {
    return null;
  }
  return shop;
}
