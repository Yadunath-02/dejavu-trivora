import { NextResponse } from "next/server";
import { withUser, requireMember, fail } from "@/lib/server";

// POST { teamId, provider } -> forget this member's saved key (imported messages stay)
export async function POST(req: Request) {
  const ctx = await withUser(req);
  if (ctx instanceof NextResponse) return ctx;
  try {
    const { teamId, provider } = await req.json();
    const denied = await requireMember(ctx.db, teamId);
    if (denied) return denied;
    const { data } = await ctx.db.from("connectors").select("id, config")
      .eq("team_id", teamId).eq("user_id", ctx.user.id).eq("platform", provider).maybeSingle();
    if (data) {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { secret, masked, connected_at, ...rest } = (data.config ?? {}) as Record<string, unknown>;
      const { error } = await ctx.db.from("connectors").update({ config: rest, status: "disconnected" }).eq("id", data.id);
      if (error) throw error;
    }
    return NextResponse.json({ provider, status: "disconnected" });
  } catch (e) {
    return fail(e);
  }
}
