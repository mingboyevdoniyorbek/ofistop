import { NextResponse } from "next/server";
import { verifyAgentRequest } from "@/lib/agent-auth";
import { agentPending } from "@/lib/agent-stats";

export const dynamic = "force-dynamic";

/** Tekshiruvni kutayotgan e'lonlar (Jarvis Telegram'da ✅/❌ bilan ko'rsatadi). */
export async function GET(req: Request) {
  if (!verifyAgentRequest(req)) return NextResponse.json({ ok: false }, { status: 401 });
  try { return NextResponse.json({ items: await agentPending() }, { headers: { "cache-control": "no-store" } }); }
  catch (e) { console.error("[agent/pending]", (e as Error).message); return NextResponse.json({ ok: false }, { status: 500 }); }
}
