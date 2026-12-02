"use server";

import { revalidatePath } from "next/cache";

import { requireUser } from "@/server/auth/session";
import {
  saveAddresses,
  updateCustomerProfile,
} from "@/server/customer/customer-service";
import type {
  CustomerAddressInput,
  ProfileActionResult,
} from "@/types/customer";

type ProfilePatch = {
  name?: string;
  phone?: string;
  upi?: string;
};

function clean(value: string) {
  return value.trim();
}

function cleanAddress(
  address: CustomerAddressInput
): CustomerAddressInput | null {
  const id = clean(address.id);
  const label = clean(address.label);
  const name = clean(address.name);
  const contactNumber = clean(address.contactNumber).replace(/\D/g, "");
  const building = clean(address.building);
  const street = clean(address.street);
  const area = clean(address.area);
  const city = clean(address.city);
  const pin = clean(address.pin);

  if (
    !/^[A-Za-z0-9_-]{1,128}$/.test(id) ||
    !label ||
    label.length > 40 ||
    !name ||
    name.length > 120 ||
    !/^\d{10}$/.test(contactNumber) ||
    !building ||
    building.length > 240 ||
    !street ||
    street.length > 240 ||
    !area ||
    area.length > 120 ||
    !city ||
    city.length > 120 ||
    !/^\d{6}$/.test(pin)
  ) {
    return null;
  }

  return {
    id,
    label,
    name,
    contactNumber,
    building,
    street,
    area,
    city,
    pin,
    isDefault: Boolean(address.isDefault),
  };
}

export async function updateProfileAction(
  patch: ProfilePatch
): Promise<ProfileActionResult<Awaited<ReturnType<typeof updateCustomerProfile>>>> {
  const user = await requireUser();
  const nextPatch: ProfilePatch = {};

  if (typeof patch.name === "string") {
    const name = clean(patch.name);

    if (name.length < 2 || name.length > 120) {
      return {
        ok: false,
        error: "Enter a name between 2 and 120 characters.",
      };
    }

    nextPatch.name = name;
  }

  if (typeof patch.phone === "string") {
    const phone = clean(patch.phone).replace(/\D/g, "");

    if (!/^\d{10}$/.test(phone)) {
      return {
        ok: false,
        error: "Enter a valid 10-digit mobile number.",
      };
    }

    nextPatch.phone = phone;
  }

  if (typeof patch.upi === "string") {
    const upi = clean(patch.upi);

    if (upi && !/^[\w.-]+@[\w.-]+$/.test(upi)) {
      return {
        ok: false,
        error: "Enter a valid UPI ID, such as name@bank.",
      };
    }

    nextPatch.upi = upi;
  }

  if (Object.keys(nextPatch).length === 0) {
    return { ok: false, error: "No profile changes were provided." };
  }

  try {
    const customer = await updateCustomerProfile(user.uid, nextPatch);
    revalidatePath("/profile");

    return { ok: true, data: customer };
  } catch {
    return {
      ok: false,
      error: "Unable to save your profile. Please try again.",
    };
  }
}

export async function saveAddressesAction(
  addresses: CustomerAddressInput[]
): Promise<ProfileActionResult<Awaited<ReturnType<typeof saveAddresses>>>> {
  const user = await requireUser();

  if (addresses.length > 20) {
    return {
      ok: false,
      error: "You can save up to 20 addresses.",
    };
  }

  const cleaned = addresses.map(cleanAddress);

  if (cleaned.some((address) => !address)) {
    return {
      ok: false,
      error: "Check the address fields and try again.",
    };
  }

  const ids = new Set(cleaned.map((address) => address?.id));

  if (ids.size !== cleaned.length) {
    return {
      ok: false,
      error: "Address identifiers must be unique.",
    };
  }

  try {
    const saved = await saveAddresses(
      user.uid,
      cleaned as CustomerAddressInput[]
    );
    revalidatePath("/profile");

    return { ok: true, data: saved };
  } catch {
    return {
      ok: false,
      error: "Unable to save your addresses. Please try again.",
    };
  }
}
