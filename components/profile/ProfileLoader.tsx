import { toTenDigitPhone } from "@/lib/phone";
import { requireUser } from "@/server/auth/session";
import { getCustomerData } from "@/server/customer/customer-service";

import ProfileClient from "./ProfileClient";

export async function ProfileLoader() {
  const user = await requireUser("/profile");
  const authUser = user as typeof user & { phone?: unknown };
  const { customer, addresses } = await getCustomerData(user.uid, {
    name: user.name,
    phone: toTenDigitPhone(user.phone_number ?? authUser.phone),
    email: user.email,
  });

  const profile = {
    ...customer,
    phone:
      customer.phone ||
      toTenDigitPhone(addresses.find((address) => address.contactNumber)?.contactNumber),
  };

  return (
    <ProfileClient initialCustomer={profile} initialAddresses={addresses} />
  );
}
