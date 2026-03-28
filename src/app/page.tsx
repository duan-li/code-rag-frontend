"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Activity,
  Database,
  Server,
  Plus,
  Search,
  Trash2,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Loader2,
  GitBranch,
  Code2,
  FileCode,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";

const API_BASE = "http://localhost:8000";

// ─── Types ───────────────────────────────────────────────────────────────────

interface HealthStatus {
  status: string;
  database: string;
  redis: string;
  provider: string;
}

interface Repo {
  id: string;
  name: string;
  git_url: string;
  branch: string;
  status: string;
  last_indexed_at: string | null;
  chunk_count: number;
  error_message: string | null;
  created_at: string;
}

interface SourceChunk {
  repo_name: string;
  file_path: string;
  function_name: string | null;
  class_name: string | null;
  line_start: number | null;
  line_end: number | null;
  content: string;
  score: number;
}

interface QueryResult {
  answer: string;
  sources: SourceChunk[];
}

// ─── Status helpers ──────────────────────────────────────────────────────────

function StatusDot({ ok }: { ok: boolean | null }) {
  if (ok === null)
    return <span className="inline-block h-2.5 w-2.5 rounded-full bg-muted-foreground/40" />;
  return ok ? (
    <CheckCircle2 className="h-4 w-4 text-emerald-500" />
  ) : (
    <XCircle className="h-4 w-4 text-destructive" />
  );
}

function repoBadgeVariant(status: string) {
  switch (status) {
    case "ready":
      return "default" as const;
    case "error":
      return "destructive" as const;
    case "pending":
    case "cloning":
    case "indexing":
      return "secondary" as const;
    default:
      return "outline" as const;
  }
}

// ─── Main Page ───────────────────────────────────────────────────────────────

