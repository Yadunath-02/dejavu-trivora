import { NextResponse } from "next/server";
import { withUser, requireMember, fail } from "@/lib/server";
import { parseWhatsAppOrMarkdown } from "@/lib/whatsapp";
import { tagSender } from "@/lib/senderTags";
import { ingestMessages } from "@/lib/ingest";

// POST { teamId, filename, text, devNames?, clientNames? }
export async function POST(req: Request) {
  const ctx = await withUser(req);
  if (ctx instanceof NextResponse) return ctx;
  try {
    const { teamId, filename, text, devNames, clientNames } = await req.json();
    const denied = await requireMember(ctx.db, teamId);
    if (denied) return denied;
    if (!teamId || !text) return fail("teamId and text are required", 400);
    if (text.length > 5_000_000) return fail("File too large for the demo (max 5 MB)", 400);
    const parsed = parseWhatsAppOrMarkdown(text, {
      filename: filename || "WhatsApp chat",
      tzOffset: process.env.CHAT_TZ_OFFSET || "+05:30",
    });
    if (!parsed.messages.length) {
      return fail("No readable messages found in that .txt or .md file.", 400);
    }

    const result = await ingestMessages(
      ctx.db, teamId, "whatsapp", filename || "WhatsApp chat",
      { participants: parsed.participants, dateOrder: parsed.dateOrder, skippedSystem: parsed.skippedSystem, skippedMedia: parsed.skippedMedia },
      parsed.messages.map((m) => ({
        sender: m.sender,
        sender_tag: tagSender(m.sender, { devNames, clientNames }),
        sent_at: m.sentAt,
        subject: m.subject ?? null,
        body: m.body,
      })),
    );
    return NextResponse.json({ ...result, participants: parsed.participants, skippedSystem: parsed.skippedSystem, skippedMedia: parsed.skippedMedia, dateOrder: parsed.dateOrder });
  } catch (e) {
    return fail(e);
  }
}
