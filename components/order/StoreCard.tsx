
"use client";

import type { PrintShopApi } from "@/types/shop";
import {
  Check,
  Clock3,
  MapPin,
  Store,
  Truck,
} from "lucide-react";



type StoreCardProps = {
  shop: PrintShopApi;
  selected: boolean;
  estimatedTotal: number;
  onSelect: (shop: PrintShopApi) => void;
};

export default function StoreCard({
  shop,
  selected,
  estimatedTotal,
  onSelect,
}: StoreCardProps) {
  function selectShop() {
    onSelect(shop);
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={selectShop}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          selectShop();
        }
      }}
      aria-pressed={selected}
      className={`w-full overflow-hidden rounded-xl border text-left transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200 ${
        selected
          ? "border-primary ring-1 ring-blue-200"
          : shop.open
            ? "border-secondary bg-white hover:border-blue-200 hover:shadow-sm"
            : "border-slate-200 bg-slate-50 hover:border-slate-300 hover:shadow-sm"
      } cursor-pointer`}
    >
      <div className="py-2 px-4 sm:p-4">
        <div className="mb-2 hidden sm:flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold ${
              shop.open
                ? "bg-teal-100 text-teal-800"
                : "bg-rose-100 text-rose-700"
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
            {shop.open ? "Open Now" : "Closed Currently"}
          </span>

          <span className="text-xs text-slate-500">
            {shop.openingHours}
          </span>

          <span className="ml-auto flex items-center gap-1 rounded-full bg-white px-2 py-1 text-xs text-slate-600">
            <span className="text-amber-500">★</span>
            <b>{shop.rating.toFixed(1)}</b>
            <span>({shop.reviews} reviews)</span>
          </span>
        </div>

        <div className="">
          <div className="min-w-0 flex items-center justify-between gap-3 ">
            <h2 className="text-base truncate font-bold text-slate-800">
              {shop.name}
            </h2>
            
          <div className=" flex items-center gap-3 justify-center">
              <span
                className={`inline-flex sm:hidden items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold ${
                  shop.open
                    ? "bg-teal-100 text-teal-800"
                    : "bg-rose-100 text-rose-700"
                }`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
                {shop.open ? "Open" : "Closed"}
              </span>

              {selected && (
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-700 text-white">
                  <Check size={13} />
                </span>
              )}
          </div>
          </div>
          <p className="mt-1.5 flex items-start gap-1.5 text-xs sm:leading-4 text-slate-500">
            <MapPin
              size={13}
              className="mt-0.5 shrink-0 text-blue-700"
            />
            <span>{shop.address}</span>
          </p>
          
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 bg-[#F2F3FF] px-4 py-1 sm:py-3">
        <div className="flex items-center gap-2">
          {shop.fulfillment.includes("delivery") ? (
            <Truck size={14} className="text-slate-500" />
          ) : (
            <Store size={14} className="text-slate-500" />
          )}

          <div>
            <p className="text-xs text-slate-500">
              {shop.fulfillment.includes("delivery")
                ? "Pickup / Delivery"
                : "Fulfilment"}
            </p>
            <p className=" text-sm sm:text-[11px] font-semibold text-slate-700">
              {shop.fulfillment.includes("delivery")
                ? "Both Enabled"
                : "Pickup Only"}
            </p>
          </div>
        </div>

        <div className="text-right">
          <p className="text-[11px] font-medium text-slate-500">
            ESTIMATED TOTAL
          </p>
          <p className="text-sm sm:text-sm font-extrabold text-blue-950">
            ₹{estimatedTotal.toFixed(2)}
          </p>
        </div>
      </div>

      {!shop.open && (
        <div className="hidden sm:flex items-center gap-1 px-4 py-2 text-xs text-slate-500">
          <Clock3 size={12} />
          Currently closed. You can still select it, but we&apos;ll ask for confirmation.
        </div>
      )}
    </div>
  );
}
