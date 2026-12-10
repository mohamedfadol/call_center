import { AppError } from "../../../middleware/app-error";
export function validateCustomValue(
  field: { kind: string; label: string; required: boolean; options: unknown },
  value: unknown,
): string | number | boolean | string[] | null {
  const fail = () => {
    throw new AppError(`Invalid value for ${field.label}`, 422);
  };
  if (
    value === null ||
    value === "" ||
    value === undefined ||
    (Array.isArray(value) && !value.length)
  ) {
    if (field.required) fail();
    return null;
  }
  const options = Array.isArray(field.options) ? field.options : [];
  switch (field.kind) {
    case "TEXT":
      if (typeof value === "string" && value.trim() && value.length <= 1000)
        return value.trim();
      break;
    case "NUMBER":
      if (typeof value === "number" && Number.isFinite(value)) return value;
      break;
    case "BOOLEAN":
      if (typeof value === "boolean") return value;
      break;
    case "DATE":
      if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
        const d = new Date(value + "T00:00:00Z");
        if (
          Number.isFinite(d.getTime()) &&
          d.toISOString().slice(0, 10) === value
        )
          return value;
      }
      break;
    case "SELECT":
      if (typeof value === "string" && options.includes(value)) return value;
      break;
    case "MULTISELECT":
      if (
        Array.isArray(value) &&
        value.every((v) => typeof v === "string" && options.includes(v)) &&
        new Set(value).size === value.length
      )
        return value;
      break;
  }
  return fail() as never;
}
