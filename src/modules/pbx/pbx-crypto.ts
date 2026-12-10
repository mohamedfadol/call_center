import { randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
function key() {
  const k = process.env.PBX_ENCRYPTION_KEY ?? "";
  if (!/^[a-f0-9]{64}$/i.test(k)) throw new Error("Invalid PBX encryption key");
  return Buffer.from(k, "hex");
}

export function encrypt(value: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(value, "utf8"), c.final()]);
  return [
    "v1",
    iv.toString("hex"),
    c.getAuthTag().toString("hex"),
    data.toString("hex"),
  ].join(":");
}

export function decrypt(value: string) {
  const [v, iv, tag, data] = value.split(":");
  if (v !== "v1" || !iv || !tag || !data)
    throw new Error("Invalid encrypted credential");
  const c = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "hex"));
  c.setAuthTag(Buffer.from(tag, "hex"));
  return Buffer.concat([
    c.update(Buffer.from(data, "hex")),
    c.final(),
  ]).toString("utf8");
}
