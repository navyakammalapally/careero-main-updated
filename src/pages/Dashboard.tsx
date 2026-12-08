import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Activity, BookOpen, Clock, TrendingUp, Loader2, Target, ArrowRight,Trash2,ListChecks, Github } from "lucide-react";
import { Link } from "react-router-dom";
import Navbar from "@/components/Navbar";
import StatCard from "@/components/StatCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import {
  RadarChart, PolarGrid, PolarAngleAxis, PolarRadiusAxis, Radar,
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, BarChart, Bar
} from "recharts";

interface Session {
  id: string;
  role: string;
  status: string;
  created_at: string;
  resume_analysis: any;
  scores: any;
  messages: any[];
}
interface GitHubScore {
  id: string;
  github_username: string;
  portfolio_score: number;
  created_at: string;
}

interface RoadmapSummary { session_id: string; role: string; roadmap: any; completed: string[]; }

const Dashboard = () => {
  const { user } = useAuth();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [ghScores, setGhScores] = useState<GitHubScore[]>([]);
  const [latestRoadmap, setLatestRoadmap] = useState<RoadmapSummary | null>(null);
const [showAllGh, setShowAllGh] = useState(false);

  useEffect(() => {
    if (!user) return;
    const load = async () => {
  const { data } = await (supabase as any)
    .from("interview_sessions")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });
  setSessions(data || []);

  const { data: gh } = await (supabase as any)
    .from("github_analyses")
    .select("id, github_username, portfolio_score, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: true });
  setGhScores(gh || []);

  const { data: rm } = await (supabase as any)
    .from("roadmaps")
    .select("session_id, role, roadmap, completed")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  setLatestRoadmap(rm || null);

  setLoading(false);
};
    load();
  }, [user]);

  const completed = sessions.filter((s) => s.status === "completed");
  const inProgress = sessions.filter((s) => s.status === "in_progress");
  const uniqueRoles = new Set(sessions.map((s) => s.role)).size;

  // Calculate scores from sessions that have them
  const scoredSessions = sessions.filter(s => s.scores?.overall || s.resume_analysis?.overall_score);
  const avgScore = scoredSessions.length
    ? Math.round(scoredSessions.reduce((a, s) => a + (s.scores?.overall || s.resume_analysis?.overall_score || 0), 0) / scoredSessions.length)
    : 0;

  // Aggregate skill scores across all scored sessions
  const aggregateSkills = () => {
    const skills: Record<string, { total: number; count: number }> = {};
    sessions.forEach(s => {
      const scoreData = s.scores || s.resume_analysis?.scores;
      if (!scoreData) return;
      Object.entries(scoreData).forEach(([key, val]) => {
        if (typeof val === "number" && key !== "overall") {
          const label = key.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());
          if (!skills[label]) skills[label] = { total: 0, count: 0 };
          skills[label].total += val;
          skills[label].count += 1;
        }
      });
    });
    return Object.entries(skills).map(([subject, { total, count }]) => ({
      subject,
      score: Math.round(total / count),
      fullMark: 100,
    }));
  };

  // Build progress trend from sessions (oldest first)
  const trendData = [...sessions]
    .reverse()
    .map((s, i) => ({
      session: `S${i + 1}`,
      score: s.scores?.overall || s.resume_analysis?.overall_score || 0,
      role: s.role,
    }))
    .filter(d => d.score > 0);

  // Role breakdown
  const roleBreakdown = () => {
    const roles: Record<string, { total: number; count: number }> = {};
    sessions.forEach(s => {
      const score = s.scores?.overall || s.resume_analysis?.overall_score;
      if (!score) return;
      if (!roles[s.role]) roles[s.role] = { total: 0, count: 0 };
      roles[s.role].total += score;
      roles[s.role].count += 1;
    });
    return Object.entries(roles).map(([name, { total, count }]) => ({
      name,
      score: Math.round(total / count),
    }));
  };

  const radarData = aggregateSkills();
  const roleData = roleBreakdown();

  const ghTrend = ghScores.map((g) => ({
  label: new Date(g.created_at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
  score: g.portfolio_score,
}));
const latestGh = ghScores[ghScores.length - 1];
const ghChange = ghScores.length >= 2 ? latestGh.portfolio_score - ghScores[ghScores.length - 2].portfolio_score : null;

const ghHistory = [...ghScores].reverse();
const ghShown = showAllGh ? ghHistory : ghHistory.slice(0, 5);
const rmTasks: any[] = latestRoadmap ? (latestRoadmap.roadmap?.weeks || []).flatMap((w: any) => w.tasks || []) : [];
const rmDone = latestRoadmap ? rmTasks.filter((t) => (latestRoadmap.completed || []).includes(t.id)).length : 0;
const rmPct = rmTasks.length ? Math.round((rmDone / rmTasks.length) * 100) : 0;

const deleteGh = async (id: string) => {
  if (!window.confirm("Delete this GitHub analysis?")) return;
  const { error } = await (supabase as any).from("github_analyses").delete().eq("id", id);
  if (!error) setGhScores((prev) => prev.filter((g) => g.id !== id));
};

  const readinessLabel = avgScore >= 80 ? "Interview Ready" : avgScore >= 60 ? "Getting There" : avgScore > 0 ? "Needs Work" : "Not Yet Scored";
  const readinessColor = avgScore >= 80 ? "text-green-500" : avgScore >= 60 ? "text-yellow-500" : avgScore > 0 ? "text-orange-500" : "text-muted-foreground";

  if (loading) {
    return (
      <div className="min-h-screen bg-background">
        <Navbar />
        <div className="flex items-center justify-center pt-32">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <Navbar />
      <main className="container mx-auto px-6 pt-24 pb-16">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
          <h1 className="text-3xl font-bold text-foreground">Dashboard</h1>
          <p className="mt-1 text-muted-foreground">Track your interview preparation progress</p>
        </motion.div>

        {/* Overall Readiness Banner */}
        <motion.div
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ delay: 0.1 }}
          className="mt-8 rounded-xl border border-border bg-card p-8 flex flex-col md:flex-row items-center gap-6"
        >
          <div className="relative">
            <div className="inline-flex items-center justify-center rounded-full gradient-primary h-28 w-28">
              <span className="text-3xl font-bold text-primary-foreground">{avgScore > 0 ? `${avgScore}%` : "—"}</span>
            </div>
          </div>
          <div className="flex-1 text-center md:text-left">
            <h2 className="text-xl font-semibold text-foreground">Overall Readiness</h2>
            <p className={`text-sm font-medium mt-1 ${readinessColor}`}>{readinessLabel}</p>
            {avgScore > 0 && (
              <div className="mt-3 max-w-xs">
                <Progress value={avgScore} className="h-2" />
              </div>
            )}
            {avgScore === 0 && (
              <p className="text-xs text-muted-foreground mt-2">Complete an interview to see your readiness score</p>
            )}
          </div>
          <Link to="/interview">
            <Button className="gradient-primary text-primary-foreground border-0 hover:opacity-90 gap-2">
              <Target className="h-4 w-4" /> Start Interview <ArrowRight className="h-4 w-4" />
            </Button>
          </Link>
        </motion.div>

        {/* Stats */}
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Avg. Score" value={avgScore ? `${avgScore}%` : "—"} icon={<TrendingUp className="h-5 w-5" />} />
          <StatCard label="Total Sessions" value={sessions.length} icon={<Activity className="h-5 w-5" />} />
          <StatCard label="Completed" value={completed.length} icon={<Clock className="h-5 w-5" />} />
          <StatCard label="Roles Practiced" value={uniqueRoles} icon={<BookOpen className="h-5 w-5" />} />
        </div>

        {/* Charts Row */}
        {(radarData.length > 0 || trendData.length > 0 || roleData.length > 0) && (
          <div className="mt-8 grid gap-6 lg:grid-cols-2">
            {/* Skills Radar */}
            {radarData.length >= 3 && (
              <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }} className="rounded-xl border border-border bg-card p-6">
                <h3 className="mb-4 text-sm font-semibold text-foreground">Skills Overview</h3>
                <ResponsiveContainer width="100%" height={280}>
                  <RadarChart data={radarData}>
                    <PolarGrid stroke="hsl(var(--border))" />
                    <PolarAngleAxis dataKey="subject" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} />
                    <PolarRadiusAxis angle={30} domain={[0, 100]} tick={false} axisLine={false} />
                    <Radar name="Score" dataKey="score" stroke="hsl(var(--primary))" fill="hsl(var(--primary))" fillOpacity={0.2} strokeWidth={2} />
                  </RadarChart>
                </ResponsiveContainer>
              </motion.div>
            )}

            {/* Progress Trend */}
            {trendData.length >= 2 && (
              <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="rounded-xl border border-border bg-card p-6">
                <h3 className="mb-4 text-sm font-semibold text-foreground">Progress Trend</h3>
                <ResponsiveContainer width="100%" height={280}>
                  <AreaChart data={trendData}>
                    <defs>
                      <linearGradient id="colorScore" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" />
                    <XAxis dataKey="session" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} />
                    <YAxis domain={[0, 100]} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} />
                    <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "8px", color: "hsl(var(--foreground))" }} />
                    <Area type="monotone" dataKey="score" stroke="hsl(var(--primary))" fill="url(#colorScore)" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </motion.div>
            )}

            {/* Role Breakdown */}
            {roleData.length > 0 && (
              <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }} className="rounded-xl border border-border bg-card p-6 lg:col-span-2">
                <h3 className="mb-4 text-sm font-semibold text-foreground">Score by Role</h3>
                <ResponsiveContainer width="100%" height={Math.max(200, roleData.length * 50)}>
                  <BarChart data={roleData} layout="vertical">
                    <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" domain={[0, 100]} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} />
                    <YAxis type="category" dataKey="name" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} width={150} />
                    <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "8px", color: "hsl(var(--foreground))" }} />
                    <Bar dataKey="score" fill="hsl(var(--primary))" radius={[0, 6, 6, 0]} barSize={20} />
                  </BarChart>
                </ResponsiveContainer>
              </motion.div>
            )}
          </div>
        )}

        {/* GitHub Portfolio Score */}
<motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.35 }} className="mt-8 rounded-xl border border-border bg-card p-6">
  <div className="flex items-center justify-between mb-4">
    <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
      <Github className="h-4 w-4 text-primary" /> GitHub Portfolio Score
    </h3>
    <Link to="/github">
      <Button variant="outline" size="sm">{latestGh ? "Analyze again" : "Analyze GitHub"}</Button>
    </Link>
  </div>

  {!latestGh ? (
    <p className="text-sm text-muted-foreground">No GitHub analysis yet. Analyze your profile to track your portfolio score over time.</p>
  ) : (
    <>
      <div className="grid gap-6 md:grid-cols-[200px_1fr] items-center">
        <div className="text-center">
          <div className="text-5xl font-extrabold text-primary">{latestGh.portfolio_score}</div>
          <p className="text-xs text-muted-foreground mt-1">@{latestGh.github_username}</p>
          {ghChange !== null && (
            <p className={`text-sm font-medium mt-2 ${ghChange > 0 ? "text-green-500" : ghChange < 0 ? "text-red-500" : "text-muted-foreground"}`}>
              {ghChange > 0 ? `▲ +${ghChange}` : ghChange < 0 ? `▼ ${ghChange}` : "No change"} since last time
            </p>
          )}
        </div>
        {ghTrend.length >= 2 ? (
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart data={ghTrend}>
              <defs>
                <linearGradient id="colorGh" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="hsl(var(--primary))" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="hsl(var(--border))" strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10 }} />
              <YAxis domain={[0, 100]} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} />
              <Tooltip contentStyle={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "8px", color: "hsl(var(--foreground))" }} />
              <Area type="monotone" dataKey="score" stroke="hsl(var(--primary))" fill="url(#colorGh)" strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
        ) : (
          <p className="text-sm text-muted-foreground">Analyze again after improving your repos to see your score trend here.</p>
        )}
      </div>

      {/* History */}
      <div className="mt-6 border-t border-border pt-4">
        <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">Past analyses</h4>
        <ul className="divide-y divide-border">
          {ghShown.map((g) => (
            <li key={g.id} className="flex items-center justify-between gap-3 py-2.5">
              <Link to={`/github?analysis=${g.id}`} className="flex-1 min-w-0 hover:underline">
                <span className="text-sm font-medium text-foreground">@{g.github_username}</span>
                <span className="text-xs text-muted-foreground ml-2">{new Date(g.created_at).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
              </Link>
              <span className="text-sm font-bold text-primary">{g.portfolio_score}</span>
              <Link to={`/github?analysis=${g.id}`}><Button variant="ghost" size="sm">View</Button></Link>
              <Button variant="ghost" size="icon" onClick={() => deleteGh(g.id)} aria-label="Delete analysis">
                <Trash2 className="h-4 w-4 text-muted-foreground" />
              </Button>
            </li>
          ))}
        </ul>
        {ghHistory.length > 5 && (
          <Button variant="link" size="sm" className="px-0" onClick={() => setShowAllGh((v) => !v)}>
            {showAllGh ? "Show fewer" : `Show all ${ghHistory.length}`}
          </Button>
        )}
      </div>
    </>
  )}
