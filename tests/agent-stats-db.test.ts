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
import { GET as pending } from "../src/app/api/agent/pending/route";
import { POST as moderateRoute } from "../src/app/api/agent/moderate/route";
import { agentSigningPayload } from "../src/lib/agent-auth";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const signedPost = (url: string, body: string, signBody = body) => { const ts = String(Date.now()); return new Request(url, { method: "POST", body, headers: { "x-agent-ts": ts, "x-agent-sig": sign(null, Buffer.from(agentSigningPayload(ts, "POST", url, signBody)), privateKey).toString("base64") } }); };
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

test("tashrif manbalari kunlar bo'yicha (haftalik hisobot uchun)", async () => {
  await state.client.query(`INSERT INTO site_visitors (day, visitor, source, device) VALUES
    ((now() AT TIME ZONE 'Asia/Tashkent')::date, 'a1', 'olx', 'mobile'), ((now() AT TIME ZONE 'Asia/Tashkent')::date, 'a2', 'olx', 'mobile'),
    ((now() AT TIME ZONE 'Asia/Tashkent')::date - 3, 'a1', 'instagram', 'mobile'), ((now() AT TIME ZONE 'Asia/Tashkent')::date - 40, 'a3', 'olx', 'mobile')`);
  const j = await (await stats(signed("http://x/api/agent/stats"))).json();
  const days = j.days.map((d: any) => d.day);
  expect(j.visits.sourceDays).toEqual([{ day: days[26], key: "instagram", n: 1 }, { day: days[29], key: "olx", n: 2 }]);
  expect(JSON.stringify(j.visits)).not.toContain("a1");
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

test("tekshiruvdagi e'lon ro'yxati va Telegram'dan tasdiqlash/rad etish", async () => {
  const [u] = await state.db.select().from(schema.users).limit(1);
  const { rows: [l] } = await state.client.query(`INSERT INTO listings (slug, owner_id, poster_type, category, title, description, region_id, address, area_m2, price_amount_minor, currency, moderation_status, contact_phone)
    VALUES ('yangi-ofis', $1, 'owner', 'office', 'Yangi ofis', 'Metro yonidagi keng va yorug ofis xonasi', (SELECT id FROM regions LIMIT 1), 'Toshkent 1', 40, 40000, 'USD', 'pending', '+998901110000') RETURNING id`, [u.id]);
  const r = await pending(signed("http://x/api/agent/pending"));
  const j = await r.json();
  expect(j.items.map((x: any) => x.title)).toContain("Yangi ofis");
  expect(JSON.stringify(j)).not.toContain("998901110000");
  const url = "http://x/api/agent/moderate";
  const rej = JSON.stringify({ id: l.id, action: "reject", reason: "Rasm yo'q" });
  expect((await moderateRoute(signedPost(url, rej, JSON.stringify({ id: l.id, action: "approve" })))).status).toBe(401); // tana almashtirilgan
  expect((await moderateRoute(signedPost(url, JSON.stringify({ id: l.id, action: "reject" })))).status).toBe(422);
  const ok = await moderateRoute(signedPost(url, rej));
  expect(ok.status).toBe(200);
  const { rows: [after] } = await state.client.query(`SELECT moderation_status, rejection_reason FROM listings WHERE id = $1`, [l.id]);
  expect(after).toMatchObject({ moderation_status: "rejected", rejection_reason: "Rasm yo'q" });
  const { rows: n } = await state.client.query(`SELECT title FROM notifications WHERE user_id = $1`, [u.id]);
  expect(n.map((x: any) => x.title)).toContain("E'loningiz rad etildi");
});
