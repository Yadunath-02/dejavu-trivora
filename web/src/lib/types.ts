export type Team = { id: string; name: string; join_code: string; created_at: string; created_by: string };
export type Member = { user_id: string; role: string; joined_at: string; profiles: { display_name: string; email: string | null } | null };
export type Topic = {
  id: string; name: string; keywords: string[]; summary: string | null; summary_updated_at: string | null;
  message_count: number; first_seen: string | null; last_seen: string | null;
  conflict: { slot: string; values: { value: string; sender: string; sent_at: string | null; message_id: string }[] } | null;
};
export type Message = {
  id: string; source_id: string; sender: string; sender_tag: "Client" | "Dev" | "Other"; sent_at: string | null;
  subject: string | null; body: string; url?: string | null; is_decision: boolean; decision_rule: string | null; pinned: boolean; created_at: string;
};
export type Link = { message_id: string; topic_id: string; matched_keywords: string[] };
export type Source = { id: string; kind: string; name: string; message_count: number; created_at: string; created_by: string; meta: Record<string, unknown> };
export type Alert = { id: string; message_id: string; matched_message_id: string; score: number; shared_terms: string[]; created_at: string };
export type Commit = { txid: number; at: string; actor_name: string | null; label: string; changes: number; revertible: boolean };
