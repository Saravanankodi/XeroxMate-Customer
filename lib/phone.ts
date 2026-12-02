export function toTenDigitPhone(value: unknown) {
  if (typeof value !== "string") {
    return "";
  }

  const digits = value.replace(/\D/g, "");

  if (digits.length > 10 && digits.startsWith("91")) {
    return digits.slice(2).slice(0, 10);
  }

  return digits.length > 10 ? digits.slice(-10) : digits;
}
