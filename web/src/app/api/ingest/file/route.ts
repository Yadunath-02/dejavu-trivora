import { NextResponse } from "next/server";
import { withUser, requireMember, fail } from "@/lib/server";
import { ingestMessages } from "@/lib/ingest";
import { parseFile } from "@/lib/fileParse";

// POST multipart: file, teamId, title?, project?, sourceType?
// Reads PDF, Word, PowerPoint, Excel, CSV, JSON, .txt and .md with rule-based parsers.
// Text formats become chunks; tables become one memory item per row, with sender and date
// taken from matching columns when the sheet has them.
export async function POST(req: Request) {
  const ctx = await withUser(req);
  if (ctx instanceof NextResponse) return ctx;
  try {
    const form = await req.formData();
    const file = form.get("file");
    const teamId = String(form.get("teamId") ?? "");
    const denied = await requireMember(ctx.db, teamId);
    if (denied) return denied;
    if (!(file instanceof File)) return fail("Choose a file first.", 400);
    if (file.size > 15 * 1024 * 1024) return fail("That file is over 15 MB. Split it or export a smaller part.", 400);

    const parsed = await parseFile(file.name, Buffer.from(await file.arrayBuffer()));
    const { data: prof } = await ctx.db.from("profiles").select("display_name").eq("id", ctx.user.id).single();
    const uploader = (prof?.display_name || ctx.user.email || "member").trim();
    const name = (String(form.get("title") ?? "").trim() || file.name).slice(0, 200);
    const now = new Date().toISOString();
    const result = await ingestMessages(
      ctx.db, teamId, "document", name,
      {
        project: String(form.get("project") ?? "") || null, sourceType: String(form.get("sourceType") ?? "") || null,
        fileType: parsed.fileType, fileName: file.name, chunks: parsed.items.length,
        rows: parsed.rows, pages: parsed.pages, slides: parsed.slides, sheets: parsed.sheets,
      },
      parsed.items.map((it) => ({
        sender: it.sender ?? uploader,
        sender_tag: it.sender && it.sender !== uploader ? "Other" : "Dev",
        sent_at: it.sentAt ?? now,
        subject: it.subject ? `${name} › ${it.subject}` : name,
        body: it.body.slice(0, 8000),
      })),
    );
    return NextResponse.json({ ...result, fileType: parsed.fileType, items: parsed.items.length, rows: parsed.rows, pages: parsed.pages, slides: parsed.slides });
  } catch (e) {
    return fail(e, e instanceof Error && /can't be read|Unsupported|no rows|no selectable|not valid JSON|No text found/.test(e.message) ? 400 : 500);
  }
}
