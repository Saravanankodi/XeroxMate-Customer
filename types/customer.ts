export type Customer = {
  id: string;
  name: string;
  phone: string;
  email: string;
  upi: string;
  createdAt: string | null;
  updatedAt: string | null;
};

export type ProfileDraft = Pick<Customer, "name" | "phone" | "upi">;

export type CustomerAddress = {
  id: string;
  label: string;
  name: string;
  contactNumber: string;
  building: string;
  street: string;
  area: string;
  city: string;
  pin: string;
  isDefault: boolean;
  createdAt: string | null;
  updatedAt: string | null;
};

export type CustomerAddressInput = Omit<
  CustomerAddress,
  "createdAt" | "updatedAt"
>;

export type CustomerNotification = {
  id: string;
  type?: string;
  title: string;
  message: string;
  orderId?: string | null;
  orderCode?: string | null;
  deepLink?: string | null;
  read: boolean;
  createdAt: string | null;
};

export type ProfileActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };
