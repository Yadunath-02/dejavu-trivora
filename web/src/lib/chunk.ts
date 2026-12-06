// Rule-based chunker: split on blank lines, then pack paragraphs into ~700 character chunks.
export function chunkText(text: string, target = 700, max = 1400): string[] {
  const paras = text.replace(/\r/g, "").split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const out: string[] = [];
  let cur = "";
  for (const p of paras) {
    const pieces = p.length > max ? p.match(new RegExp(`[\\s\\S]{1,${max}}(?=\\s|$)`, "g")) ?? [p] : [p];
    for (const piece of pieces) {
      if (cur && cur.length + piece.length + 2 > target) { out.push(cur); cur = ""; }
      cur = cur ? `${cur}\n\n${piece}` : piece;
    }
  }
  if (cur) out.push(cur);
  return out;
}
