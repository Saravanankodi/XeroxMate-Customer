"use client";

import { Check, Wallet } from "lucide-react";

type Props = {
  upi: string;
  onChange: (value: string) => void;
};

export default function PayoutMethod({ upi, onChange }: Props) {
  return (
    <section className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-800">
          <Wallet size={19} />
        </span>
        <div>
          <h2 className="font-heading text-base font-bold text-slate-900">
            Payout &amp; Refund Method
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Destination for failed page refunds and campus balance returns.
          </p>
        </div>
      </div>

      <div className="mt-4 space-y-2.5">
        <div className="block rounded-xl border border-blue-900 bg-blue-50/40 p-3 ring-1 ring-blue-900">
          <div className="flex items-start gap-2.5">
            <input
              type="radio"
              name="payout-method"
              checked
              readOnly
              className="mt-1 accent-blue-900"
            />

            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-800">
                Instant UPI Transfer
                <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-blue-900">
                  DEFAULT
                </span>
              </span>
              <span className="mt-1 block text-xs text-slate-500">
                Google Pay, PhonePe, Paytm, BHIM
              </span>
            </span>

            <Wallet size={16} className="text-blue-600" />
          </div>

          <div className="mt-3 border-t border-slate-200 pt-3">
            <label htmlFor="payout-upi" className="text-[11px] font-bold uppercase tracking-[0.55px] text-slate-600">
              Registered VPA / UPI ID
            </label>

            <div className="mt-1.5 flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-2.5">
              <input
                id="payout-upi"
                value={upi}
                onChange={(event) => onChange(event.target.value)}
                className="min-w-0 flex-1 py-3 text-xs font-semibold outline-none"
                placeholder="name@bank"
              />
              <span className="flex items-center gap-1 text-xs font-medium text-emerald-700">
                <Check size={11} /> Live
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
