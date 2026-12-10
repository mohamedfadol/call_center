export function normalizeSaudiDid(input: string): string {
  if (typeof input !== "string") throw new Error("DID must be a string");
  let value = input.trim();
  if (!value) throw new Error("DID is empty");
  if (/^sips?:/i.test(value)) {
    value = value.replace(/^sips?:/i, "").split("@", 1)[0];
    value = value.split(";", 1)[0].split("?", 1)[0];
  } else if (/^tel:/i.test(value)) {
    value = value.slice(4).split(";", 1)[0];
  }
  if (!/^\+?[0-9\s().-]+$/.test(value))
    throw new Error("Invalid DID characters");
  const clean = value.replace(/[\s().-]/g, "");
  let national: string;
  if (clean.startsWith("+966")) national = clean.slice(4);
  else if (clean.startsWith("00966")) national = clean.slice(5);
  else if (clean.startsWith("966")) national = clean.slice(3);
  else if (clean.startsWith("0")) national = clean.slice(1);
  else national = clean;
  if (!/^1[0-9]{8}$/.test(national)) {
    throw new Error("Unsupported Saudi DID; expected a Riyadh landline number");
  }
  return `+966${national}`;
}

export function saudiDidVariants(input: string): string[] {
  const canonical = normalizeSaudiDid(input);
  const countryDigits = canonical.slice(1);
  const national = countryDigits.slice(3);
  return [
    canonical,
    countryDigits,
    `00${countryDigits}`,
    `0${national}`,
    national,
  ];
}

export function sameSaudiDid(a: string, b: string): boolean {
  try {
    return normalizeSaudiDid(a) === normalizeSaudiDid(b);
  } catch {
    return false;
  }
}
