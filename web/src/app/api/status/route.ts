import { NextResponse, connection } from "next/server";
import { geminiEnabled } from "@/lib/gemini";

// Which optional features are configured on the server (no secrets returned)
export async function GET() {
  await connection(); // read env at request time, not build time
  const secret = process.env.CONNECTOR_SECRET ?? "";
  return NextResponse.json({ gemini: geminiEnabled(), connectorSecret: secret.length >= 16 });
}
