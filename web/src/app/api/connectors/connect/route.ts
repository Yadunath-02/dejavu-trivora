import { NextResponse } from "next/server";
import { withUser, requireMember, fail } from "@/lib/server";
import { encryptSecret, maskKey } from "@/lib/crypto";
import { providerMeta } from "@/lib/providers/registry";

// POST { teamId, provider, key, settings } -> save this member's key (encrypted) and settings
export async function POST(req: Request) {
  const ctx = await withUser(req);
  if (ctx instanceof NextResponse) return ctx;
  try {
    const { teamId, provider, key, settings = {} } = await req.json();
    const denied = await requireMember(ctx.db, teamId);
    if (denied) return denied;
    const meta = providerMeta(provider);
    if (!meta?.live) return fail(`${meta?.name ?? provider} isn't built yet`, 400);

    const { data: existing } = await ctx.db.from("connectors").select("config")
      .eq("team_id", teamId).eq("user_id", ctx.user.id).eq("platform", provider).maybeSingle();
    const config: Record<string, unknown> = { ...(existing?.config ?? {}), ...settings };

    const k = String(key ?? "").trim();
    if (k) {
      // rule-based sanity check so a wrong paste fails here, not at sync time
      if (meta.keyPrefixes && !meta.keyPrefixes.some((p) => k.startsWith(p))) {
        return fail(`That doesn't look like a ${meta.name} ${meta.keyLabel?.toLowerCase()} (expected it to start with ${meta.keyPrefixes.join(" or ")}).`, 400);
      }
      config.secret = encryptSecret(k);
      config.masked = maskKey(k);
      config.connected_at = new Date().toISOString();
    }
    if (!config.secret && meta.keyOptional) {
      config.masked = "No token (public only)";
      config.connected_at ??= new Date().toISOString();
    }
    if (!config.secret && !meta.keyOptional) return fail(`Paste your ${meta.keyLabel?.toLowerCase() ?? "key"} first`, 400);
    if (provider === "github") {
      config.repo = String(config.repo ?? "").trim().replace(/^https:\/\/github\.com\//, "").replace(/\.git$|\/$/g, "");
      if (!/^[\w.-]+\/[\w.-]+$/.test(String(config.repo))) return fail("Set the repository as owner/repo, for example vercel/next.js.", 400);
    }
    if (provider === "slack" && !String(config.channels ?? "").trim()) return fail("Add at least one channel ID.", 400);

    const { error } = await ctx.db.from("connectors").upsert(
      { team_id: teamId, platform: provider, config, status: "connected" },
      { onConflict: "team_id,user_id,platform" },
    );
    if (error) throw error;
    return NextResponse.json({ provider, masked: config.masked, status: "connected" });
  } catch (e) {
    return fail(e);
  }
}
