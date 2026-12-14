export const KYC_COUNTRIES = [
  { code: "NG", name: "Nigeria", dialCode: "+234" },
  { code: "GH", name: "Ghana", dialCode: "+233" },
  { code: "KE", name: "Kenya", dialCode: "+254" },
  { code: "ZA", name: "South Africa", dialCode: "+27" },
  { code: "GB", name: "United Kingdom", dialCode: "+44" },
  { code: "US", name: "United States", dialCode: "+1" },
] as const;

export type KycCountryCode = (typeof KYC_COUNTRIES)[number]["code"];

export const MOCK_ID_TYPES = ["bvn", "nin", "passport", "drivers_license"] as const;
export type MockIdType = (typeof MOCK_ID_TYPES)[number];

export function isKycCountry(value: unknown): value is KycCountryCode {
  return typeof value === "string" && KYC_COUNTRIES.some((country) => country.code === value);
}

export function isMockIdType(value: unknown): value is MockIdType {
  return typeof value === "string" && (MOCK_ID_TYPES as readonly string[]).includes(value);
}

export function isValidMockId(value: string, type: MockIdType) {
  const normalized = value.replace(/[\s-]/g, "");
  if (type === "bvn" || type === "nin") return /^\d{11}$/.test(normalized);
  if (type === "passport") return /^[A-Z0-9]{6,12}$/i.test(normalized);
  return /^[A-Z0-9]{7,16}$/i.test(normalized);
}