export default function Dashboard() {
  // Health
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState<string | null>(null);

  // Repos
  const [repos, setRepos] = useState<Repo[]>([]);
  const [reposLoading, setReposLoading] = useState(true);

  // Add repo form
  const [gitUrl, setGitUrl] = useState("");
  const [branch, setBranch] = useState("main");
  const [repoName, setRepoName] = useState("");
  const [addingRepo, setAddingRepo] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // Query
  const [query, setQuery] = useState("");
  const [selectedRepoIds, setSelectedRepoIds] = useState<string[]>([]);
  const [topK, setTopK] = useState(5);
  const [querying, setQuerying] = useState(false);
  const [queryResult, setQueryResult] = useState<QueryResult | null>(null);
  const [queryError, setQueryError] = useState<string | null>(null);

  // Source expansion
  const [expandedSources, setExpandedSources] = useState<Set<number>>(new Set());

  // ─── Fetch health ────────────────────────────────────────────────────────

  const fetchHealth = useCallback(async () => {
    setHealthLoading(true);
    setHealthError(null);
    try {
      const res = await fetch(`${API_BASE}/api/health`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setHealth(await res.json());
    } catch (e) {
      setHealthError(e instanceof Error ? e.message : "Connection failed");
      setHealth(null);
    } finally {
      setHealthLoading(false);
    }
  }, []);

  // ─── Fetch repos ────────────────────────────────────────────────────────

  const fetchRepos = useCallback(async () => {
    try {
      const res = await fetch(`${API_BASE}/api/repos`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setRepos(data.repos ?? []);
    } catch {
      // silently fail — health will show connection issues
    } finally {
      setReposLoading(false);
    }
  }, []);

  // ─── Add repo ────────────────────────────────────────────────────────────

  async function addRepo() {
    if (!gitUrl.trim()) return;
    setAddingRepo(true);
    setAddError(null);
    try {
      const body: Record<string, string> = { git_url: gitUrl.trim(), branch: branch.trim() || "main" };
      if (repoName.trim()) body.name = repoName.trim();
      const res = await fetch(`${API_BASE}/api/repos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `HTTP ${res.status}`);
      }
      setGitUrl("");
      setBranch("main");
      setRepoName("");
      await fetchRepos();
    } catch (e) {
      setAddError(e instanceof Error ? e.message : "Failed to add repo");
    } finally {
      setAddingRepo(false);
    }
  }

  // ─── Delete repo ─────────────────────────────────────────────────────────

  async function deleteRepo(id: string) {
    try {
      await fetch(`${API_BASE}/api/repos/${id}`, { method: "DELETE" });
      await fetchRepos();
    } catch {
      // ignore
    }
  }

  // ─── Reindex repo ────────────────────────────────────────────────────────

  async function reindexRepo(id: string) {
    try {
      await fetch(`${API_BASE}/api/repos/${id}/reindex`, { method: "POST" });
      await fetchRepos();
    } catch {
      // ignore
    }
  }

  // ─── Search query ────────────────────────────────────────────────────────

  async function runQuery() {
    if (!query.trim()) return;
    setQuerying(true);
    setQueryError(null);
    setQueryResult(null);
    setExpandedSources(new Set());
    try {
      const body: Record<string, unknown> = { query: query.trim(), top_k: topK };
      if (selectedRepoIds.length > 0) body.repo_ids = selectedRepoIds;
      const res = await fetch(`${API_BASE}/api/query`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || `HTTP ${res.status}`);
      }
      setQueryResult(await res.json());
    } catch (e) {
      setQueryError(e instanceof Error ? e.message : "Query failed");
    } finally {
      setQuerying(false);
    }
  }

  // ─── Polling ─────────────────────────────────────────────────────────────

  useEffect(() => {
    fetchHealth();
    fetchRepos();
  }, [fetchHealth, fetchRepos]);

  // Auto-refresh repos every 5s if any are still processing
  useEffect(() => {
    const hasProcessing = repos.some((r) =>
      ["pending", "cloning", "indexing"].includes(r.status)
    );
    if (!hasProcessing) return;
    const interval = setInterval(fetchRepos, 5000);
    return () => clearInterval(interval);
  }, [repos, fetchRepos]);

  // ─── Toggle repo selection for query ─────────────────────────────────────

  function toggleRepoSelection(id: string) {
    setSelectedRepoIds((prev) =>
      prev.includes(id) ? prev.filter((r) => r !== id) : [...prev, id]
    );
  }

  function toggleSource(idx: number) {
    setExpandedSources((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  }

  const readyRepos = repos.filter((r) => r.status === "ready");

  // ─── Render ──────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="border-b border-border/60 bg-card/50 backdrop-blur-sm sticky top-0 z-10">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Code2 className="h-6 w-6 text-primary" />
            <h1 className="text-xl font-semibold tracking-tight">Code RAG</h1>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => { fetchHealth(); fetchRepos(); }}
            className="cursor-pointer"
          >
            <RefreshCw className="h-4 w-4 mr-1.5" />
            Refresh
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 sm:px-6 py-6 space-y-6">
        {/* ── Health Status ──────────────────────────────────────────────── */}
        <section>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                <Activity className="h-4 w-4" />
                System Health
              </CardTitle>
            </CardHeader>
            <CardContent>
              {healthLoading ? (
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Checking connection...
                </div>
              ) : healthError ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-destructive">
                    <XCircle className="h-4 w-4" />
                    <span className="text-sm font-medium">API Unreachable</span>
                  </div>
                  <p className="text-xs text-muted-foreground">{healthError}</p>
                  <Button variant="outline" size="sm" onClick={fetchHealth} className="cursor-pointer mt-1">
                    Retry
                  </Button>
                </div>
              ) : health ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div className="flex items-center gap-2.5">
                    <StatusDot ok={health.status === "ok"} />
                    <div>
                      <p className="text-sm font-medium">API</p>
                      <p className="text-xs text-muted-foreground">{health.status}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <StatusDot ok={health.database === "connected"} />
                    <div>
                      <p className="text-sm font-medium flex items-center gap-1">
                        <Database className="h-3.5 w-3.5" /> Database
                      </p>
                      <p className="text-xs text-muted-foreground">{health.database}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <StatusDot ok={health.redis === "connected"} />
                    <div>
                      <p className="text-sm font-medium flex items-center gap-1">
                        <Server className="h-3.5 w-3.5" /> Redis
                      </p>
                      <p className="text-xs text-muted-foreground">{health.redis}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <StatusDot ok={!!health.provider} />
                    <div>
                      <p className="text-sm font-medium">Provider</p>
                      <p className="text-xs text-muted-foreground">{health.provider}</p>
                    </div>
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </section>

        {/* ── Add Repo + Repo List ───────────────────────────────────────── */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Add Repo Form */}
          <Card className="lg:col-span-1">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                <Plus className="h-4 w-4" />
                Add Repository
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="git-url" className="text-xs">Git URL</Label>
                <Input
                  id="git-url"
                  placeholder="https://github.com/user/repo.git"
                  value={gitUrl}
                  onChange={(e) => setGitUrl(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && addRepo()}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="branch" className="text-xs">Branch</Label>
                  <Input
                    id="branch"
                    placeholder="main"
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="repo-name" className="text-xs">Name (optional)</Label>
                  <Input
                    id="repo-name"
                    placeholder="my-repo"
                    value={repoName}
                    onChange={(e) => setRepoName(e.target.value)}
                  />
                </div>
              </div>
              {addError && (
                <p className="text-xs text-destructive">{addError}</p>
              )}
              <Button
                onClick={addRepo}
                disabled={addingRepo || !gitUrl.trim()}
                className="w-full cursor-pointer"
              >
                {addingRepo ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                ) : (
                  <Plus className="h-4 w-4 mr-1.5" />
                )}
                Add &amp; Index
              </Button>
            </CardContent>
          </Card>

          {/* Repo List */}
          <Card className="lg:col-span-2">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                <GitBranch className="h-4 w-4" />
                Repositories
                {repos.length > 0 && (
                  <Badge variant="secondary" className="ml-auto text-xs">{repos.length}</Badge>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {reposLoading ? (
                <div className="flex items-center gap-2 text-muted-foreground py-4">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading repositories...
                </div>
              ) : repos.length === 0 ? (
                <p className="text-sm text-muted-foreground py-4">
                  No repositories added yet. Add one to get started.
                </p>
              ) : (
                <div className="space-y-2">
                  {repos.map((repo) => (
                    <div
                      key={repo.id}
                      className="flex items-center gap-3 p-3 rounded-lg border border-border/60 bg-muted/30 hover:bg-muted/50 transition-colors"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium text-sm truncate">{repo.name}</span>
                          <Badge variant={repoBadgeVariant(repo.status)} className="text-xs">
                            {["pending", "cloning", "indexing"].includes(repo.status) && (
                              <Loader2 className="h-3 w-3 animate-spin mr-1" />
                            )}
                            {repo.status}
                          </Badge>
                          {repo.status === "ready" && (
                            <span className="text-xs text-muted-foreground">
                              {repo.chunk_count} chunks
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground truncate mt-0.5">
                          {repo.git_url} ({repo.branch})
                        </p>
                        {repo.error_message && (
                          <p className="text-xs text-destructive mt-1">{repo.error_message}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 cursor-pointer"
                          onClick={() => reindexRepo(repo.id)}
                          title="Re-index"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 cursor-pointer text-destructive hover:text-destructive"
                          onClick={() => deleteRepo(repo.id)}
                          title="Delete"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </section>

        <Separator />

        {/* ── Search ─────────────────────────────────────────────────────── */}
        <section>
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm font-medium text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                <Search className="h-4 w-4" />
                Search Code
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-3">
                <div className="flex-1">
                  <Input
                    placeholder="Ask a question about your codebase..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && runQuery()}
                    className="h-11"
                  />
                </div>
                <div className="flex gap-2">
                  <div className="w-20">
                    <Input
                      type="number"
                      min={1}
                      max={20}
                      value={topK}
                      onChange={(e) => setTopK(Number(e.target.value) || 5)}
                      className="h-11 text-center"
                      title="Top K results"
                    />
                  </div>
                  <Button
                    onClick={runQuery}
                    disabled={querying || !query.trim()}
                    className="h-11 px-6 cursor-pointer"
                  >
                    {querying ? (
                      <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                    ) : (
                      <Search className="h-4 w-4 mr-1.5" />
                    )}
                    Search
                  </Button>
                </div>
              </div>

              {/* Repo filter */}
              {readyRepos.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs text-muted-foreground">Filter by repository (none = search all):</p>
                  <div className="flex flex-wrap gap-2">
                    {readyRepos.map((repo) => (
                      <button
                        key={repo.id}
                        onClick={() => toggleRepoSelection(repo.id)}
                        className={`cursor-pointer inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors ${
                          selectedRepoIds.includes(repo.id)
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-muted/50 text-muted-foreground border-border/60 hover:bg-muted"
                        }`}
                      >
                        <FileCode className="h-3 w-3" />
                        {repo.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </section>

        {/* ── Query Results ──────────────────────────────────────────────── */}
        {queryError && (
          <Card className="border-destructive/50">
            <CardContent className="py-4">
              <div className="flex items-center gap-2 text-destructive">
                <XCircle className="h-4 w-4" />
                <p className="text-sm">{queryError}</p>
              </div>
            </CardContent>
          </Card>
        )}

        {querying && (
          <Card>
            <CardContent className="py-8 flex items-center justify-center gap-2 text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" />
              <span>Searching codebase...</span>
            </CardContent>
          </Card>
        )}

        {queryResult && (
          <section className="space-y-4">
            {/* Answer */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-medium text-muted-foreground uppercase tracking-wider">
                  Answer
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="prose prose-invert prose-sm max-w-none whitespace-pre-wrap text-sm leading-relaxed">
                  {queryResult.answer}
                </div>
              </CardContent>
            </Card>

            {/* Sources */}
            {queryResult.sources.length > 0 && (
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-medium text-muted-foreground uppercase tracking-wider flex items-center gap-2">
                    <FileCode className="h-4 w-4" />
                    Sources
                    <Badge variant="secondary" className="text-xs">{queryResult.sources.length}</Badge>
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  {queryResult.sources.map((src, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-border/60 bg-muted/20 overflow-hidden"
                    >
                      <button
                        onClick={() => toggleSource(idx)}
                        className="cursor-pointer w-full flex items-center gap-3 p-3 text-left hover:bg-muted/40 transition-colors"
                      >
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-medium text-primary">{src.repo_name}</span>
                            <span className="text-xs text-muted-foreground">{src.file_path}</span>
                            {src.class_name && (
                              <span className="text-xs text-muted-foreground/70">{src.class_name}</span>
                            )}
                            {src.function_name && (
                              <Badge variant="outline" className="text-xs py-0">
                                {src.function_name}
                              </Badge>
                            )}
                          </div>
                          <div className="flex items-center gap-3 mt-0.5">
                            {src.line_start != null && src.line_end != null && (
                              <span className="text-xs text-muted-foreground/60">
                                L{src.line_start}–{src.line_end}
                              </span>
                            )}
                            <span className="text-xs text-muted-foreground/60">
                              score: {src.score.toFixed(2)}
                            </span>
                          </div>
                        </div>
                        {expandedSources.has(idx) ? (
                          <ChevronUp className="h-4 w-4 text-muted-foreground shrink-0" />
                        ) : (
                          <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
                        )}
                      </button>
                      {expandedSources.has(idx) && (
                        <div className="border-t border-border/40 bg-background/50">
                          <pre className="p-3 text-xs overflow-x-auto font-mono leading-relaxed">
                            <code>{src.content}</code>
                          </pre>
                        </div>
                      )}
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
          </section>
        )}
      </main>

      {/* Footer */}
      <footer className="mt-auto border-t border-border/40 py-4">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 flex items-center justify-between text-xs text-muted-foreground">
          <span>Code RAG Dashboard</span>
          <span>API: {API_BASE}</span>
        </div>
      </footer>
    </div>
  );
}
