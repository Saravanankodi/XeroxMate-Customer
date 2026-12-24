"use client";

import { useState } from "react";
import { Check, Plus, RotateCcw } from "lucide-react";

import type { SavedAddress } from "../profile";

const emptyForm = {
  label: "Home",
  name: "",
  contactNumber: "",
  building: "",
  street: "",
  area: "",
  city: "Kumbakonam",
  pin: "",
  isDefault: false,
};

type AddressForm = typeof emptyForm;

type Props = {
  addresses: SavedAddress[];
  editingAddress: SavedAddress | null;
  onSave: (address: SavedAddress) => void;
  onCancelEdit: () => void;
};

function toForm(address: SavedAddress): AddressForm {
  return {
    label: address.label,
    name: address.name,
    contactNumber: address.contactNumber,
    building: address.building,
    street: address.street,
    area: address.area,
    city: address.city,
    pin: address.pin,
    isDefault: address.isDefault,
  };
}

export default function AddAddressForm({
  addresses,
  editingAddress,
  onSave,
  onCancelEdit,
}: Props) {
  const [form, setForm] = useState<AddressForm>(() =>
    editingAddress ? toForm(editingAddress) : emptyForm
  );
  const [message, setMessage] = useState("");

  function update(field: keyof AddressForm, value: string | boolean) {
    setForm((current) => ({ ...current, [field]: value }));
    setMessage("");
  }

  function addAddress() {
    if (!/^\d{10}$/.test(form.contactNumber.replace(/\D/g, ""))) {
      setMessage("Enter a valid 10-digit mobile number.");
      return;
    }

    if (!/^\d{6}$/.test(form.pin)) {
      setMessage("Enter a valid 6-digit postal PIN code.");
      return;
    }

    const address: SavedAddress = {
      ...form,
      contactNumber: form.contactNumber.replace(/\D/g, ""),
      id: editingAddress?.id ?? crypto.randomUUID(),
      createdAt: editingAddress?.createdAt ?? null,
      updatedAt: editingAddress?.updatedAt ?? null,
      isDefault:
        form.isDefault ||
        addresses.length === 0 ||
        (editingAddress?.isDefault ?? false),
    };

    onSave(address);
    setForm(emptyForm);
    setMessage("");
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
      event.preventDefault();
      addAddress();
    }
  }

  const inputClass =
    "mt-1.5 w-full rounded-lg sm:rounded-xl border border-slate-200 bg-white p-2 sm:px-3 sm:py-2.5 text-xs  sm:text-sm font-semibold text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-100";

  const labels = [
    { value: "Home", icon: "⌂" },
    { value: "Office", icon: "▣" },
    { value: "College / Lab", icon: "▤" },
    { value: "Hostel / PG", icon: "▥" },
  ];

  return (
    <section
      id="add-address"
      className="rounded-2xl border border-slate-200/70 bg-white p-4 shadow-sm sm:p-5"
    >
      <div className="flex items-center gap-3 border-b border-slate-100 pb-2 sm:pb-4">
        <span className="flex sm:h-10 sm:w-10 h-8 w-8 items-center justify-center rounded-sm sm:rounded-xl bg-blue-50 text-blue-900">
          <Plus className="w-4 h-4 sm:h-5 sm:w-5" />
        </span>

        <div>
          <h2 className="font-heading text-base font-bold text-slate-900">
            {editingAddress ? "Edit Address" : "Add a New Address"}
          </h2>
          <p className="mt-0.5 hidden sm:block text-[13px] leading-4 text-slate-500">
            Provide complete details to ensure accurate desk and room delivery.
          </p>
        </div>
      </div>

      <div className="mt-4 space-y-4" onKeyDown={handleKeyDown}>
        <fieldset>
          <legend className="text-xs font-bold uppercase tracking-[0.6px] text-slate-600">
            Address Label *
          </legend>

          <div className="mt-2 flex flex-wrap gap-2">
            {labels.map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => update("label", item.value)}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-bold transition ${
                  form.label === item.value
                    ? "border-blue-900 bg-blue-900 text-white"
                    : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                <span>{item.icon}</span>
                {item.value}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="address-name" className="text-xs font-bold uppercase tracking-[0.6px] text-slate-600">
              Receiver Full Name *
            </label>
            <input
              id="address-name"
              required
              value={form.name}
              onChange={(e) => update("name", e.target.value)}
              placeholder="Your full name"
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="address-phone" className="text-xs font-bold uppercase tracking-[0.6px] text-slate-600">
              Contact Phone Number *
            </label>
            <input
              id="address-phone"
              required
              type="tel"
              value={form.contactNumber}
              onChange={(e) => update("contactNumber", e.target.value)}
              placeholder="10-digit mobile number"
              className={inputClass}
            />
          </div>
        </div>

        <div>
          <label htmlFor="address-building" className="text-xs font-bold uppercase tracking-[0.6px] text-slate-600">
            House / Flat / Building  *
          </label>
          <input
            id="address-building"
            required
            value={form.building}
            onChange={(e) => update("building", e.target.value)}
            placeholder="e.g. Flat 302, Cauvery Heights / Dept of Mechanical"
            className={inputClass}
          />
        </div>

        <div>
          <label htmlFor="address-street" className="text-xs font-bold uppercase tracking-[0.6px] text-slate-600">
            Street / Landmark / Campus Gate *
          </label>
          <input
            id="address-street"
            required
            value={form.street}
            onChange={(e) => update("street", e.target.value)}
            placeholder="e.g. Near New Bus Stand, Cauvery River Road"
            className={inputClass}
          />
        </div>

        <div>
          <label htmlFor="address-area" className="text-xs font-bold uppercase tracking-[0.6px] text-slate-600">
            Area / Locality *
          </label>
          <input
            id="address-area"
            required
            value={form.area}
            onChange={(e) => update("area", e.target.value)}
            placeholder="e.g. Babarajapuram"
            className={inputClass}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="address-city" className="text-xs font-bold uppercase tracking-[0.6px] text-slate-600">
              City *
            </label>
            <input
              id="address-city"
              required
              value={form.city}
              onChange={(e) => update("city", e.target.value)}
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="address-pin" className="text-xs font-bold uppercase tracking-[0.6px] text-slate-600">
              PIN / Postal Code *
            </label>
            <input
              id="address-pin"
              required
              inputMode="numeric"
              maxLength={6}
              value={form.pin}
              onChange={(e) =>
                update("pin", e.target.value.replace(/\D/g, "").slice(0, 6))
              }
              placeholder="6-digit PIN code"
              className={inputClass}
            />
          </div>
        </div>

        <label className="flex cursor-pointer items-start gap-2 text-xs font-semibold leading-4 text-slate-600">
          <input
            type="checkbox"
            checked={form.isDefault}
            onChange={(e) => update("isDefault", e.target.checked)}
            className="mt-0.5 accent-blue-900"
          />
          Make this my default address for all campus deliveries
        </label>

        {message && (
          <p role="alert" className="rounded-lg bg-rose-50 p-2.5 text-xs text-rose-700">
            {message}
          </p>
        )}

        <div className="flex justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              setForm(emptyForm);
              setMessage("");
              onCancelEdit();
            }}
            className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50"
          >
            <RotateCcw size={12} />
            {editingAddress ? "Cancel" : "Clear"}
          </button>
          <button
            type="button"
            onClick={addAddress}
            className="flex items-center gap-2 rounded-xl bg-blue-900 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-blue-800"
          >
            <Check size={14} />
            {editingAddress ? "Update Address" : "Add Address"}
          </button>
        </div>
      </div>
    </section>
  );
}
