// One provider-agnostic shape for everything a connector brings in.
// Pattern inspired by DejaVu's NormalizedSourceRecord (see DISCLOSURES.md); our own implementation.
export type SourceRecord = {
  externalId: string;      // stable id for de-duplication, e.g. "github:owner/repo#12"
  provider: string;        // gmail | github | slack | ...
  sourceType: string;      // email | issue | pull_request | comment | chat_message | ...
  title: string | null;
  content: string;
  author: string;
  url: string | null;
  timestamp: string | null; // ISO
};
