import { createHash, createPublicKey, verify, type KeyObject } from "crypto";

/**
 * Jarvis agentlari uchun faqat o'qiydigan API kaliti.
 * Saytda MAXFIY narsa saqlanmaydi: OFISTOP_AGENT_PUBKEY — Jarvis serverining OCHIQ Ed25519 kaliti (base64, 32 bayt).
 * Jarvis har so'rovni o'z yopiq kaliti bilan imzolaydi: `${ts}\n${METHOD}\n${path+query}` (+ `\n${sha256(body)}` POST'da).
 * Imzo 5 daqiqa amal qiladi (eski so'rovni qayta yuborib bo'lmaydi).
 */
const MAX_SKEW_MS = 5 * 60_000;
const SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

export function agentPublicKey(raw = process.env.OFISTOP_AGENT_PUBKEY): KeyObject | null {
  const b = Buffer.from(String(raw ?? "").trim(), "base64");
  if (b.length !== 32) return null;
  try { return createPublicKey({ key: Buffer.concat([SPKI_PREFIX, b]), format: "der", type: "spki" }); } catch { return null; }
}

export function agentSigningPayload(ts: string, method: string, url: string, body?: string) {
  const u = new URL(url);
  const base = `${ts}\n${method.toUpperCase()}\n${u.pathname}${u.search}`;
  return body === undefined ? base : `${base}\n${createHash("sha256").update(body).digest("hex")}`;
}

/** true bo'lsa so'rov Jarvis'dan. key berilmasa env'dagi ochiq kalit ishlatiladi. */
export function verifyAgentRequest(req: Request, key: KeyObject | null = agentPublicKey(), now = Date.now(), body?: string) {
  if (!key) return false;
  const ts = req.headers.get("x-agent-ts") ?? "", sig = req.headers.get("x-agent-sig") ?? "";
  if (!/^\d{10,16}$/.test(ts) || !sig) return false;
  if (Math.abs(now - Number(ts)) > MAX_SKEW_MS) return false;
  try { return verify(null, Buffer.from(agentSigningPayload(ts, req.method, req.url, body)), key, Buffer.from(sig, "base64")); } catch { return false; }
}
