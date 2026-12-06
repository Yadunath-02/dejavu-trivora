import { NextResponse } from "next/server";
import { withUser, requireMember, fail } from "@/lib/server";
import { detectDecision } from "@/lib/rules";
import { rebuildTopics } from "@/lib/rebuild";
import { finishImport } from "@/lib/ingest";

// POST { teamId, text } -> a message typed straight into the unified Team Chat.
// It becomes team memory like any import (decision rules, topics, Echo Alerts).
export async function POST(req: Request) {
  const ctx = await withUser(req);
  if (ctx instanceof NextResponse) return ctx;
  try {
    const { teamId, text } = await req.json();
    const denied = await requireMember(ctx.db, teamId);
    if (denied) return denied;
    const body = String(text ?? "").trim().slice(0, 4000);
    if (!body) return fail("Empty message", 400);

    let { data: src } = await ctx.db.from("sources").select("id").eq("team_id", teamId).eq("kind", "echo").maybeSingle();
    if (!src) {
      const r = await ctx.db.from("sources").insert({ team_id: teamId, kind: "echo", name: "Echo team chat" }).select("id").single();
      if (r.error) throw r.error;
      src = r.data;
    }
    const { data: prof } = await ctx.db.from("profiles").select("display_name").eq("id", ctx.user.id).single();
    const rule = detectDecision(body);
    const ins = await ctx.db.from("messages").insert({
      team_id: teamId, source_id: src!.id, sender: prof?.display_name || ctx.user.email || "member",
      sender_tag: "Dev", sent_at: new Date().toISOString(), body, is_decision: Boolean(rule), decision_rule: rule,
    }).select("id").single();
    if (ins.error) throw ins.error;
    const { count } = await ctx.db.from("messages").select("id", { count: "exact", head: true }).eq("source_id", src!.id);
    await ctx.db.from("sources").update({ message_count: count ?? 0 }).eq("id", src!.id);
    const topics = await rebuildTopics(ctx.db, teamId);
    return NextResponse.json(await finishImport(ctx.db, teamId, src!.id, 1, rule ? 1 : 0, topics, [ins.data.id]));
  } catch (e) {
    return fail(e);
  }
}
