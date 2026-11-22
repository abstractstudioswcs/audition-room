import "server-only";

import { createHash } from "node:crypto";

/** Same hash the database stores: sha256 of the token, as hex. */
export const tokenHash = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

/** Tokens are 64 hex characters. Anything else is rejected before touching the database. */
export const looksLikeToken = (t: unknown): t is string => typeof t === "string" && /^[0-9a-f]{64}$/.test(t);

/** The site's own address, for links in emails. */
export function siteOrigin(request: Request): string {
  const configured = process.env.APP_URL?.replace(/\/+$/, "");
  return configured || new URL(request.url).origin;
}

export const myLink = (origin: string, token: string) => `${origin}/me/${token}`;
