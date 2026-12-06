import { NextResponse } from "next/server";
import { withUser, requireMember, fail } from "@/lib/server";
import { rebuildTopics } from "@/lib/rebuild";

// POST { teamId } -> re-run rule-based topic tagging (after editing keywords)
export async function POST(req: Request) {
  const ctx = await withUser(req);
  if (ctx instanceof NextResponse) return ctx;
  try {
    const { teamId } = await req.json();
    const denied = await requireMember(ctx.db, teamId);
    if (denied) return denied;
    return NextResponse.json(await rebuildTopics(ctx.db, teamId));
  } catch (e) {
    return fail(e);
  }
}
