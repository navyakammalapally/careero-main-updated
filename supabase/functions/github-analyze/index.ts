import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

// Accepts "octocat", "@octocat", "github.com/octocat" or "https://github.com/octocat/repo"
const parseUsername = (input: string): string | null => {
  const cleaned = String(input || "")
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^(www\.)?github\.com\//i, "")
    .replace(/^@/, "")
    .split(/[/?#]/)[0];
  return /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i.test(cleaned) ? cleaned : null;
};


// ── Portfolio score: 70 points from measurable signals + 30 from an AI quality review ──
type Breakdown = { key: string; label: string; score: number; max: number; detail: string };

const computeScore = (i: {
  topRepos: { readmeLen: number; hasDescription: boolean; size: number; topics: string[]; languages: string[] }[];
  originalRepos: number;
  totalStars: number;
  pushes90d: number;
  monthsSinceLastPush: number;
  distinctLanguages: number;
  aiQuality: number | null; // 0-100 from the AI, null if unavailable
}): { total: number; breakdown: Breakdown[] } => {
  const n = Math.max(1, i.topRepos.length);
  const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
  const r1 = (v: number) => Math.round(v * 10) / 10;

  // 1. Documentation (20)
  const anyReadme = i.topRepos.filter((r) => r.readmeLen > 0).length;
  const goodReadme = i.topRepos.filter((r) => r.readmeLen >= 500).length;
  const withDesc = i.topRepos.filter((r) => r.hasDescription).length;
  const doc = clamp(20 * (0.4 * (anyReadme / n) + 0.4 * (goodReadme / n) + 0.2 * (withDesc / n)), 20);

  // 2. Activity (20): recent pushes (12) + how recently you last pushed (8)
  const pushPts = clamp((i.pushes90d / 20) * 12, 12);
  const m = i.monthsSinceLastPush;
  const recencyPts = m <= 1 ? 8 : m <= 3 ? 6 : m <= 6 ? 3 : m <= 12 ? 1 : 0;
  const act = pushPts + recencyPts;

  // 3. Project depth (20): number of original repos (8) + substantial repos (8) + stars (4)
  const substantial = i.topRepos.filter((r) => r.size >= 200).length;
  const depth = clamp((i.originalRepos / 8) * 8, 8) + clamp((substantial / 4) * 8, 8) + clamp((i.totalStars / 10) * 4, 4);

  // 4. Variety (10): languages (6) + distinct topics (4)
  const topicCount = new Set(i.topRepos.flatMap((r) => r.topics)).size;
  const variety = clamp((i.distinctLanguages / 4) * 6, 6) + clamp((topicCount / 5) * 4, 4);

  // 5. AI quality review (30)
  const quality = i.aiQuality === null ? 15 : clamp((i.aiQuality / 100) * 30, 30);

  const breakdown: Breakdown[] = [
    { key: "documentation", label: "Documentation", score: r1(doc), max: 20, detail: `${anyReadme}/${n} top repos have a README (${goodReadme} detailed); ${withDesc}/${n} have a description` },
    { key: "activity", label: "Activity", score: r1(act), max: 20, detail: `${i.pushes90d} pushes in the last 90 days; last push ${m < 1 ? "this month" : `${Math.round(m)} month(s) ago`}` },
    { key: "depth", label: "Project depth", score: r1(depth), max: 20, detail: `${i.originalRepos} original repos, ${substantial} substantial, ${i.totalStars} stars` },
    { key: "variety", label: "Variety", score: r1(variety), max: 10, detail: `${i.distinctLanguages} languages, ${topicCount} topics` },
    { key: "quality", label: "AI project review", score: r1(quality), max: 30, detail: i.aiQuality === null ? "AI review unavailable (neutral score used)" : `AI rated project quality ${Math.round(i.aiQuality)}/100` },
  ];
  const total = Math.max(0, Math.min(100, Math.round(breakdown.reduce((a, b) => a + b.score, 0))));
  return { total, breakdown };
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { username: rawUsername } = await req.json();
    const username = parseUsername(rawUsername);
    if (!username) return json({ error: "Please enter a valid GitHub username or profile link." }, 400);

    const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
    if (!GEMINI_API_KEY) {
      return json({ error: "GEMINI_API_KEY secret is missing. Add it in Supabase → Edge Functions → Secrets." }, 500);
    }

    // Optional: a GitHub token raises the API limit from 60 to 5000 requests/hour.
    const GITHUB_TOKEN = Deno.env.get("GITHUB_TOKEN");
    const ghHeaders: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "User-Agent": "careero-app",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(GITHUB_TOKEN ? { Authorization: `Bearer ${GITHUB_TOKEN}` } : {}),
    };
    const gh = (path: string, extra: Record<string, string> = {}) =>
      fetch(`https://api.github.com${path}`, { headers: { ...ghHeaders, ...extra } });

    // ── 1. Profile ──────────────────────────────────────────
    const userRes = await gh(`/users/${username}`);
    if (userRes.status === 404) return json({ error: `GitHub user "${username}" was not found.` }, 404);
    if (userRes.status === 403 || userRes.status === 429) {
      return json({ error: "GitHub's API limit was reached. Try again in a few minutes (or add a GITHUB_TOKEN secret)." }, 429);
    }
    if (!userRes.ok) return json({ error: `GitHub error ${userRes.status}` }, 502);
    const user = await userRes.json();

    // ── 2. Repositories ─────────────────────────────────────
    const reposRes = await gh(`/users/${username}/repos?per_page=100&sort=pushed&type=owner`);
    if (!reposRes.ok) return json({ error: `Could not read repositories (GitHub ${reposRes.status}).` }, 502);
    const repos: any[] = await reposRes.json();

    const original = repos.filter((r) => !r.fork);
    if (original.length === 0) {
      return json({ error: "This profile has no public original repositories to analyze (forks are ignored)." }, 422);
    }

    const now = Date.now();
    const monthsAgo = (d: string) => (now - new Date(d).getTime()) / (1000 * 60 * 60 * 24 * 30);

    // Pick the most meaningful repos: stars, recent activity, has a description, not empty
    const ranked = [...original]
      .map((r) => ({
        r,
        score:
          (r.stargazers_count || 0) * 3 +
          Math.max(0, 12 - monthsAgo(r.pushed_at)) +
          (r.description ? 2 : 0) +
          ((r.size || 0) > 0 ? 1 : -5),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map((x) => x.r);

    // ── 3. README + languages for the top repos ─────────────
    const details = await Promise.all(
      ranked.map(async (r) => {
        const [readmeRes, langRes] = await Promise.all([
          gh(`/repos/${username}/${r.name}/readme`, { Accept: "application/vnd.github.raw+json" }).catch(() => null),
          gh(`/repos/${username}/${r.name}/languages`).catch(() => null),
        ]);
        const readme = readmeRes && readmeRes.ok ? (await readmeRes.text()).slice(0, 1800) : "";
        const languages = langRes && langRes.ok ? Object.keys(await langRes.json()).slice(0, 5) : [];
        return {
          name: r.name,
          url: r.html_url,
          description: r.description || "",
          stars: r.stargazers_count || 0,
          forks: r.forks_count || 0,
          primary_language: r.language || "",
          languages,
          topics: r.topics || [],
          last_pushed: r.pushed_at,
          size: r.size || 0,
          has_readme: readme.length > 0,
          has_live_demo: !!r.homepage,
          readme,
        };
      })
    );

    // ── 4. Activity + overall stats (computed here, not by the AI) ──
    let recentPushEvents = 0;
    try {
      const evRes = await gh(`/users/${username}/events/public?per_page=100`);
      if (evRes.ok) {
        const events: any[] = await evRes.json();
        const cutoff = now - 90 * 24 * 60 * 60 * 1000;
        recentPushEvents = events.filter((e) => e.type === "PushEvent" && new Date(e.created_at).getTime() >= cutoff).length;
      }
    } catch { /* activity is optional */ }

    const langCount: Record<string, number> = {};
    for (const r of original) if (r.language) langCount[r.language] = (langCount[r.language] || 0) + 1;
    const topLanguages = Object.entries(langCount)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([name, repos]) => ({ name, repos }));

    const stats = {
      public_repos: user.public_repos ?? repos.length,
      original_repos: original.length,
      forked_repos: repos.length - original.length,
      followers: user.followers ?? 0,
      total_stars: original.reduce((s, r) => s + (r.stargazers_count || 0), 0),
      account_age_years: Math.max(0, Math.round(((now - new Date(user.created_at).getTime()) / (1000 * 60 * 60 * 24 * 365)) * 10) / 10),
      recent_push_events_90d: recentPushEvents,
      repos_with_description: original.filter((r) => r.description).length,
      top_languages: topLanguages,
    };

    const profile = {
      login: user.login,
      name: user.name || user.login,
      avatar_url: user.avatar_url,
      bio: user.bio || "",
      html_url: user.html_url,
    };

    // ── 5. AI analysis ──────────────────────────────────────
    const MODEL = "gemini-2.5-flash";
    const repoBlock = details
      .map(
        (d, i) => `#${i + 1} ${d.name}
Description: ${d.description || "(none)"}
Languages: ${d.languages.join(", ") || d.primary_language || "unknown"} | Stars: ${d.stars} | Forks: ${d.forks} | Topics: ${d.topics.join(", ") || "none"}
Last pushed: ${d.last_pushed} | README: ${d.has_readme ? "yes" : "NO"} | Live demo link: ${d.has_live_demo ? "yes" : "no"}
README excerpt:
${d.readme || "(no README)"}`
      )
      .join("\n\n---\n\n");

    const prompt = `You are a senior engineer reviewing a candidate's GitHub portfolio to prepare them for technical interviews. Use ONLY the evidence below. Never invent features, technologies or results that the data does not show. If the evidence is thin, say so.

GitHub profile: ${profile.name} (@${profile.login})
Bio: ${profile.bio || "(none)"}
Stats: ${JSON.stringify(stats)}

Top repositories:
${repoBlock}

Return ONLY a JSON object, no markdown, matching EXACTLY:
{
  "quality_score": 0,
  "summary": "string",
  "strengths": ["string"],
  "improvements": ["string"],
  "skills_detected": ["string"],
  "recommended_roles": ["string"],
  "projects": [
    {
      "name": "exact repository name from the list",
      "what_it_does": "string",
      "tech": ["string"],
      "quality_notes": "string",
      "suggestions": ["string"],
      "interview_questions": ["string"]
    }
  ]
}

Rules:
- quality_score is 0-100 and rates ONLY the quality of the projects themselves: ambition, technical depth, real-world usefulness and how clearly the READMEs explain the work. Do not factor in activity or repo counts (those are scored separately). Be fair, not generous: tutorial clones or empty repos are below 40.
- summary: 2-3 sentences about the overall profile.
- strengths: 3-5 specific points. improvements: 3-5 specific, actionable points (e.g. missing README, no tests, no demo link, inactive).
- skills_detected: technologies actually evidenced by the repos.
- recommended_roles: 2-4 job titles this portfolio supports.
- projects: one entry per repository listed, same names.
- interview_questions: exactly 3 per project, specific to THAT project's code/design/tech (architecture choices, trade-offs, challenges, scaling, testing), not generic.
- Keep every string concise.`;

    const aiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.3,
            maxOutputTokens: 8192,
            responseMimeType: "application/json",
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
      }
    );

    if (!aiRes.ok) {
      const errText = await aiRes.text();
      console.error("Gemini error:", aiRes.status, errText.slice(0, 400));
      let msg = `Gemini API error ${aiRes.status}`;
      if (aiRes.status === 429) msg = "AI rate limit. Wait 1 minute and try again.";
      return json({ error: msg }, aiRes.status);
    }

    const aiData = await aiRes.json();
    const raw = (aiData.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
    const clean = raw.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```\s*$/i, "").trim();

    let result: any;
    try {
      result = JSON.parse(clean);
    } catch {
      console.error("JSON parse failed:", clean.slice(0, 300));
      return json({ error: "The AI response could not be read. Please try again." }, 502);
    }

    const aiQ = Number(result.quality_score);
    const lastPush = Math.min(...original.map((r) => monthsAgo(r.pushed_at)));
    const { total, breakdown } = computeScore({
      topRepos: details.map((d) => ({
        readmeLen: d.readme.length,
        hasDescription: !!d.description,
        size: d.size,
        topics: d.topics,
        languages: d.languages,
      })),
      originalRepos: original.length,
      totalStars: stats.total_stars,
      pushes90d: stats.recent_push_events_90d,
      monthsSinceLastPush: Number.isFinite(lastPush) ? lastPush : 99,
      distinctLanguages: Object.keys(langCount).length,
      aiQuality: Number.isFinite(aiQ) && result.quality_score !== null && result.quality_score !== undefined ? aiQ : null,
    });

    const arr = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
    const projects = (Array.isArray(result.projects) ? result.projects : []).map((p: any) => {
      const match = details.find((d) => d.name === p.name);
      return {
        name: String(p.name || ""),
        url: match?.url || `https://github.com/${username}/${p.name}`,
        stars: match?.stars ?? 0,
        languages: match?.languages ?? [],
        what_it_does: String(p.what_it_does || ""),
        tech: arr(p.tech),
        quality_notes: String(p.quality_notes || ""),
        suggestions: arr(p.suggestions),
        interview_questions: arr(p.interview_questions),
      };
    });

    return json({
      profile,
      stats,
      analysis: {
        portfolio_score: total,
        score_breakdown: breakdown,
        summary: String(result.summary || ""),
        strengths: arr(result.strengths),
        improvements: arr(result.improvements),
        skills_detected: arr(result.skills_detected),
        recommended_roles: arr(result.recommended_roles),
        projects,
      },
    });
  } catch (e) {
    console.error("Unhandled error:", e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});