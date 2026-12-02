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

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { resumeContext, role, company, jobDescription } = await req.json();

    if (!resumeContext || !role) {
      return json({ error: "resumeContext and role are required" }, 400);
    }

    const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
    if (!GEMINI_API_KEY) {
      return json({ error: "GEMINI_API_KEY secret is missing. Add it in Supabase → Edge Functions → Secrets." }, 500);
    }

    const MODEL = "gemini-2.5-flash";
    const jd = String(jobDescription || "").slice(0, 6000);
    const hasJD = jd.trim().length >= 30;

    const target = hasJD
      ? `Job description:\n${jd}\n\n(Target role: ${role}${company ? ` at ${company}` : ""})`
      : `Target role: ${role}${company ? ` at ${company}` : ""}. No job description was given, so judge against the typical requirements of this role${company ? " at this company" : ""}.`;

    const prompt = `You are a fair, honest recruiter. Decide how suitable this candidate is for the target below, using ONLY the evidence in the candidate profile.

Candidate profile (extracted from their resume):
${String(resumeContext).slice(0, 6000)}

${target}

Return ONLY a JSON object, no markdown, matching EXACTLY:
{
  "verdict": "suitable | partially_suitable | not_suitable",
  "fit_score": 0,
  "reasons": ["string"],
  "missing_must_haves": ["string"],
  "transferable_strengths": ["string"],
  "closest_roles": ["string"]
}

Rules:
- First separate the must-have requirements (required skills, tools, degree, experience level) from nice-to-haves.
- suitable: meets nearly all must-haves (fit_score >= 70). partially_suitable: meets some, gaps are learnable (40-69). not_suitable: several must-haves missing or experience level far off (< 40).
- reasons: 2-4 short, specific, kind sentences. Be encouraging, never harsh.
- missing_must_haves: must-have requirements with NO evidence in the profile.
- transferable_strengths: real strengths from the profile that still help.
- closest_roles: 2-3 job titles that fit the profile better (empty array if suitable).
- Never invent skills the profile does not show.`;

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 2048, responseMimeType: "application/json" },
        }),
      }
    );

    if (!response.ok) {
      const errText = await response.text();
      console.error("Gemini error:", response.status, errText.slice(0, 400));
      let msg = `Gemini API error ${response.status}`;
      if (response.status === 429) msg = "Rate limit. Wait 1 minute and try again.";
      return json({ error: msg }, response.status);
    }

    const data = await response.json();
    const raw = (data.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();
    const clean = raw.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```\s*$/i, "").trim();

    let result: any;
    try {
      result = JSON.parse(clean);
    } catch {
      console.error("JSON parse failed:", clean.slice(0, 300));
      return json({ error: "The AI response could not be read. Please try again." }, 502);
    }

    const arr = (v: unknown) => (Array.isArray(v) ? v : []);
    const score = Math.max(0, Math.min(100, Math.round(Number(result.fit_score) || 0)));

    return json({
      verdict: score >= 70 ? "suitable" : score >= 40 ? "partially_suitable" : "not_suitable",
      fit_score: score,
      reasons: arr(result.reasons),
      missing_must_haves: arr(result.missing_must_haves),
      transferable_strengths: arr(result.transferable_strengths),
      closest_roles: arr(result.closest_roles),
    });
  } catch (e) {
    console.error("Unhandled error:", e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
