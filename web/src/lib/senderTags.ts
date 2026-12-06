// Rule-based sender tagging: Client / Dev / Other. No AI.
// Rules come from the member's connector settings (comma separated lists).

export type SenderTag = "Client" | "Dev" | "Other";

export type TagRules = {
  clientDomains?: string; // "acme.com, bigcorp.in"
  devDomains?: string;    // "ourteam.dev"
  clientNames?: string;   // names or emails: "Taylor, taylor@client.com"
  devNames?: string;      // "Alex, Jordan"
};

const list = (s?: string) =>
  (s ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);

export function tagSender(sender: string, rules: TagRules): SenderTag {
  const s = sender.toLowerCase();
  const email = (s.match(/[\w.+-]+@[\w.-]+/) ?? [""])[0];
  const domain = email.split("@")[1] ?? "";
  const hit = (names: string[]) => names.some((n) => s === n || email === n || s.includes(n));
  if (hit(list(rules.devNames))) return "Dev";
  if (hit(list(rules.clientNames))) return "Client";
  if (domain && list(rules.devDomains).some((d) => domain === d || domain.endsWith("." + d))) return "Dev";
  if (domain && list(rules.clientDomains).some((d) => domain === d || domain.endsWith("." + d))) return "Client";
  return "Other";
}
