import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Link, useSearchParams } from "react-router-dom";
import { Map, Loader2, Target, CalendarDays, HelpCircle, BookOpen, Youtube, GraduationCap, FileText, Code2, ExternalLink, RefreshCw, ArrowLeft } from "lucide-react";
import Navbar from "@/components/Navbar";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { generateRoadmap, resourceLink, type Roadmap, type RoadmapResource } from "@/lib/ai";

const priorityStyle: Record<string, string> = {
  high: "bg-red-500/10 text-red-600 border-red-500/30",
  medium: "bg-amber-500/10 text-amber-600 border-amber-500/30",
  low: "bg-green-500/10 text-green-600 border-green-500/30",
};

const resourceIcon: Record<RoadmapResource["type"], JSX.Element> = {
  video: <Youtube className="h-4 w-4" />,
  course: <GraduationCap className="h-4 w-4" />,
  article: <FileText className="h-4 w-4" />,
  practice: <Code2 className="h-4 w-4" />,
};

const RoadmapPage = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  const [searchParams] = useSearchParams();
  const sessionParam = searchParams.get("session");

  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [session, setSession] = useState<any>(null);
  const [roadmap, setRoadmap] = useState<Roadmap | null>(null);
  const [completed, setCompleted] = useState<string[]>([]);

  // Load the interview session, then any roadmap already saved for it
  useEffect(() => {
    if (!user) return;
    const load = async () => {
      let s: any = null;
      if (sessionParam) {
        const { data } = await (supabase as any).from("interview_sessions").select("*").eq("user_id", user.id).eq("id", sessionParam).maybeSingle();
        s = data;
      } else {
        const { data } = await (supabase as any).from("interview_sessions").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(10);
        const list: any[] = data || [];
        s = list.find((x) => x.scores) || list[0] || null; // prefer the latest session that has scores
      }
      setSession(s);
      if (s) {
        const { data: saved } = await (supabase as any).from("roadmaps").select("roadmap, completed").eq("user_id", user.id).eq("session_id", s.id).maybeSingle();
        if (saved) {
          setRoadmap(saved.roadmap);
          setCompleted(Array.isArray(saved.completed) ? saved.completed : []);
        }
      }
      setLoading(false);
    };
    load();
  }, [user, sessionParam]);

  const generate = async () => {
    if (!session || !user || generating) return;
    setGenerating(true);
    try {
      const messages: { role: string; content: string }[] = session.messages || [];
      const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant")?.content || "";
      const ra = session.resume_analysis;

      // Best-effort: include the latest GitHub analysis
      let github: { skills: string[]; improvements: string[] } | null = null;
      try {
        const { data: gh } = await (supabase as any).from("github_analyses").select("analysis").eq("user_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
        if (gh?.analysis) github = { skills: gh.analysis.skills_detected || [], improvements: gh.analysis.improvements || [] };
      } catch { /* optional */ }

      const rm = await generateRoadmap({
        role: session.role,
        company: session.company || undefined,
        scores: session.scores || null,
        evaluation_text: lastAssistant,
        transcript: messages.slice(-14).map((m) => ({ role: m.role, content: String(m.content).slice(0, 600) })),
        resume: ra ? { skills: ra.skills || [], improvements: ra.improvements || [] } : null,
        github,
      });

      setRoadmap(rm);
      setCompleted([]);
      const { error } = await (supabase as any).from("roadmaps").upsert(
        { user_id: user.id, session_id: session.id, role: session.role, roadmap: rm, completed: [] },
        { onConflict: "user_id,session_id" }
      );
      if (error) console.error("save roadmap:", error.message);
    } catch (e) {
      toast({ title: "Couldn't build roadmap", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    } finally {
      setGenerating(false);
    }
  };

  const toggleTask = async (id: string, checked: boolean) => {
    const next = checked ? [...completed, id] : completed.filter((x) => x !== id);
    setCompleted(next);
    if (!user || !session) return;
    const { error } = await (supabase as any).from("roadmaps").update({ completed: next }).eq("user_id", user.id).eq("session_id", session.id);
    if (error) console.error("save progress:", error.message);
  };

  const totalTasks = roadmap ? roadmap.weeks.reduce((n, w) => n + w.tasks.length, 0) : 0;
  const doneTasks = roadmap ? roadmap.weeks.reduce((n, w) => n + w.tasks.filter((t) => completed.includes(t.id)).length, 0) : 0;
  const pct = totalTasks ? Math.round((doneTasks / totalTasks) * 100) : 0;

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="container mx-auto px-6 pt-24 pb-16 max-w-4xl">
        <Link to="/results" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-4">
          <ArrowLeft className="h-4 w-4" /> Back to Results
        </Link>

        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-3xl font-bold text-foreground flex items-center gap-2"><Map className="h-7 w-7 text-primary" /> Preparation Roadmap</h1>
            {session && <p className="mt-1 text-sm text-muted-foreground">Based on your {session.role} interview • {new Date(session.created_at).toLocaleDateString()}</p>}
          </div>
          {roadmap && (
            <Button variant="outline" size="sm" onClick={generate} disabled={generating} className="gap-2">
              {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Regenerate
            </Button>
          )}
        </div>

        {loading && <div className="flex justify-center pt-20"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>}

        {!loading && !session && (
          <div className="mt-10 text-center">
            <p className="text-muted-foreground mb-4">No interview found. Take a mock interview first, then come back for your roadmap.</p>
            <Link to="/interview"><Button className="gradient-primary text-primary-foreground border-0 hover:opacity-90">Start Interview</Button></Link>
          </div>
        )}

        {!loading && session && !roadmap && (
          <div className="mt-10 rounded-xl border border-border bg-card p-8 text-center">
            <Target className="h-10 w-10 text-primary mx-auto mb-3" />
            <h2 className="text-lg font-semibold text-foreground">Turn your interview into a study plan</h2>
            <p className="text-sm text-muted-foreground mt-2 mb-5">
              We'll find your weak topics from your scores, feedback and answers, then build a 4-week plan with practice questions and learning resources.
            </p>
            {!session.scores && (
              <p className="text-xs text-amber-600 mb-4">This interview wasn't fully scored, so the roadmap will rely on your answers only. Complete the full interview time for the best result.</p>
            )}
            <Button onClick={generate} disabled={generating} className="gradient-primary text-primary-foreground border-0 hover:opacity-90 gap-2">
              {generating ? <><Loader2 className="h-4 w-4 animate-spin" /> Building (about 20 seconds)…</> : "Generate my roadmap"}
            </Button>
          </div>
        )}

        {roadmap && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mt-8 space-y-8">
            {roadmap.summary && <p className="text-sm text-foreground leading-relaxed">{roadmap.summary}</p>}

            {/* Focus areas */}
            <section>
              <h2 className="text-lg font-semibold text-foreground mb-3 flex items-center gap-2"><Target className="h-5 w-5 text-primary" /> Focus areas</h2>
              <div className="grid gap-3 md:grid-cols-2">
                {roadmap.focus_areas.map((f, i) => (
                  <div key={i} className="rounded-xl border border-border bg-card p-4">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="font-medium text-foreground">{f.topic}</span>
                      <Badge variant="outline" className={`capitalize ${priorityStyle[f.priority]}`}>{f.priority}</Badge>
                    </div>
                    <p className="text-sm text-muted-foreground">{f.reason}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* Study plan */}
            <section>
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-lg font-semibold text-foreground flex items-center gap-2"><CalendarDays className="h-5 w-5 text-primary" /> 4-week study plan</h2>
                <span className="text-sm text-muted-foreground">{doneTasks}/{totalTasks} done</span>
              </div>
              <Progress value={pct} className="h-2 mb-4" />
              <div className="space-y-4">
                {roadmap.weeks.map((w) => (
                  <div key={w.week} className="rounded-xl border border-border bg-card p-5">
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <h3 className="font-semibold text-foreground">Week {w.week}: {w.goal}</h3>
                      <Badge variant="secondary">~{w.hours} hrs</Badge>
                    </div>
                    <ul className="space-y-2.5">
                      {w.tasks.map((t) => (
                        <li key={t.id} className="flex items-start gap-3">
                          <Checkbox id={t.id} checked={completed.includes(t.id)} onCheckedChange={(c) => toggleTask(t.id, c === true)} className="mt-0.5" />
                          <label htmlFor={t.id} className={`text-sm cursor-pointer ${completed.includes(t.id) ? "line-through text-muted-foreground" : "text-foreground"}`}>{t.text}</label>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>

            {/* Practice questions */}
            <section>
              <h2 className="text-lg font-semibold text-foreground mb-3 flex items-center gap-2"><HelpCircle className="h-5 w-5 text-primary" /> Practice questions</h2>
              <div className="rounded-xl border border-border bg-card divide-y divide-border">
                {roadmap.practice_questions.map((q, i) => (
                  <div key={i} className="p-4">
                    <div className="flex items-center gap-2 mb-1">
                      {q.topic && <Badge variant="secondary">{q.topic}</Badge>}
                      <Badge variant="outline" className="capitalize">{q.difficulty}</Badge>
                    </div>
                    <p className="text-sm text-foreground">{i + 1}. {q.question}</p>
                  </div>
                ))}
              </div>
              <Link to="/interview" className="inline-block mt-3 text-sm text-primary hover:underline">Practise these in a new mock interview →</Link>
            </section>

            {/* Resources */}
            <section>
              <h2 className="text-lg font-semibold text-foreground mb-1 flex items-center gap-2"><BookOpen className="h-5 w-5 text-primary" /> Learning resources</h2>
              <p className="text-xs text-muted-foreground mb-3">Each link opens a search for that topic, so you always get current, working results.</p>
              <div className="grid gap-3 md:grid-cols-2">
                {roadmap.resources.map((r, i) => (
                  <a key={i} href={resourceLink(r)} target="_blank" rel="noopener noreferrer" className="rounded-xl border border-border bg-card p-4 hover:border-primary/50 transition-colors block">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-primary capitalize">{resourceIcon[r.type]} {r.type}</span>
                      <ExternalLink className="h-3.5 w-3.5 text-muted-foreground" />
                    </div>
                    <p className="text-sm font-medium text-foreground">{r.title}</p>
                    <p className="text-xs text-muted-foreground mt-1">{[r.platform, r.topic].filter(Boolean).join(" • ")}</p>
                  </a>
                ))}
              </div>
            </section>
          </motion.div>
        )}
      </main>
    </div>
  );
};

export default RoadmapPage;