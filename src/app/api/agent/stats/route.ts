import { NextResponse } from "next/server";
import { verifyAgentRequest } from "@/lib/agent-auth";
import { agentStats } from "@/lib/agent-stats";

export const dynamic = "force-dynamic";

/** Jarvis agentlari uchun sayt statistikasi (faqat o'qish, Ed25519 imzo bilan). */
export async function GET(req: Request) {
  if (!verifyAgentRequest(req)) return NextResponse.json({ ok: false }, { status: 401 });
  try { return NextResponse.json(await agentStats(), { headers: { "cache-control": "no-store" } }); }
  catch (e) { console.error("[agent/stats]", (e as Error).message); return NextResponse.json({ ok: false }, { status: 500 }); }
}
