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

// ═══════════════════════════════════════════════════════════
//  SCORING RULES: change these numbers to change the scoring
// ═══════════════════════════════════════════════════════════
const WEIGHTS = { technical: 0.30, problem_solving: 0.20, communication: 0.20, behavioural: 0.15, confidence: 0.15 };
const VERDICTS: [number, string][] = [[80, "Strong Hire"], [65, "Hire"], [50, "Maybe"]]; // below the last = "No Hire"
const MIN_ANSWERS = 2;           // need at least this many answers to score
const IDEAL_WORDS = [40, 200];   // an answer inside this word range gets full length points
// ═══════════════════════════════════════════════════════════

const clamp = (v: number, min = 0, max = 100) => Math.max(min, Math.min(max, v));
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const countMatches = (text: string, re: RegExp) => (text.match(re) || []).length;
const wordCount = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;

const FILLERS = /\b(um+|uh+|erm?|you know|kind of|sort of|i mean|basically)\b/gi;
const HEDGES = /\b(i think|maybe|i guess|not sure|probably|might be|i believe|perhaps)\b/gi;
const NON_ANSWER = /\b(i don'?t know|no idea|can'?t remember|skip this|i'?ll pass|not sure about this)\b/i;

const lengthScore = (w: number) =>
  w < 15 ? 20 : w < 30 ? 50 : w < IDEAL_WORDS[0] ? 75 : w <= IDEAL_WORDS[1] ? 100 : w <= 300 ? 85 : 70;

type Rubric = {
  n: number;
  type: "intro" | "technical" | "behavioural";
  accuracy: number;
  depth: number;
  structure: number;
  problem_solving: number | null;
  star: number | null;
  reason: string;
};

const computeScores = (answers: string[], rubric: Rubric[]) => {
  // ── Measured from the candidate's own words ──
  const words = answers.map(wordCount);
  const totalWords = Math.max(1, words.reduce((a, b) => a + b, 0));
  const fillerRate = (answers.reduce((n, a) => n + countMatches(a, FILLERS), 0) / totalWords) * 100;
  const hedgeRate = (answers.reduce((n, a) => n + countMatches(a, HEDGES), 0) / totalWords) * 100;
  const nonAnswers = answers.filter((a, i) => NON_ANSWER.test(a) && words[i] < 40).length;
  const fillerScore = clamp(100 - fillerRate * 15);
  const hedgeScore = clamp(100 - hedgeRate * 10);
  const lenScore = avg(words.map(lengthScore));

  // ── From the AI's per-answer rubric (each 0-5, so x20 = 0-100) ──
  const technicalAnswers = rubric.filter((r) => r.type === "technical");
  const techPool = technicalAnswers.length ? technicalAnswers : rubric;
  const technical = avg(techPool.map((r) => (r.accuracy * 0.6 + r.depth * 0.4) * 20));

  const psVals = rubric.filter((r) => r.problem_solving !== null).map((r) => (r.problem_solving as number) * 20);
  const problem = psVals.length ? avg(psVals) : avg(techPool.map((r) => r.accuracy * 20));

  const starVals = rubric.filter((r) => r.star !== null).map((r) => (r.star as number) * 20);
  const behavioural = starVals.length ? avg(starVals) : avg(rubric.map((r) => ((r.structure + r.depth) / 2) * 20));

  const structure = avg(rubric.map((r) => r.structure * 20));
  const communication = 0.5 * structure + 0.25 * lenScore + 0.25 * fillerScore;
  const confidence = 0.4 * hedgeScore + 0.3 * fillerScore + 0.3 * lenScore - nonAnswers * 15;

  const r = (v: number) => Math.round(clamp(v));
  const out = {
    technical_skills: r(technical),
    communication: r(communication),
    confidence: r(confidence),
    problem_solving: r(problem),
    behavioural_fit: r(behavioural),
  };
  const overall = r(
    WEIGHTS.technical * out.technical_skills +
    WEIGHTS.problem_solving * out.problem_solving +
    WEIGHTS.communication * out.communication +
    WEIGHTS.behavioural * out.behavioural_fit +
    WEIGHTS.confidence * out.confidence
  );
  const verdict = (VERDICTS.find(([min]) => overall >= min) || [0, "No Hire"])[1];

  return {
    ...out,
    overall,
    verdict,
    breakdown: {
      answered: answers.length,
      weights: WEIGHTS,
      delivery: {
        avg_words_per_answer: Math.round(avg(words)),
        filler_words_per_100: Math.round(fillerRate * 10) / 10,
        hedging_per_100: Math.round(hedgeRate * 10) / 10,
        non_answers: nonAnswers,
      },
      answers: rubric.map((q, i) => ({ ...q, words: words[i] })),
    },
  };
};

const toInt05 = (v: unknown, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.min(5, Math.round(n))) : fallback;
};
const toNullable05 = (v: unknown) => (v === null || v === undefined || v === "" ? null : toInt05(v, 3));

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const body = await req.json();
    const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
    if (!GEMINI_API_KEY) {
      return json({ error: "GEMINI_API_KEY secret is missing. Add it in Supabase → Edge Functions → Secrets." }, 500);
    }

    const role = String(body.role || "").slice(0, 80);
    const company = String(body.company || "").slice(0, 60);
    const jd = String(body.job_description || "").slice(0, 2500);
    const messages: { role: string; content: string }[] = Array.isArray(body.messages) ? body.messages : [];

    // Pair every candidate answer with the interviewer message that came right before it
    const pairs: { question: string; answer: string }[] = [];
    messages.forEach((m, i) => {
      if (m.role === "user" && String(m.content || "").trim()) {
        const prev = messages[i - 1];
        pairs.push({
          question: prev && prev.role === "assistant" ? String(prev.content).slice(0, 700) : "(question not available)",
          answer: String(m.content).slice(0, 2500),
        });
      }
    });

    if (pairs.length < MIN_ANSWERS) {
      return json({ error: `At least ${MIN_ANSWERS} answers are needed to score an interview.` }, 422);
    }

    const qaBlock = pairs
      .map((p, i) => `### Answer ${i + 1}\nInterviewer said before this answer:\n${p.question}\n\nCandidate's answer:\n${p.answer}`)
      .join("\n\n");

    const prompt = `You are a strict, fair interview assessor. Grade each candidate answer against the rubric below. Judge ONLY what the candidate actually said. Do not reward length, politeness or confident tone. Do not be generous.

Role: ${role}${company && company !== "general" ? ` | Company style: ${company}` : ""}
${jd ? `Job description:\n${jd}\n` : ""}
RUBRIC (integers 0-5 for every score):
0 = no answer / irrelevant / wrong, 1 = poor, 2 = weak, 3 = adequate, 4 = good, 5 = excellent (rare).
- type: "intro" (introduction / about yourself), "technical" (knowledge, coding, design, concepts) or "behavioural" (past experience, teamwork, situations).
- accuracy: is it correct and does it answer the question that was asked?
- depth: detail, reasoning, trade-offs, concrete examples.
- structure: clear, organised, easy to follow, to the point.
- problem_solving: approach, steps, edge cases, reasoning process. Use null if the question is not a problem-solving question.
- star: for behavioural questions only: does the answer cover Situation, Task, Action and Result? Use null otherwise.
- reason: ONE short sentence explaining the grade.
"I don't know" or an empty answer gets 0-1 on accuracy and depth.

${qaBlock}

Return ONLY a JSON object, no markdown:
{ "answers": [ { "n": 1, "type": "intro|technical|behavioural", "accuracy": 0, "depth": 0, "structure": 0, "problem_solving": null, "star": null, "reason": "string" } ] }
Include exactly ${pairs.length} entries, n = 1..${pairs.length}.`;

    const MODEL = "gemini-2.5-flash";
    const aiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 4096,
            responseMimeType: "application/json",
            thinkingConfig: { thinkingBudget: 0 },
          },
        }),
      }
    );

    if (!aiRes.ok) {
      const errText = await aiRes.text();
      console.error("Gemini error:", aiRes.status, errText.slice(0, 400));
      return json({ error: aiRes.status === 429 ? "AI rate limit. Wait 1 minute and try again." : `Gemini API error ${aiRes.status}` }, aiRes.status);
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

    const raw: any[] = Array.isArray(parsed?.answers) ? parsed.answers : [];
    const rubric: Rubric[] = pairs.map((_, i) => {
      const a = raw.find((x) => Number(x?.n) === i + 1) || raw[i] || {};
      const t = String(a.type || "").toLowerCase();
      return {
        n: i + 1,
        type: t === "intro" || t === "behavioural" ? (t as Rubric["type"]) : "technical",
        accuracy: toInt05(a.accuracy, 3),
        depth: toInt05(a.depth, 3),
        structure: toInt05(a.structure, 3),
        problem_solving: toNullable05(a.problem_solving),
        star: toNullable05(a.star),
        reason: String(a.reason || "").slice(0, 200),
      };
    });

    return json({ scores: computeScores(pairs.map((p) => p.answer), rubric) });
  } catch (e) {
    console.error("Unhandled error:", e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});