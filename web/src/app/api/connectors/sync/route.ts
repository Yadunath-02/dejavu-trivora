import { NextResponse } from "next/server";
import { withUser, requireMember, fail } from "@/lib/server";
import { decryptSecret } from "@/lib/crypto";
import { fetchProvider } from "@/lib/providers";
import { providerMeta } from "@/lib/providers/registry";
import { tagSender } from "@/lib/senderTags";
import { ingestMessages } from "@/lib/ingest";

// POST { teamId, provider } -> pull fresh items with this member's saved key into team memory
export async function POST(req: Request) {
  const ctx = await withUser(req);
  if (ctx instanceof NextResponse) return ctx;
  try {
    const { teamId, provider } = await req.json();
    const denied = await requireMember(ctx.db, teamId);
    if (denied) return denied;
    const meta = providerMeta(provider);
    const { data: conn } = await ctx.db.from("connectors").select("id, config")
      .eq("team_id", teamId).eq("user_id", ctx.user.id).eq("platform", provider).maybeSingle();
    const cfg = (conn?.config ?? {}) as Record<string, string>;
    if (!conn || (!cfg.secret && !meta?.keyOptional)) return fail(`${meta?.name ?? provider} isn't connected. Save a key first.`, 400);

    const records = await fetchProvider(provider, cfg.secret ? decryptSecret(cfg.secret) : "", cfg);
    if (!records.length) return fail(`Nothing found in ${meta?.name ?? provider} with these settings.`, 400);

    const result = await ingestMessages(
      ctx.db, teamId, provider, `${meta?.name ?? provider} sync · ${ctx.user.email ?? "member"}`,
      { provider, by: ctx.user.email, records: records.length },
      records.map((r) => ({
        sender: r.author, sender_tag: tagSender(r.author, cfg), sent_at: r.timestamp,
        subject: r.title, body: r.content, external_id: r.externalId, url: r.url,
      })),
    );
    // nothing new: drop the empty source row so the Sources list stays clean
    if (!result.imported && result.sourceId) await ctx.db.from("sources").delete().eq("id", result.sourceId);
    await ctx.db.from("connectors").update({ last_synced_at: new Date().toISOString(), status: "connected" }).eq("id", conn.id);
    return NextResponse.json(result);
  } catch (e) {
    return fail(e);
  }
}
