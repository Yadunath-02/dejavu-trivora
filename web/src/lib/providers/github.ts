import type { SourceRecord } from "./types";

async function gh<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`${process.env.GITHUB_API_BASE || "https://api.github.com"}${path}`, {
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), Accept: "application/vnd.github+json", "User-Agent": "project-echo" },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`GitHub ${res.status}: ${data?.message ?? res.statusText}`);
  return data as T;
}

type Issue = { number: number; title: string; body: string | null; user: { login: string }; html_url: string; created_at: string; pull_request?: unknown };
type Comment = { id: number; body: string; user: { login: string }; html_url: string; created_at: string; issue_url: string };

// Recent issues, pull requests and their comments from one repository.
export async function fetchGitHub(token: string, repo: string, limit = 40): Promise<SourceRecord[]> {
  repo = (repo ?? "").trim().replace(/^https:\/\/github\.com\//, "").replace(/\.git$|\/$/g, "");
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("Set the repository as owner/repo first.");
  const [issues, comments] = await Promise.all([
    gh<Issue[]>(token, `/repos/${repo}/issues?state=all&sort=updated&per_page=${limit}`),
    gh<Comment[]>(token, `/repos/${repo}/issues/comments?sort=created&direction=desc&per_page=${limit}`),
  ]);
  const byUrl = new Map(issues.map((i) => [`https://api.github.com/repos/${repo}/issues/${i.number}`, i]));
  return [
    ...issues.map((i): SourceRecord => ({
      externalId: `github:${repo}#${i.number}`, provider: "github", sourceType: i.pull_request ? "pull_request" : "issue",
      title: `${i.pull_request ? "PR" : "Issue"} #${i.number}: ${i.title}`, content: (i.body || i.title).slice(0, 4000),
      author: i.user.login, url: i.html_url, timestamp: i.created_at,
    })),
    ...comments.map((c): SourceRecord => {
      const parent = byUrl.get(c.issue_url);
      return {
        externalId: `github:${repo}:comment:${c.id}`, provider: "github", sourceType: "comment",
        title: parent ? `Comment on #${parent.number}: ${parent.title}` : "Comment", content: c.body.slice(0, 4000),
        author: c.user.login, url: c.html_url, timestamp: c.created_at,
      };
    }),
  ];
}
