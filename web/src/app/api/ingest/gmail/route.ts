import { NextResponse } from "next/server";
import { withUser, requireMember, fail } from "@/lib/server";
import { fetchGmail } from "@/lib/gmail";
import { tagSender } from "@/lib/senderTags";
import { ingestMessages } from "@/lib/ingest";

// POST { teamId, accessToken, query?, max? }
// Tag rules come from this member's saved Gmail connector (clientDomains, devDomains, clientNames, devNames).
export async function POST(req: Request) {
  const ctx = await withUser(req);
  if (ctx instanceof NextResponse) return ctx;
  try {
    const { teamId, accessToken, query = "newer_than:30d", max = 30 } = await req.json();
    const denied = await requireMember(ctx.db, teamId);
    if (denied) return denied;
    if (!teamId || !accessToken) return fail("teamId and a Gmail access token are required", 400);

    const { data: conn } = await ctx.db
      .from("connectors").select("id, config").eq("team_id", teamId).eq("user_id", ctx.user.id).eq("platform", "gmail").maybeSingle();
    const rules = (conn?.config ?? {}) as Record<string, string>;

    const mails = await fetchGmail(accessToken, query, max);
    if (!mails.length) return fail(`No emails matched "${query}"`, 400);

    const result = await ingestMessages(
      ctx.db, teamId, "gmail", `Gmail (${ctx.user.email}) · ${query}`, { query, by: ctx.user.email },
      mails.map((m) => ({
        sender: m.from,
        sender_tag: tagSender(m.from, rules),
        sent_at: m.sentAt,
        subject: m.subject,
        body: m.body,
        external_id: `gmail:${m.id}`,
      })),
    );
    if (conn) await ctx.db.from("connectors").update({ last_synced_at: new Date().toISOString(), status: "connected" }).eq("id", conn.id);
    return NextResponse.json(result);
  } catch (e) {
    return fail(e);
  }
}
