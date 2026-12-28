import { randomBytes } from "node:crypto";

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function randomHex(bytes = 16): string {
  return randomBytes(bytes).toString("hex");
}

export function newId(prefix: string): string {
  // Short, URL-safe, sortable-ish ids: pl_3f9a1c2b7d4e...
  return `${prefix}_${randomBytes(9).toString("hex")}`;
}
