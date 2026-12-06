import { NextResponse } from "next/server";
import { withUser, requireMember, fail } from "@/lib/server";
import { ingestMessages } from "@/lib/ingest";
import { chunkText } from "@/lib/chunk";

// POST { teamId, title, text, project?, sourceType?, author? }
// A document (meeting notes, RFC, postmortem...) uploaded as a file or pasted.
// It is split into paragraph chunks; each chunk becomes a message in team memory.
export async function POST(req: Request) {
  const ctx = await withUser(req);
  if (ctx instanceof NextResponse) return ctx;
  try {
    const { teamId, title, text, project, sourceType = "notes", author } = await req.json();
    const denied = await requireMember(ctx.db, teamId);
    if (denied) return denied;
    const body = String(text ?? "");
    if (body.trim().length < 20) return fail("Add a bit more text (at least 20 characters).", 400);
    if (body.length > 2_000_000) return fail("That document is too large for the demo (max 2 MB).", 400);
    const { data: prof } = await ctx.db.from("profiles").select("display_name").eq("id", ctx.user.id).single();
    const who = (author || prof?.display_name || ctx.user.email || "member").trim();
    const name = (title || "Untitled document").trim();
    const now = new Date().toISOString();
    const chunks = chunkText(body);
    const result = await ingestMessages(
      ctx.db, teamId, "document", name, { project: project || null, sourceType, chunks: chunks.length },
      chunks.map((c, i) => ({
        sender: who, sender_tag: "Dev", sent_at: now, subject: `${name}${chunks.length > 1 ? ` (part ${i + 1})` : ""}`, body: c,
      })),
    );
    return NextResponse.json({ ...result, chunks: chunks.length });
  } catch (e) {
    return fail(e);
  }
}
