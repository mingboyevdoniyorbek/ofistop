import { beforeAll, afterAll, test, expect, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { generateKeyPairSync, sign } from "crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import * as schema from "../src/db/schema";
const state = vi.hoisted(() => ({ db: null as any, client: null as any }));
vi.mock("../src/db/client", async () => ({ db: () => state.db, queryClient: () => state.client, getPool: () => ({ query: (q: string, p?: unknown[]) => state.client.query(q, p) }), schema: await import("../src/db/schema") }));
import { bootstrap } from "../src/db/bootstrap";
import { GET as stats } from "../src/app/api/agent/stats/route";
import { GET as dataset } from "../src/app/api/agent/dataset/route";
import { agentSigningPayload } from "../src/lib/agent-auth";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const signed = (url: string) => { const ts = String(Date.now()); return new Request(url, { headers: { "x-agent-ts": ts, "x-agent-sig": sign(null, Buffer.from(agentSigningPayload(ts, "GET", url)), privateKey).toString("base64") } }); };

beforeAll(async () => {
  state.client = new PGlite(); state.db = drizzle(state.client, { schema });
  for (const f of readdirSync("drizzle").filter((x) => x.endsWith(".sql")).sort()) await state.client.exec(readFileSync(`drizzle/${f}`, "utf8"));
  process.env.SESSION_SECRET = "agent-stats-test-secret-1234567890abcdef";
  process.env.OFISTOP_AGENT_PUBKEY = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64");
  await bootstrap();
  const [u] = await state.db.insert(schema.users).values({ phone: "+998901110000" }).returning();
  await state.client.query(`INSERT INTO listings (slug, owner_id, poster_type, category, title, region_id, area_m2, price_amount_minor, currency, moderation_status, availability_status, expires_at, published_at, contact_phone)
    VALUES ('yorug-ofis', $1, 'owner', 'office', 'Yorug ofis', (SELECT id FROM regions LIMIT 1), 50, 50000, 'USD', 'approved', 'available', now() + interval '30 days', now(), '+998901110000')`, [u.id]);
}, 60000);
afterAll(async () => { await state.client.close(); });

test("imzosiz 401, imzo bilan statistika (shaxsiy ma'lumotsiz)", async () => {
  expect((await stats(new Request("http://x/api/agent/stats"))).status).toBe(401);
  const r = await stats(signed("http://x/api/agent/stats"));
  expect(r.status).toBe(200);
  const j = await r.json();
  expect(j.totals.activeListings).toBe(1);
  expect(j.days).toHaveLength(30);
  expect(j.latestListings[0]).toMatchObject({ title: "Yorug ofis", price: 500, currency: "USD", areaM2: 50 });
  expect(j.latestListings[0].url).toMatch(/\/joylar\/yorug-ofis$/);
  expect(JSON.stringify(j)).not.toContain("998901110000");
});

test("anonim dataset CSV", async () => {
  const r = await dataset(signed("http://x/api/agent/dataset"));
  expect(r.status).toBe(200);
  const csv = await r.text();
  expect(csv.split("\n")[0]).toContain("area_m2");
  expect(csv).toContain("office");
  expect(csv).not.toContain("998901110000");
  expect(csv).not.toContain("Yorug ofis");
});
