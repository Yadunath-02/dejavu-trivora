// Server-only: encrypt connector API keys before they are stored (AES-256-GCM).
// The key comes from CONNECTOR_SECRET in .env.local, so the database alone can't reveal tokens.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";

function key() {
  const s = process.env.CONNECTOR_SECRET;
  if (!s || s.length < 16) throw new Error("Set CONNECTOR_SECRET (any long random text) in .env.local to save connector keys.");
  return createHash("sha256").update(s).digest();
}

export function encryptSecret(plain: string) {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return `v1.${iv.toString("base64url")}.${c.getAuthTag().toString("base64url")}.${enc.toString("base64url")}`;
}

export function decryptSecret(token: string) {
  const [v, iv, tag, data] = token.split(".");
  if (v !== "v1") throw new Error("Unknown key format");
  const d = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
}

export const maskKey = (k: string) => (k.length <= 10 ? "••••" : `${k.slice(0, 5)}••••${k.slice(-4)}`);
