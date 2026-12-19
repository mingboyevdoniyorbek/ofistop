import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db, schema as s, queryClient } from "@/db/client";
import { verifyAgentRequest } from "@/lib/agent-auth";
import { moderate } from "@/lib/moderation";
import { notify } from "@/lib/staff";
import { isUuid, ttlDays } from "@/lib/guard";

export const dynamic = "force-dynamic";

const body = z.object({ id: z.string(), action: z.enum(["approve", "reject"]), reason: z.string().max(1000).optional(), expectedUpdatedAt: z.string().optional() });

/**
 * Egasi Telegram'da (Jarvis orqali) ✅/❌ bosganda: admin panel bilan bir xil moderatsiya (tekshiruvlar, kanalga post, egasiga bildirishnoma).
 * Imzo so'rov tanasini ham qamraydi. Amal birinchi admin nomidan audit jurnaliga yoziladi.
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > 5000 || !verifyAgentRequest(req, undefined, undefined, raw)) return NextResponse.json({ ok: false }, { status: 401 });
  const b = body.safeParse((() => { try { return JSON.parse(raw); } catch { return null; } })());
  if (!b.success || !isUuid(b.data.id)) return NextResponse.json({ ok: false, sabab: "So'rov noto'g'ri" }, { status: 400 });
  if (b.data.action === "reject" && !b.data.reason?.trim()) return NextResponse.json({ ok: false, sabab: "Rad etish sababi kerak" }, { status: 422 });
  try {
    const { rows: [admin] } = await queryClient().query(`SELECT id FROM users WHERE role = 'admin' AND NOT is_blocked ORDER BY created_at LIMIT 1`);
    const actor = { id: (admin as { id?: string } | undefined)?.id ?? null, role: "admin" as const };
    const [l] = await db().select({ ownerId: s.listings.ownerId, slug: s.listings.slug }).from(s.listings).where(eq(s.listings.id, b.data.id)).limit(1);
    if (!l) return NextResponse.json({ ok: false, sabab: "E'lon topilmadi" }, { status: 404 });
    const r = await moderate(b.data.id, actor as { id: string; role: "admin" }, b.data.action, b.data.reason, await ttlDays(), b.data.expectedUpdatedAt);
    if (!r.ok) return NextResponse.json({ ok: false, sabab: r.error }, { status: 409 });
    await notify(l.ownerId, b.data.action === "approve" ? "E'loningiz tasdiqlandi" : "E'loningiz rad etildi",
      b.data.action === "reject" ? b.data.reason!.trim() : null, b.data.action === "approve" ? `/joylar/${b.data.id}-${l.slug ?? "x"}` : `/kabinet/elon/${b.data.id}`);
    return NextResponse.json({ ok: true, to: r.to });
  } catch (e) { console.error("[agent/moderate]", (e as Error).message); return NextResponse.json({ ok: false }, { status: 500 }); }
}
