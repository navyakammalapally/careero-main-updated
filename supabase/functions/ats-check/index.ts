import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { normalizeResume, resumeToText } from "./resume.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const { resumeText, jobDescription, targetRole } = await req.json();

    if (!resumeText) {
      return new Response(JSON.stringify({ error: "No resume text provided" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY");
    if (!GEMINI_API_KEY) {
      return new Response(
        JSON.stringify({ error: "GEMINI_API_KEY secret is missing. Add it in Supabase → Edge Functions → Secrets." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const MODEL = "gemini-2.5-flash";
    let actualText = resumeText;

    // ── PDF handling (same pattern as analyze-resume) ─────────
    if (resumeText.startsWith("[PDF_BASE64]")) {
      const base64Data = resumeText.slice("[PDF_BASE64]".length);

      const extractResponse = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_API_KEY}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{
              parts: [
                { text: "Extract all text from this PDF resume. Return only plain text, no commentary." },
                { inline_data: { mime_type: "application/pdf", data: base64Data } },
              ],
            }],
            generationConfig: { temperature: 0, maxOutputTokens: 4096 },
          }),
        }
      );

      if (!extractResponse.ok) {
        const errText = await extractResponse.text();
        console.error("PDF extract error:", extractResponse.status, errText.slice(0, 300));
        return new Response(
          JSON.stringify({ error: "Failed to read PDF. Please upload your resume as a .txt file." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const extractData = await extractResponse.json();
      actualText = extractData.candidates?.[0]?.content?.parts?.[0]?.text || "";

      if (actualText.trim().length < 50) {
        return new Response(
          JSON.stringify({ error: "Could not read enough text from PDF. Please upload as .txt file." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    // ── Trim to avoid hitting input token limits ──────────────
    const trimmedResume = actualText.slice(0, 12000);
    const trimmedJD = (jobDescription || "").slice(0, 6000);

    const hasJD = trimmedJD.trim().length >= 30;
    const role = String(targetRole || "").trim().slice(0, 100);
    const hasTarget = hasJD || role.length > 1; // fit is judged against the JD, or else the target role

    const jdBlock = hasJD
      ? `\nJob Description to match against:\n${trimmedJD}\n${role ? `Target role: ${role}\n` : ""}\nCompare the resume's keywords, skills, and phrasing against this job description specifically.`
      : role.length > 1
      ? `\nNo job description was provided. Target role: ${role}. Compare the resume against the typical requirements of this role.`
      : `\nNo job description or target role was provided — evaluate general ATS compatibility only. Set "fit" to null.`;

    const fitRules = hasTarget
      ? `- fit: judge how SUITABLE the candidate is for ${hasJD ? "THIS job description" : `the role "${role}" (use the typical requirements of that role)`}, independent of formatting.
  - First separate the JD's must-have requirements (required skills, tools, degree, experience level) from nice-to-haves.
  - verdict: "suitable" (meets nearly all must-haves), "partially_suitable" (meets some must-haves, gaps are learnable), or "not_suitable" (several must-haves missing or experience level far off).
  - fit_score: integer 0-100. Must agree with verdict: suitable >= 70, partially_suitable 40-69, not_suitable < 40.
  - reasons: 2-4 short, specific, kind sentences explaining the verdict (e.g. "The role needs 3+ years of Java backend work; the resume shows only academic projects.").
  - missing_must_haves: must-have requirements with NO evidence in the resume.
  - transferable_strengths: real strengths from the resume that still help for this role.
  - closest_roles: 2-3 job titles the resume fits better (only if verdict is not "suitable"; otherwise empty array).
  - Judge ONLY from evidence in the resume. Never assume or invent skills.`
      : `- fit: must be null because no job description or target role was given.`;

    const prompt = `You are an ATS (Applicant Tracking System) resume screening simulator, similar to systems used by Workday, Taleo, and Greenhouse, and also a fair, honest recruiter. Analyze this resume.
${jdBlock}

Return ONLY a JSON object, no markdown, no explanation, matching EXACTLY this structure:
{
  "ats_score": 0,
  "sections_detected": ["string"],
  "sections_missing": ["string"],
  "formatting_issues": [{"issue": "string", "severity": "high|medium|low", "fix": "string"}],
  "keyword_analysis": {
    "matched_keywords": ["string"],
    "missing_keywords": ["string"]
  },
  "fit": null,
  "suggestions": ["string"],
  "formatting_changes": ["string"],
  "resume_data": {
    "name": "string",
    "headline": "string",
    "contact": {"email": "", "phone": "", "location": "", "linkedin": "", "github": "", "website": ""},
    "summary": "string",
    "skills": [{"category": "string", "items": ["string"]}],
    "experience": [{"title": "", "company": "", "location": "", "start": "MM/YYYY", "end": "MM/YYYY or Present", "bullets": ["string"]}],
    "projects": [{"name": "", "tech": ["string"], "bullets": ["string"]}],
    "education": [{"degree": "", "institution": "", "location": "", "start": "YYYY", "end": "YYYY", "score": ""}],
    "certifications": ["string"],
    "achievements": ["string"]
  }
}

Rules:
- ats_score: integer 0-100 reflecting ONLY how well an ATS would parse and rank this resume's structure and formatting. It is NOT a measure of suitability.
- sections_detected/sections_missing: check for Contact Info, Summary, Experience, Education, Skills, Certifications, Projects
- formatting_issues: flag things ATS systems struggle with — tables, columns, graphics/icons in text, headers/footers, non-standard section titles, missing dates, inconsistent date formats, missing email/phone/LinkedIn, long paragraphs instead of bullets, resume longer than 2 pages for a fresher, odd characters. Each item needs a short "issue", a "severity", and a concrete "fix" the candidate can apply. Return an empty array if there are none.
- keyword_analysis: if a job description was given, compare against it; otherwise infer likely target-role keywords from the resume itself
${fitRules}
- suggestions: 4-6 concrete, actionable fixes, ordered by impact
- resume_data: the SAME resume re-organised into a clean, standard, ATS-friendly structure. Every resume must come out in this one consistent format.
  - Copy facts exactly from the resume. Do NOT fabricate experience, employers, dates, degrees, scores, links or skills. Use "" or [] for anything the resume does not contain.
  - name, contact: copy as written. headline: a short professional title taken from the resume or the target role; "" if unclear.
  - summary: 2-3 sentences built only from facts in the resume. If a job description or target role was given, use its keywords only where the resume genuinely supports them. "" if the resume has too little to summarise.
  - skills: group into categories such as "Languages", "Frameworks & Libraries", "Databases", "Tools & Cloud", "Core Concepts". Do not list a skill that is not in the resume.
  - experience: most recent first. Each bullet starts with a strong action verb, one line each, keeping any numbers or metrics that exist. Never invent metrics.
  - projects: name, technologies used, and 1-3 bullets each.
  - education: most recent first; put CGPA/percentage in "score" exactly as written.
  - dates: MM/YYYY (or YYYY when only a year is given); use "Present" for current roles.
- formatting_changes: 3-8 short statements of what you standardised in resume_data compared with the original (e.g. "Standardised section headings", "Converted dates to MM/YYYY", "Rewrote bullets to start with action verbs", "Grouped skills by category"). Only list changes you actually made.

Resume:
${trimmedResume}`;

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: 16384,
            responseMimeType: "application/json",
          },
        }),
      }
    );

    if (!response.ok) {
      const errText = await response.text();
      console.error("Gemini error:", response.status, errText.slice(0, 400));

      let msg = `Gemini API error ${response.status}`;
      try {
        const errJson = JSON.parse(errText);
        const detail = errJson?.error?.message || "";
        if (response.status === 401 || response.status === 403) msg = `API key invalid: ${detail}`;
        if (response.status === 404) msg = `Model not found: ${detail}`;
        if (response.status === 429) msg = "Rate limit. Wait 1 minute and try again.";
        if (response.status === 400) msg = `Bad request: ${detail}`;
      } catch { /* ignore */ }

      return new Response(
        JSON.stringify({ error: msg }),
        { status: response.status, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const data = await response.json();
    const rawText = (data.candidates?.[0]?.content?.parts?.[0]?.text || "").trim();

    const clean = rawText.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```\s*$/i, "").trim();

    let result: any;
    try {
      result = JSON.parse(clean);
    } catch (e) {
      // Do NOT return a fake score — tell the client the analysis failed so it can retry.
      console.error("JSON parse failed:", clean.slice(0, 300));
      return new Response(
        JSON.stringify({ error: "The AI response could not be read. Please try again." }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ── Normalise the result so the UI never crashes on a missing field ──
    const clamp = (n: unknown) => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));
    const arr = (v: unknown) => (Array.isArray(v) ? v : []);

    result.ats_score = clamp(result.ats_score);
    result.sections_detected = arr(result.sections_detected);
    result.sections_missing = arr(result.sections_missing);
    result.suggestions = arr(result.suggestions);
    // Standard resume template: clean the structured data, then derive the plain-text version from it.
    // If the model returned nothing usable, fall back to the original text so Copy / .txt still work.
    const resumeData = normalizeResume(result.resume_data);
    result.resume_data = resumeData;
    result.formatting_changes = arr(result.formatting_changes)
      .map((c: unknown) => String(c ?? "").trim())
      .filter(Boolean)
      .slice(0, 10);
    result.ats_friendly_resume = resumeData ? resumeToText(resumeData) : trimmedResume;
    result.keyword_analysis = {
      matched_keywords: arr(result.keyword_analysis?.matched_keywords),
      missing_keywords: arr(result.keyword_analysis?.missing_keywords),
    };

    // formatting_issues: accept old string format too
    result.formatting_issues = arr(result.formatting_issues).map((f: any) =>
      typeof f === "string"
        ? { issue: f, severity: "medium", fix: "" }
        : { issue: String(f?.issue ?? ""), severity: ["high", "medium", "low"].includes(f?.severity) ? f.severity : "medium", fix: String(f?.fix ?? "") }
    ).filter((f: any) => f.issue);

    // fit: only valid when a JD was provided. Force verdict and score to agree.
    if (!hasTarget || !result.fit) {
      result.fit = null;
    } else {
      const score = clamp(result.fit.fit_score);
      result.fit = {
        verdict: score >= 70 ? "suitable" : score >= 40 ? "partially_suitable" : "not_suitable",
        fit_score: score,
        reasons: arr(result.fit.reasons),
        missing_must_haves: arr(result.fit.missing_must_haves),
        transferable_strengths: arr(result.fit.transferable_strengths),
        closest_roles: arr(result.fit.closest_roles),
      };
    }

    return new Response(JSON.stringify(result), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  } catch (e) {
    console.error("Unhandled error:", e);
    return new Response(
      JSON.stringify({ error: e instanceof Error ? e.message : String(e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});