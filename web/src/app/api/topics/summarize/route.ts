import { NextResponse } from "next/server";
import { withUser, requireMember, fail } from "@/lib/server";
import { summarizeTopic } from "@/lib/summarize";

// POST { teamId, topicId } -> summary of one topic (Gemini; rule-based fallback without a key)
export async function POST(req: Request) {
  const ctx = await withUser(req);
  if (ctx instanceof NextResponse) return ctx;
  try {
    const { teamId, topicId } = await req.json();
    const denied = await requireMember(ctx.db, teamId);
    if (denied) return denied;
    const summary = await summarizeTopic(ctx.db, teamId, topicId);
    return NextResponse.json(summary);
  } catch (e) {
    return fail(e);
  }
}

