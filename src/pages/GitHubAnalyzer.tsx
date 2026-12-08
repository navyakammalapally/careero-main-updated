import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Github, Loader2, Star, GitFork, Users, Activity, ExternalLink, ThumbsUp, Wrench, MessageSquare, ArrowRight } from "lucide-react";
import Navbar from "@/components/Navbar";
import StatCard from "@/components/StatCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { analyzeGitHub, buildGitHubContext, GITHUB_CONTEXT_KEY, type GitHubAnalysis } from "@/lib/ai";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

const scoreColor = (s: number) => (s >= 70 ? "text-green-600" : s >= 45 ? "text-amber-500" : "text-red-500");

const GitHubAnalyzer = () => {
  const [username, setUsername] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<GitHubAnalysis | null>(null);
  const { toast } = useToast();
  const navigate = useNavigate();

  const { user } = useAuth();
const [searchParams] = useSearchParams();
const analysisId = searchParams.get("analysis");

useEffect(() => {
  if (!analysisId || !user) return;
  (async () => {
    const { data } = await (supabase as any)
      .from("github_analyses").select("github_username, stats, analysis")
      .eq("user_id", user.id).eq("id", analysisId).maybeSingle();
    if (data) {
      setUsername(data.github_username);
      setResult({
        profile: {
          login: data.github_username,
          name: data.github_username,
          avatar_url: `https://github.com/${data.github_username}.png`,
          bio: "",
          html_url: `https://github.com/${data.github_username}`,
        },
        stats: data.stats,
        analysis: data.analysis,
      });
    }
  })();
}, [analysisId, user]);

  const analyze = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!username.trim() || loading) return;
    setLoading(true);
    setResult(null);
    try {
      setResult(await analyzeGitHub(username.trim()));
    } catch (err) {
      toast({ title: "Couldn't analyze profile", description: err instanceof Error ? err.message : "Please try again.", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const practice = () => {
    if (!result) return;
    try { sessionStorage.setItem(GITHUB_CONTEXT_KEY, buildGitHubContext(result)); } catch { /* ignore */ }
    navigate("/interview");
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="flex-1 container mx-auto px-6 pt-24 pb-16">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mx-auto w-full max-w-3xl">
          <div className="text-center mb-8">
            <div className="gradient-primary rounded-2xl p-4 inline-block mb-4">
              <Github className="h-10 w-10 text-primary-foreground" />
            </div>
            <h1 className="text-3xl font-bold text-foreground">GitHub Portfolio Analysis</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Enter a public GitHub username. We review your best repositories and generate project-specific interview questions.
            </p>
          </div>

          <form onSubmit={analyze} className="flex gap-2 mb-8">
            <div className="relative flex-1">
              <Github className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="username or github.com/username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="pl-10 h-11"
              />
            </div>
            <Button type="submit" disabled={loading || !username.trim()} className="h-11 gradient-primary text-primary-foreground border-0 hover:opacity-90">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : "Analyze"}
            </Button>
          </form>

          {loading && (
            <p className="text-center text-sm text-muted-foreground">Reading repositories and READMEs… this takes about 15–30 seconds.</p>
          )}

          {result && (
            <div className="space-y-6">
              {/* Profile + score */}
              <div className="rounded-xl border border-border bg-card p-6 flex flex-col sm:flex-row gap-5 items-center">
                <img src={result.profile.avatar_url} alt="" className="h-20 w-20 rounded-full border border-border" />
                <div className="flex-1 text-center sm:text-left">
                  <a href={result.profile.html_url} target="_blank" rel="noreferrer" className="text-lg font-bold text-foreground hover:underline inline-flex items-center gap-1">
                    {result.profile.name} <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                  <p className="text-sm text-muted-foreground">@{result.profile.login}</p>
                  {result.profile.bio && <p className="mt-1 text-sm text-muted-foreground">{result.profile.bio}</p>}
                </div>
                <div className="text-center">
                  <div className={`text-4xl font-extrabold ${scoreColor(result.analysis.portfolio_score)}`}>{result.analysis.portfolio_score}</div>
                  <div className="text-xs text-muted-foreground">Portfolio score</div>
                </div>
              </div>

              <p className="text-sm text-foreground leading-relaxed">{result.analysis.summary}</p>

              {result.analysis.score_breakdown && result.analysis.score_breakdown.length > 0 && (
  <div className="rounded-xl border border-border bg-card p-5 space-y-4">
    <h3 className="text-sm font-semibold text-foreground">How your score was calculated</h3>
    {result.analysis.score_breakdown.map((b) => (
      <div key={b.key}>
        <div className="flex items-center justify-between text-sm mb-1">
          <span className="font-medium text-foreground">{b.label}</span>
          <span className="text-muted-foreground">{b.score} / {b.max}</span>
        </div>
        <div className="h-2 rounded-full bg-muted overflow-hidden">
          <div className="h-full gradient-primary" style={{ width: `${(b.score / b.max) * 100}%` }} />
        </div>
        <p className="text-xs text-muted-foreground mt-1">{b.detail}</p>
      </div>
    ))}
  </div>
)}

              {/* Stats */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <StatCard label="Original repos" value={result.stats.original_repos} icon={<Github className="h-5 w-5" />} />
                <StatCard label="Total stars" value={result.stats.total_stars} icon={<Star className="h-5 w-5" />} />
                <StatCard label="Followers" value={result.stats.followers} icon={<Users className="h-5 w-5" />} />
                <StatCard label="Pushes (90 days)" value={result.stats.recent_push_events_90d} icon={<Activity className="h-5 w-5" />} />
              </div>

              {/* Languages + skills */}
              <div className="rounded-xl border border-border bg-card p-5 space-y-4">
                {result.stats.top_languages.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-foreground mb-2">Top languages</h3>
                    <div className="flex flex-wrap gap-2">
                      {result.stats.top_languages.map((l) => (
                        <Badge key={l.name} variant="secondary">{l.name} · {l.repos} repo{l.repos > 1 ? "s" : ""}</Badge>
                      ))}
                    </div>
                  </div>
                )}
                {result.analysis.skills_detected.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-foreground mb-2">Skills shown by your projects</h3>
                    <div className="flex flex-wrap gap-2">
                      {result.analysis.skills_detected.map((s) => <Badge key={s} variant="outline">{s}</Badge>)}
                    </div>
                  </div>
                )}
                {result.analysis.recommended_roles.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-foreground mb-2">Roles this portfolio supports</h3>
                    <div className="flex flex-wrap gap-2">
                      {result.analysis.recommended_roles.map((s) => <Badge key={s}>{s}</Badge>)}
                    </div>
                  </div>
                )}
              </div>

              {/* Strengths / improvements */}
              <div className="grid md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-border bg-card p-5">
                  <h3 className="text-sm font-semibold text-foreground mb-3 flex items-center gap-2"><ThumbsUp className="h-4 w-4 text-green-600" /> Strengths</h3>
                  <ul className="space-y-2 text-sm text-muted-foreground list-disc pl-5">
                    {result.analysis.strengths.map((s, i) => <li key={i}>{s}</li>)}
                  </ul>
                </div>
                <div className="rounded-xl border border-border bg-card p-5">
                  <h3 className="text-sm font-semibold text-foreground mb-3 flex items-center gap-2"><Wrench className="h-4 w-4 text-amber-500" /> To improve</h3>
                  <ul className="space-y-2 text-sm text-muted-foreground list-disc pl-5">
                    {result.analysis.improvements.map((s, i) => <li key={i}>{s}</li>)}
                  </ul>
                </div>
              </div>

              {/* Projects */}
              <div className="space-y-4">
                <h2 className="text-lg font-semibold text-foreground">Project breakdown & interview questions</h2>
                {result.analysis.projects.map((p) => (
                  <div key={p.name} className="rounded-xl border border-border bg-card p-5 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <a href={p.url} target="_blank" rel="noreferrer" className="font-semibold text-foreground hover:underline inline-flex items-center gap-1">
                        {p.name} <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                      <span className="text-xs text-muted-foreground inline-flex items-center gap-1 shrink-0"><Star className="h-3.5 w-3.5" /> {p.stars}</span>
                    </div>
                    <p className="text-sm text-muted-foreground">{p.what_it_does}</p>
                    {p.tech.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">{p.tech.map((t) => <Badge key={t} variant="secondary">{t}</Badge>)}</div>
                    )}
                    {p.quality_notes && <p className="text-sm text-foreground"><span className="font-medium">Review: </span>{p.quality_notes}</p>}
                    {p.suggestions.length > 0 && (
                      <ul className="text-sm text-muted-foreground list-disc pl-5 space-y-1">{p.suggestions.map((s, i) => <li key={i}>{s}</li>)}</ul>
                    )}
                    {p.interview_questions.length > 0 && (
                      <div className="rounded-lg bg-muted/40 p-3">
                        <h4 className="text-xs font-semibold text-foreground mb-2 flex items-center gap-1.5"><MessageSquare className="h-3.5 w-3.5" /> Likely interview questions</h4>
                        <ol className="text-sm text-muted-foreground list-decimal pl-5 space-y-1.5">
                          {p.interview_questions.map((q, i) => <li key={i}>{q}</li>)}
                        </ol>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <Button onClick={practice} className="w-full h-11 gradient-primary text-primary-foreground border-0 hover:opacity-90 gap-2">
                Practice a mock interview on these projects <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          )}
        </motion.div>
      </main>
    </div>
  );
};

export default GitHubAnalyzer;