</motion.div>

{/* Study Roadmap progress */}
<motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }} className="mt-8 rounded-xl border border-border bg-card p-6">
  <div className="flex items-center justify-between mb-4">
    <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
      <ListChecks className="h-4 w-4 text-primary" /> Study Roadmap
    </h3>
    <Link to={latestRoadmap ? `/roadmap?session=${latestRoadmap.session_id}` : "/roadmap"}>
      <Button variant="outline" size="sm">{latestRoadmap ? "Open roadmap" : "Build roadmap"}</Button>
    </Link>
  </div>
  {!latestRoadmap ? (
    <p className="text-sm text-muted-foreground">No roadmap yet. Finish a mock interview, then build a 4-week plan based on your weak areas.</p>
  ) : (
    <div>
      <div className="flex items-end justify-between mb-2">
        <div>
          <p className="text-sm text-foreground font-medium">{latestRoadmap.role}</p>
          <p className="text-xs text-muted-foreground">{rmDone} of {rmTasks.length} tasks completed</p>
        </div>
        <span className="text-2xl font-bold text-primary">{rmPct}%</span>
      </div>
      <div className="h-2 rounded-full bg-muted overflow-hidden">
        <div className="h-full gradient-primary" style={{ width: `${rmPct}%` }} />
      </div>
    </div>
  )}
