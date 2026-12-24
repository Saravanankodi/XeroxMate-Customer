"use client";

import { useState, useTransition } from "react";

import { saveAddressesAction, updateProfileAction } from "@/app/(site)/profile/actions";
import AddAddressForm from "@/components/forms/AddAddressForm";
import PayoutMethod from "@/components/forms/PayoutMethod";
import type { Customer, CustomerAddress, ProfileDraft } from "@/types/customer";

import PersonalDetails from "./PersonalDetails";
import ProfileHeader from "./ProfileHeader";
import SavedAddresses from "./SavedAddresses";

type Props = {
  initialCustomer: Customer;
  initialAddresses: CustomerAddress[];
};

export default function ProfileClient({
  initialCustomer,
  initialAddresses,
}: Props) {
  const [customer, setCustomer] = useState(initialCustomer);
  const [draft, setDraft] = useState<ProfileDraft>({
    name: initialCustomer.name,
    phone: initialCustomer.phone,
    upi: initialCustomer.upi,
  });
  const [addresses, setAddresses] = useState(initialAddresses);
  const [editingAddress, setEditingAddress] =
    useState<CustomerAddress | null>(null);
  const [addressError, setAddressError] = useState("");
  const [profileMessage, setProfileMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [pending, startTransition] = useTransition();

  function updateDraft(field: keyof ProfileDraft, value: string) {
    setDraft((current) => ({ ...current, [field]: value }));
    setProfileMessage(null);
  }

  function persistAddresses(next: CustomerAddress[]) {
    setAddresses(next);
    setAddressError("");

    startTransition(async () => {
      const result = await saveAddressesAction(next);

      if (result.ok) {
        setAddresses(result.data);
        return;
      }

      setAddressError(result.error);
    });
  }

  function startAddAddress() {
    setEditingAddress(null);

    document.getElementById("add-address")?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }

  function startEditAddress(address: CustomerAddress) {
    setEditingAddress(address);

    window.setTimeout(() => {
      document.getElementById("add-address")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 0);
  }

  function saveAddress(address: CustomerAddress) {
    const exists = addresses.some((item) => item.id === address.id);

    let next = exists
      ? addresses.map((item) => (item.id === address.id ? address : item))
      : [...addresses, address];

    if (address.isDefault) {
      next = next.map((item) => ({
        ...item,
        isDefault: item.id === address.id,
      }));
    } else if (!next.some((item) => item.isDefault)) {
      next = next.map((item, index) => ({
        ...item,
        isDefault: index === 0,
      }));
    }

    persistAddresses(next);
    setEditingAddress(null);
  }

  function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProfileMessage(null);

    startTransition(async () => {
      const result = await updateProfileAction(draft);

      if (result.ok) {
        setCustomer(result.data);
        setDraft({
          name: result.data.name,
          phone: result.data.phone,
          upi: result.data.upi,
        });
        setProfileMessage({ type: "success", text: "Profile changes saved." });
        return;
      }

      setProfileMessage({ type: "error", text: result.error });
    });
  }

  return (
    <div className="flex flex-1 flex-col bg-[#f8f8fd]">
      <main className="mx-auto w-full max-w-screen flex-1 p-4 sm:px-5 sm:pb-6 sm:pt-3 lg:px-8">
        <form onSubmit={saveProfile} className="space-y-5">
          <ProfileHeader addressCount={addresses.length} />

          {addressError && (
            <p
              role="alert"
              className="rounded-lg bg-rose-50 p-3 text-xs font-semibold text-rose-700"
            >
              {addressError}
            </p>
          )}

          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[0.82fr_1.18fr]">
            <div className="min-w-0 space-y-5">
              <PersonalDetails
                customer={customer}
                draft={draft}
                onChange={updateDraft}
              />
              <PayoutMethod
                upi={draft.upi}
                onChange={(value) => updateDraft("upi", value)}
              />
            </div>

            <div className="min-w-0 space-y-5">
              <SavedAddresses
                addresses={addresses}
                onAddressesChange={persistAddresses}
                onAddAddress={startAddAddress}
                onEditAddress={startEditAddress}
              />

              <AddAddressForm
                key={editingAddress?.id ?? "new"}
                addresses={addresses}
                editingAddress={editingAddress}
                onSave={saveAddress}
                onCancelEdit={() => setEditingAddress(null)}
              />
            </div>
          </div>

          {profileMessage && (
            <p
              role={profileMessage.type === "error" ? "alert" : "status"}
              className={`rounded-lg p-3 text-xs font-semibold ${
                profileMessage.type === "error"
                  ? "bg-rose-50 text-rose-700"
                  : "bg-emerald-50 text-emerald-700"
              }`}
            >
              {profileMessage.text}
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={pending}
              className="w-full rounded-xl bg-blue-900 px-6 py-3 text-base font-bold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
            >
              {pending ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
