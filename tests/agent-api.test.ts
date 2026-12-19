import { describe, expect, it } from "vitest";
import { generateKeyPairSync, sign } from "crypto";
import { agentPublicKey, agentSigningPayload, verifyAgentRequest } from "@/lib/agent-auth";
import { toCsv } from "@/lib/agent-stats";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const rawPub = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64");

function signed(url: string, ts = Date.now(), key = privateKey, method = "GET") {
  const sig = sign(null, Buffer.from(agentSigningPayload(String(ts), method, url)), key).toString("base64");
  return new Request(url, { method, headers: { "x-agent-ts": String(ts), "x-agent-sig": sig } });
}

describe("agent API imzosi", () => {
  const key = agentPublicKey(rawPub);
  it("ochiq kalit base64 dan o'qiladi, noto'g'risi rad", () => {
    expect(key).not.toBeNull();
    expect(agentPublicKey("")).toBeNull();
    expect(agentPublicKey("abc")).toBeNull();
  });
  it("to'g'ri imzo o'tadi", () => {
    expect(verifyAgentRequest(signed("https://ofistop.uz/api/agent/stats?x=1"), key)).toBe(true);
  });
  it("imzosiz, eskirgan, boshqa yo'l yoki boshqa kalit rad etiladi", () => {
    expect(verifyAgentRequest(new Request("https://ofistop.uz/api/agent/stats"), key)).toBe(false);
    expect(verifyAgentRequest(signed("https://ofistop.uz/api/agent/stats", Date.now() - 10 * 60_000), key)).toBe(false);
    const r = signed("https://ofistop.uz/api/agent/stats");
    const moved = new Request("https://ofistop.uz/api/agent/dataset", { headers: r.headers });
    expect(verifyAgentRequest(moved, key)).toBe(false);
    const other = generateKeyPairSync("ed25519").privateKey;
    expect(verifyAgentRequest(signed("https://ofistop.uz/api/agent/stats", Date.now(), other), key)).toBe(false);
    expect(verifyAgentRequest(signed("https://ofistop.uz/api/agent/stats"), null)).toBe(false);
  });
  it("host imzoga kirmaydi (www/vercel manzili farq qilmaydi)", () => {
    const r = signed("https://ofistop.uz/api/agent/stats");
    expect(verifyAgentRequest(new Request("https://ofistop.vercel.app/api/agent/stats", { headers: r.headers }), key)).toBe(true);
  });
});

describe("CSV", () => {
  it("vergul, qo'shtirnoq va sana to'g'ri", () => {
    expect(toCsv([{ a: 'x,"y"', b: null, c: new Date("2026-12-01T10:00:00Z") }])).toBe('a,b,c\n"x,""y""",,2026-12-01\n');
    expect(toCsv([])).toBe("");
  });
});