</motion.div>

        {/* Recent Sessions */}
        {sessions.length === 0 ? (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mt-16 text-center">
            <p className="text-muted-foreground mb-4">No interview sessions yet. Start your first one!</p>
            <Link to="/interview">
              <Button className="gradient-primary text-primary-foreground border-0 hover:opacity-90">
                Start Interview
              </Button>
            </Link>
          </motion.div>
        ) : (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
            className="mt-8 rounded-xl border border-border bg-card p-6"
          >
            <h3 className="mb-4 text-sm font-semibold text-foreground">Recent Sessions</h3>
            <div className="space-y-3">
              {sessions.slice(0, 10).map((s) => (
                <Link key={s.id} to={`/results?session=${s.id}`}>
                  <div className="flex items-center justify-between rounded-lg bg-muted/50 px-4 py-3 hover:bg-muted transition-colors">
                    <div>
                      <p className="text-sm font-medium text-foreground">{s.role}</p>
                      <p className="text-xs text-muted-foreground">{new Date(s.created_at).toLocaleDateString()}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      {(s.scores?.overall || s.resume_analysis?.overall_score) ? (
                        <span className="text-sm font-bold text-primary">{s.scores?.overall || s.resume_analysis?.overall_score}%</span>
                      ) : null}
                      <Badge variant={s.status === "completed" ? "secondary" : "outline"} className="text-xs capitalize">
                        {s.status.replace("_", " ")}
                      </Badge>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </motion.div>
        )}
      </main>
    </div>
  );
};

export default Dashboard;
