// Helpers for the standard "formatted resume" template.
// The AI returns structured resume data; we clean it here so every resume
// ends up in exactly the same shape, then derive the plain-text version from it.

export interface ResumeData {
  name: string;
  headline: string;
  contact: {
    email: string;
    phone: string;
    location: string;
    linkedin: string;
    github: string;
    website: string;
  };
  summary: string;
  skills: { category: string; items: string[] }[];
  experience: { title: string; company: string; location: string; start: string; end: string; bullets: string[] }[];
  projects: { name: string; tech: string[]; bullets: string[] }[];
  education: { degree: string; institution: string; location: string; start: string; end: string; score: string }[];
  certifications: string[];
  achievements: string[];
}

const str = (v: unknown, max = 300): string =>
  (typeof v === "string" ? v : typeof v === "number" ? String(v) : "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

const list = (v: unknown, maxItems: number, maxLen = 300): string[] =>
  (Array.isArray(v) ? v : [])
    .map((x) => str(x, maxLen))
    .filter(Boolean)
    .slice(0, maxItems);

const objs = (v: unknown, maxItems: number): any[] =>
  (Array.isArray(v) ? v : []).filter((x) => x && typeof x === "object").slice(0, maxItems);

function normalizeSkills(v: unknown): ResumeData["skills"] {
  // Accept: [{category, items}], {Category: [items]}, or a flat array of strings
  if (Array.isArray(v) && v.length && v.every((x) => x === null || typeof x !== "object")) {
    return [{ category: "Skills", items: list(v, 40, 60) }];
  }
  if (v && typeof v === "object" && !Array.isArray(v)) {
    return Object.entries(v as Record<string, unknown>)
      .map(([category, items]) => ({ category: str(category, 60), items: list(items, 40, 60) }))
      .filter((s) => s.items.length > 0)
      .slice(0, 8);
  }
  return objs(v, 8)
    .map((s) => ({ category: str(s.category, 60) || "Skills", items: list(s.items, 40, 60) }))
    .filter((s) => s.items.length > 0);
}

export function normalizeResume(raw: any): ResumeData | null {
  if (!raw || typeof raw !== "object") return null;

  const contact = raw.contact && typeof raw.contact === "object" ? raw.contact : {};

  const data: ResumeData = {
    name: str(raw.name, 80),
    headline: str(raw.headline, 120),
    contact: {
      email: str(contact.email, 100),
      phone: str(contact.phone, 40),
      location: str(contact.location, 100),
      linkedin: str(contact.linkedin, 150),
      github: str(contact.github, 150),
      website: str(contact.website, 150),
    },
    summary: str(raw.summary, 700),
    skills: normalizeSkills(raw.skills),
    experience: objs(raw.experience, 10)
      .map((e) => ({
        title: str(e.title, 100),
        company: str(e.company, 100),
        location: str(e.location, 80),
        start: str(e.start, 20),
        end: str(e.end, 20),
        bullets: list(e.bullets, 8, 350),
      }))
      .filter((e) => e.title || e.company),
    projects: objs(raw.projects, 8)
      .map((p) => ({
        name: str(p.name, 100),
        tech: list(p.tech, 15, 40),
        bullets: list(p.bullets, 6, 350),
      }))
      .filter((p) => p.name),
    education: objs(raw.education, 6)
      .map((e) => ({
        degree: str(e.degree, 120),
        institution: str(e.institution, 120),
        location: str(e.location, 80),
        start: str(e.start, 20),
        end: str(e.end, 20),
        score: str(e.score, 40),
      }))
      .filter((e) => e.degree || e.institution),
    certifications: list(raw.certifications, 12, 150),
    achievements: list(raw.achievements, 10, 250),
  };

  const hasContent =
    data.name || data.experience.length || data.education.length || data.skills.length || data.projects.length;
  return hasContent ? data : null;
}

const dateRange = (start: string, end: string) =>
  start && end ? `${start} - ${end}` : start || end || "";

export function resumeToText(d: ResumeData): string {
  const out: string[] = [];

  if (d.name) out.push(d.name.toUpperCase());
  if (d.headline) out.push(d.headline);
  const contact = [d.contact.email, d.contact.phone, d.contact.location, d.contact.linkedin, d.contact.github, d.contact.website]
    .filter(Boolean)
    .join(" | ");
  if (contact) out.push(contact);
  if (out.length) out.push("");

  if (d.summary) out.push("SUMMARY", d.summary, "");

  if (d.skills.length) {
    out.push("SKILLS");
    for (const s of d.skills) out.push(s.category && s.category !== "Skills" ? `${s.category}: ${s.items.join(", ")}` : s.items.join(", "));
    out.push("");
  }

  if (d.experience.length) {
    out.push("EXPERIENCE");
    for (const e of d.experience) {
      const head = [e.title, e.company].filter(Boolean).join(" - ");
      const where = [head, e.location].filter(Boolean).join(", ");
      const dates = dateRange(e.start, e.end);
      out.push(dates ? `${where} (${dates})` : where);
      for (const b of e.bullets) out.push(`- ${b}`);
      out.push("");
    }
  }

  if (d.projects.length) {
    out.push("PROJECTS");
    for (const p of d.projects) {
      out.push(p.tech.length ? `${p.name} (${p.tech.join(", ")})` : p.name);
      for (const b of p.bullets) out.push(`- ${b}`);
      out.push("");
    }
  }

  if (d.education.length) {
    out.push("EDUCATION");
    for (const e of d.education) {
      const head = [e.degree, e.institution].filter(Boolean).join(" - ");
      const where = [head, e.location].filter(Boolean).join(", ");
      const dates = dateRange(e.start, e.end);
      out.push(dates ? `${where} (${dates})` : where);
      if (e.score) out.push(`- ${e.score}`);
    }
    out.push("");
  }

  if (d.certifications.length) {
    out.push("CERTIFICATIONS");
    for (const c of d.certifications) out.push(`- ${c}`);
    out.push("");
  }

  if (d.achievements.length) {
    out.push("ACHIEVEMENTS");
    for (const a of d.achievements) out.push(`- ${a}`);
    out.push("");
  }

  return out.join("\n").trim();
}
