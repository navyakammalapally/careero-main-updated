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

const str = (v: unknown, max = 400) => String(v ?? "").trim().slice(0, max);
const arr = (v: unknown) => (Array.isArray(v) ? v : []);
const oneOf = <T extends string>(v: unknown, allowed: T[], fallback: T): T => {
  const s = String(v ?? "").toLowerCase().trim() as T;
  return allowed.includes(s) ? s : fallback;
};

// Turns the raw AI JSON into a safe, fixed shape. Task ids are generated here, not by the AI.
const normalizeRoadmap = (raw: any) => {
  const focus_areas = arr(raw?.focus_areas).slice(0, 6).map((f: any) => ({
    topic: str(f?.topic, 80),
    priority: oneOf(f?.priority, ["high", "medium", "low"], "medium"),
    reason: str(f?.reason, 300),
  })).filter((f) => f.topic);

  const weeks = arr(raw?.weeks).slice(0, 6).map((w: any, wi: number) => ({
    week: wi + 1,
    goal: str(w?.goal, 160),
    hours: Math.max(1, Math.min(40, Math.round(Number(w?.hours) || 6))),
    tasks: arr(w?.tasks).slice(0, 6).map((t: any, ti: number) => ({
      id: `w${wi + 1}-t${ti + 1}`,
      text: str(typeof t === "string" ? t : t?.text, 220),
    })).filter((t) => t.text),
  })).filter((w) => w.tasks.length > 0);

  const practice_questions = arr(raw?.practice_questions).slice(0, 12).map((q: any) => ({
    topic: str(q?.topic, 80),
    difficulty: oneOf(q?.difficulty, ["easy", "medium", "hard"], "medium"),
    question: str(q?.question, 400),
  })).filter((q) => q.question);

  // The AI gives a title + search query only. It never gives URLs (it can invent them).
  const resources = arr(raw?.resources).slice(0, 12).map((r: any) => ({
    type: oneOf(r?.type, ["video", "course", "article", "practice"], "article"),
    title: str(r?.title, 140),
    platform: str(r?.platform, 40),
    query: str(r?.query || r?.title, 120),
    topic: str(r?.topic, 80),
  })).filter((r) => r.title);

  return { summary: str(raw?.summary, 500), focus_areas, weeks, practice_questions, resources };
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const body = await req.json();
    const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
    if (!GEMINI_API_KEY) {
      return json({ error: "GEMINI_API_KEY secret is missing. Add it in Supabase → Edge Functions → Secrets." }, 500);
    }

    const role = str(body.role, 80);
    if (!role) return json({ error: "Missing interview role." }, 400);

    const company = str(body.company, 60);
    const scores = body.scores && typeof body.scores === "object" ? body.scores : null;
    const evaluation = str(body.evaluation_text, 3500);
    const transcript = arr(body.transcript).slice(-14)
      .map((m: any) => `${m?.role === "assistant" ? "Interviewer" : "Candidate"}: ${str(m?.content, 600)}`)
      .join("\n");
    const resume = body.resume && typeof body.resume === "object" ? body.resume : null;
    const github = body.github && typeof body.github === "object" ? body.github : null;

    if (!scores && !evaluation && !transcript) {
      return json({ error: "There is no interview data yet. Complete a mock interview first." }, 422);
    }

    const evidence = [
      `Target role: ${role}${company && company !== "general" ? ` at ${company}` : ""}`,
      scores ? `Interview scores (0-100): ${JSON.stringify(scores)}` : "Interview scores: not available",
      evaluation ? `Interviewer's final evaluation:\n${evaluation}` : "",
      transcript ? `Interview transcript (latest part):\n${transcript}` : "",
      resume ? `Resume analysis: skills ${JSON.stringify(arr(resume.skills).slice(0, 25))}; gaps to improve ${JSON.stringify(arr(resume.improvements).slice(0, 8))}` : "",
      github ? `GitHub portfolio: skills shown ${JSON.stringify(arr(github.skills).slice(0, 20))}; improvements ${JSON.stringify(arr(github.improvements).slice(0, 6))}` : "",
    ].filter(Boolean).join("\n\n");

    const prompt = `You are a career coach building a personalised preparation roadmap for a candidate after a mock interview. Base EVERYTHING on the evidence below. Do not invent weaknesses that the evidence does not support. Prioritise the lowest scores and the mistakes or gaps visible in the transcript and evaluation.

EVIDENCE
${evidence}

Return ONLY a JSON object, no markdown, matching EXACTLY:
{
  "summary": "2-3 sentences: where the candidate stands and what to focus on",
  "focus_areas": [{ "topic": "string", "priority": "high|medium|low", "reason": "why, citing the evidence" }],
  "weeks": [{ "goal": "string", "hours": 8, "tasks": ["string"] }],
  "practice_questions": [{ "topic": "string", "difficulty": "easy|medium|hard", "question": "string" }],
  "resources": [{ "type": "video|course|article|practice", "title": "string", "platform": "string", "query": "string", "topic": "string" }]
}

Rules:
- focus_areas: 3-5 items, most important first, specific to the ${role} role.
- weeks: EXACTLY 4 weeks, progressive (fundamentals first, then applied practice, then mock/timed practice). 3-5 concrete, doable tasks per week (e.g. "Solve 5 array/hashmap problems and explain each aloud"). hours is a realistic weekly estimate.
- practice_questions: exactly 8 real interview-style questions for this role that target the weak areas. Mix difficulties.
- resources: 8-10 items covering all four types. Do NOT write URLs. "title" describes what to look for; "query" is the exact search phrase to find it; "platform" is where it is commonly found (YouTube, Coursera, Udemy, LeetCode, HackerRank, GeeksforGeeks, freeCodeCamp, official docs, etc.). Only name a specific course or channel if it is very well known; otherwise stay generic.
- Keep every string concise.`;

    const MODEL = "gemini-2.5-flash";
    const aiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.4,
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
    const text = (aiData.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
    const clean = text.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```\s*$/i, "").trim();

    let parsed: any;
    try {
      parsed = JSON.parse(clean);
    } catch {
      console.error("JSON parse failed:", clean.slice(0, 300));
      return json({ error: "The AI response could not be read. Please try again." }, 502);
    }

    const roadmap = normalizeRoadmap(parsed);
    if (roadmap.weeks.length === 0) {
      return json({ error: "The AI returned an empty study plan. Please try again." }, 502);
    }
    return json({ roadmap });
  } catch (e) {
    console.error("Unhandled error:", e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});