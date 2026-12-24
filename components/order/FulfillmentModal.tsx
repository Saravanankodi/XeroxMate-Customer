
"use client";

import { useEffect, useRef, useState } from "react";
import {
  Store,
  Truck,
  MapPin,
  CheckCircle2,
  Minus,
  Home,
  Building2,
} from "lucide-react";
import type { FulfillmentMode, PrintShopApi } from "@/types/shop";
import type { CustomerAddress } from "@/types/customer";

const WRAPPER_FEE = 5;

function formatAddress(address: CustomerAddress) {
  const line = [address.building, address.street, address.area, address.city]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");
  const withPin = address.pin ? `${line} - ${address.pin}` : line;

  return [address.name, withPin].filter(Boolean).join(" · ");
}

type FulfillmentModalProps = {
  open: boolean;
  shop: PrintShopApi;
  fileName: string;
  pageCount: number;
  quantity?: number;
  printingCost?: number;
  wrapperDefault?: boolean;
  onClose: () => void;
  onConfirm: (details: {
    fulfillment: FulfillmentMode;
    deliveryAddress: string;
    address: CustomerAddress | null;
    wrapper: boolean;
  }) => void;
};

export default function FulfillmentModal({
  open,
  shop,
  fileName,
  pageCount,
  quantity = 1,
  printingCost,
  wrapperDefault = false,
  onClose,
  onConfirm,
}: FulfillmentModalProps) {
  const dialogRef = useRef<HTMLElement>(null);
  const [fulfillment, setFulfillment] =
    useState<FulfillmentMode>("pickup");
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  const [addressesLoading, setAddressesLoading] = useState(false);
  const [addressesError, setAddressesError] = useState<string | null>(null);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(
    null
  );
  const [wrapper, setWrapper] = useState(wrapperDefault);

  useEffect(() => {
    if (!open) return;

    let cancelled = false;

    void (async () => {
      setAddressesLoading(true);
      setAddressesError(null);

      try {
        const response = await fetch("/api/customer/addresses", {
          cache: "no-store",
        });
        const payload = (await response.json().catch(() => ({}))) as {
          addresses?: CustomerAddress[];
          error?: string;
        };

        if (!response.ok) {
          throw new Error(
            payload.error || "Unable to load saved addresses."
          );
        }

        const list = Array.isArray(payload.addresses)
          ? payload.addresses
          : [];

        if (cancelled) return;

        setAddresses(list);
        setSelectedAddressId((current) => {
          if (current && list.some((address) => address.id === current)) {
            return current;
          }

          return (
            list.find((address) => address.isDefault)?.id ??
            list[0]?.id ??
            null
          );
        });
      } catch (loadError) {
        if (cancelled) return;
        setAddresses([]);
        setAddressesError(
          loadError instanceof Error
            ? loadError.message
            : "Unable to load saved addresses."
        );
      } finally {
        if (!cancelled) setAddressesLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const initialFocus = dialogRef.current?.querySelector<HTMLElement>(
      "button:not([disabled])",
    );
    (initialFocus ?? dialogRef.current)?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
        return;
      }

      if (event.key !== "Tab") return;

      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select, textarea, a[href], [tabindex]:not([tabindex="-1"])',
      );

      if (!focusable?.length) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  const printCost = printingCost ?? shop.printCost * pageCount * quantity;
  const deliveryFee = fulfillment === "delivery" ? shop.pricing.deliveryFee : 0;
  const wrapperFee = wrapper ? WRAPPER_FEE : 0;
  const total = printCost + deliveryFee + wrapperFee;

  const canDeliver = shop.fulfillment.includes("delivery");
  const selectedAddress =
    addresses.find((address) => address.id === selectedAddressId) ?? null;
  const validAddress =
    fulfillment === "pickup" || selectedAddress !== null;

  function confirmSelection() {
    if (!validAddress) return;

    onConfirm({
      fulfillment,
      deliveryAddress:
        fulfillment === "delivery" && selectedAddress
          ? formatAddress(selectedAddress)
          : "",
      address: fulfillment === "delivery" ? selectedAddress : null,
      wrapper,
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/40 p-3 backdrop-blur-[2px] sm:p-5"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="fulfillment-title"
        className="my-auto w-full max-w-160 overflow-hidden rounded-2xl border border-slate-200 border-t-4 border-t-blue-600 bg-white shadow-2xl outline-none"
      >
        <div className="flex items-start justify-between gap-3 px-5 pb-3 pt-4">
          <div>
            <h2
              id="fulfillment-title"
              className="text-base font-bold text-slate-900"
            >
              How would you like to receive your order?
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Select your pickup preference for this order fulfilment.
            </p>
          </div>

          {/* <button
            type="button"
            onClick={onClose}
            aria-label="Close fulfilment dialog"
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X size={17} />
          </button> */}
        </div>

        {/* Selected shop */}
        <div className="mx-5 mb-3 flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50 p-3">
          <div className="rounded-lg bg-white p-2 text-primary shadow-sm">
            <Store size={17} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between">
              <p className="truncate text-sm sm:text-xs font-bold">{shop.name}</p>
              <span className="sm:hidden shrink-0 rounded bg-emerald-50 px-1.5 py-1 text-[11px] font-semibold text-emerald-700">
                ★ {shop.rating.toFixed(1)}
              </span>
            </div>
            <p className="mt-1 text-xs text-secondary">
              {shop.address}
            </p>
          </div>
          <span className="hidden sm:block shrink-0 rounded bg-emerald-50 px-1.5 py-1 text-[11px] font-semibold text-emerald-700">
            ★ {shop.rating.toFixed(1)}
          </span>
        </div>

        <div className="space-y-2 px-5">
          {/* Pickup option */}
          <button
            type="button"
            onClick={() => setFulfillment("pickup")}
            className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left transition ${
              fulfillment === "pickup"
                ? "border-blue-600 bg-blue-50/60 ring-1 ring-blue-100"
                : "border-slate-200 hover:border-blue-200"
            }`}
          >
            <span className="rounded-lg bg-blue-700 p-2.5 text-white">
              <Store size={18} />
            </span>

            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2 text-base font-bold">
                Pickup at shop
                <span className="rounded hidden sm:block bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                  RECOMMENDED
                </span>
              </span>
              <span className="mt-1 hidden sm:block text-xs text-slate-500">
                {shop.open
                  ? "Shop currently open"
                  : "Confirm pickup time with the shop"}
              </span>
            </span>

            <span className="shrink-0 text-xs font-semibold text-emerald-700">
              FREE
            </span>

            <span
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                fulfillment === "pickup"
                  ? "border-blue-700 bg-blue-700 text-white"
                  : "border-slate-300"
              }`}
            >
              {fulfillment === "pickup" && <CheckCircle2 size={13} />}
            </span>
          </button>

          {/* Delivery option */}
          <div className={`w-full rounded-xl border transition disabled:cursor-not-allowed disabled:opacity-50 ${
                fulfillment === "delivery"
                  ? "border-blue-600 bg-blue-50/60 ring-1 ring-blue-100"
                  : "border-slate-200 hover:border-blue-200"
              }`}>
            <button
              type="button"
              disabled={!canDeliver}
              onClick={() => setFulfillment("delivery")}
              className={`flex w-full items-center gap-3 rounded-xl p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50 `}
            >
              <span className="rounded-lg bg-slate-100 p-2.5 text-slate-600">
                <Truck size={18} />
              </span>

              <span className="min-w-0 flex-1">
                <span className="block text-base font-bold">
                  Home delivery
                </span>
                <span className="mt-1 hidden sm:block text-xs text-slate-500">
                  2 to 4 hours estimated delivery window
                </span>
                {!canDeliver && (
                  <span className="mt-1 block text-[10px] text-rose-600">
                    Delivery is not enabled for this shop.
                  </span>
                )}
              </span>

              <span className="shrink-0 text-xs font-semibold text-slate-500">
                +₹{shop.pricing.deliveryFee}
              </span>

              <span
                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                  fulfillment === "delivery"
                    ? "border-primary bg-primary text-white"
                    : "border-slate-300"
                }`}
              >
                {fulfillment === "delivery" && <CheckCircle2 size={13} />}
              </span>
            </button>

            {fulfillment === "delivery" && (
              <div className="rounded-lg border border-slate-200 p-3">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold">
                    <MapPin size={13} />
                    Delivery address
                  </span>
                  <a
                    href="/profile"
                    className="text-[11px] font-semibold text-blue-700 hover:text-blue-900"
                  >
                    Manage
                  </a>
                </div>

                {addressesLoading ? (
                  <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
                    Loading saved addresses...
                  </p>
                ) : addressesError ? (
                  <p
                    role="alert"
                    className="rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700"
                  >
                    {addressesError}
                  </p>
                ) : addresses.length === 0 ? (
                  <div className="rounded-md border border-dashed border-slate-300 px-3 py-4 text-center">
                    <p className="text-xs text-slate-500">
                      You have no saved addresses yet.
                    </p>
                    <a
                      href="/profile"
                      className="mt-3 inline-flex h-8 items-center justify-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Add address
                    </a>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {addresses.map((address) => {
                      const Icon =
                        address.label === "Home" ? Home : Building2;
                      const selected = address.id === selectedAddressId;

                      return (
                        <button
                          key={address.id}
                          type="button"
                          onClick={() => setSelectedAddressId(address.id)}
                          className={`flex w-full items-start gap-2.5 rounded-lg border p-2.5 text-left transition ${
                            selected
                              ? "border-blue-600 bg-blue-50/60 ring-1 ring-blue-100"
                              : "border-slate-200 hover:border-blue-200"
                          }`}
                        >
                          <span className="rounded-md bg-slate-100 p-1.5 text-slate-600">
                            <Icon size={14} />
                          </span>

                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-1.5">
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.3px] text-slate-700">
                                {address.label}
                              </span>
                              {address.isDefault && (
                                <span className="rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-800">
                                  Default
                                </span>
                              )}
                            </span>
                            <span className="mt-1 block truncate text-xs font-bold text-slate-800">
                              {address.name}
                            </span>
                            <span className="block text-[11px] text-slate-500">
                              +91 {address.contactNumber}
                            </span>
                            <span className="mt-0.5 block text-[11px] leading-4 text-slate-600">
                              {address.building}, {address.street},{" "}
                              {address.area}, {address.city} - {address.pin}
                            </span>
                          </span>

                          <span
                            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                              selected
                                ? "border-primary bg-primary text-white"
                                : "border-slate-300"
                            }`}
                          >
                            {selected && <CheckCircle2 size={13} />}
                          </span>
                        </button>
                      );
                    })}
                    <a
                      href="/profile"
                      className="inline-flex w-full items-center justify-center rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700"
                    >
                      + Add address
                    </a>
                  </div>
                )}
              </div>
            )}
          </div>
          {/* Optional wrapper */}
          {/* <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 p-3 hover:bg-slate-50">
            <input
              type="checkbox"
              checked={wrapper}
              onChange={(event) => setWrapper(event.target.checked)}
              className="h-4 w-4 rounded accent-blue-700"
            />
            <p className="min-w-0 flex-1 text-xs text-slate-600">
              Add weatherproof moisture-lock seal wrapper
            </p>
            <span className="shrink-0 text-xs font-semibold">
              +₹5.00
            </span>
          </label> */}
        </div>

        {/* Price breakdown */}
        {/* <div className="mx-5 mt-3 rounded-xl bg-slate-50 p-3">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="min-w-0 wrap-break-word text-slate-600">
              Printing Charges · {fileName} · {pageCount} pages × {quantity} {quantity === 1 ? "set" : "sets"}
            </span>
            <b>₹{printCost.toFixed(2)}</b>
          </div>

          <div className="mt-2 flex items-center justify-between gap-2 text-xs">
            <span className="text-slate-600">
              Fulfilment fee
            </span>
            <b>{deliveryFee ? `₹${deliveryFee.toFixed(2)}` : "FREE"}</b>
          </div>

          {wrapper && (
            <div className="mt-2 flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-600">Protective wrapper</span>
              <b>₹{wrapperFee.toFixed(2)}</b>
            </div>
          )}

          <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-3">
            <div>
              <p className="text-xs font-bold">Total amount due</p>
              <p className="mt-1 text-[11px] text-slate-400">
                Estimated total · taxes subject to confirmation
              </p>
            </div>
            <p className="text-xl font-extrabold text-blue-950">
              ₹{total.toFixed(2)}
            </p>
          </div>
        </div> */}

        {/* Actions */}
        <div className="flex items-center justify-between p-5 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 items-center justify-center gap-1 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            <Minus size={12} />
            Back
          </button>

          <button
            type="button"
            disabled={!validAddress}
            onClick={confirmSelection}
            className="flex h-10 w-max items-center justify-center gap-2 rounded-lg bg-primary px-3 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Confirm & Pay
            <span className="rounded bg-white/15 px-1.5 py-0.5">
              ₹{total.toFixed(2)}
            </span>
          </button>
        </div>
      </section>
    </div>
  );
}
