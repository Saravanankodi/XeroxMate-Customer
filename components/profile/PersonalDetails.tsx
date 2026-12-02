"use client";

import { CheckCircle2, UserRound } from "lucide-react";

import type { Customer, ProfileDraft } from "@/types/customer";

type Props = {
  customer: Customer;
  draft: ProfileDraft;
  onChange: (field: keyof ProfileDraft, value: string) => void;
};

export default function PersonalDetails({ customer, draft, onChange }: Props) {
  const fieldClass =
    "mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-semibold text-black outline-none transition placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100";

  return (
    <section className="sm:rounded-2xl rounded-lg border border-slate-200/70 bg-white p-2 shadow-sm sm:p-5">
      <div className="flex items-center gap-3 border-b border-slate-100 pb-2 sm:pb-4">
        <span className="flex sm:h-10 sm:w-10 h-8 w-8 items-center justify-center rounded-sm sm:rounded-xl bg-blue-50 text-black">
          <UserRound className="w-4 h-4 sm:h-5 sm:w-5" />
        </span>
        <div>
          <h2 className="font-heading text-base font-bold text-black">
            Personal Details
          </h2>
          <p className="mt-0.5 hidden sm:block text-xs text-slate-500">
            Used for print pickup OTPs and delivery notifications.
          </p>
        </div>
      </div>

      <div className="mt-4 space-y-3">
        <div>
          <label htmlFor="profile-name" className="text-xs font-bold uppercase tracking-[0.6px] text-slate-600">
            Full Name
          </label>
          <input
            id="profile-name"
            required
            value={draft.name}
            onChange={(event) => onChange("name", event.target.value)}
            className={fieldClass}
          />
        </div>

        <div>
          <label htmlFor="profile-phone" className="text-xs font-bold uppercase tracking-[0.6px] text-slate-600">
            Phone Number
          </label>
          <div className="mt-1.5 flex overflow-hidden rounded-xl border border-slate-200 focus-within:border-blue-500">
            <span className="flex items-center border-r border-slate-200 bg-slate-50 px-2 text-xs font-semibold text-slate-600">
              🇮🇳 +91
            </span>
            <input
              id="profile-phone"
              type="tel"
              required
              inputMode="numeric"
              maxLength={10}
              value={draft.phone}
              onChange={(event) =>
                onChange("phone", event.target.value.replace(/\D/g, "").slice(0, 10))
              }
              className="min-w-0 flex-1 bg-white px-3 py-2.5 text-sm font-semibold text-black outline-none"
            />
          </div>
          <p className="mt-1 text-[11px] leading-4 text-slate-400">
            WhatsApp and SMS alerts will be sent to this number.
          </p>
        </div>

        <div>
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="profile-email" className="text-xs font-bold uppercase tracking-[0.6px] text-slate-600">
              Email Address
            </label>
            <span className="flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-700">
              <CheckCircle2 size={11} /> Verified
            </span>
          </div>
          <input
            id="profile-email"
            type="email"
            required
            readOnly
            value={customer.email}
            className={`${fieldClass} bg-slate-50 text-slate-500`}
          />
          <p className="mt-1 text-[11px] leading-4 text-slate-400">
            Email is managed by your sign-in account.
          </p>
        </div>
      </div>
    </section>
  );
}
