import { NextResponse } from "next/server";
import { verifyAgentRequest } from "@/lib/agent-auth";
import { agentDataset, toCsv } from "@/lib/agent-stats";

export const dynamic = "force-dynamic";

/** Anonim e'lonlar jadvali (CSV) — data analitika mashqlari uchun. Imzo bilan. */
export async function GET(req: Request) {
  if (!verifyAgentRequest(req)) return NextResponse.json({ ok: false }, { status: 401 });
  try { return new NextResponse(toCsv(await agentDataset()), { headers: { "content-type": "text/csv; charset=utf-8", "cache-control": "no-store" } }); }
  catch (e) { console.error("[agent/dataset]", (e as Error).message); return NextResponse.json({ ok: false }, { status: 500 }); }
}
