import { describe, it, expect } from "vitest";
import { resumeToHtml, resumeToDocxBlob, resumeFileName, type ResumeData } from "@/lib/resumeFormat";
import { normalizeResume, resumeToText } from "../../supabase/functions/ats-check/resume";

const sample: ResumeData = {
  name: "K. Navya",
  headline: "CSE Student",
  contact: { email: "navya@example.com", phone: "", location: "Hyderabad", linkedin: "", github: "", website: "" },
  summary: "Builds full-stack apps.",
  skills: [{ category: "Languages", items: ["Java", "Python"] }],
  experience: [
    { title: "Intern <script>alert(1)</script>", company: "Acme & Co", location: "", start: "06/2025", end: "08/2025", bullets: ["Built APIs."] },
  ],
  projects: [{ name: "PrepMate", tech: ["React"], bullets: ["AI mock interviews."] }],
  education: [{ degree: "B.Tech", institution: "CVR", location: "", start: "2023", end: "2027", score: "CGPA 8.9" }],
  certifications: [],
  achievements: [],
};

describe("resume template", () => {
  it("escapes HTML coming from the resume or the AI", () => {
    const html = resumeToHtml(sample);
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("Acme &amp; Co");
  });

  it("omits empty sections", () => {
    const html = resumeToHtml(sample);
    expect(html).not.toContain("Certifications");
    expect(html).not.toContain("Achievements");
    expect(html).toContain("Experience");
  });

  it("builds a valid .docx (zip) file", async () => {
    const blob = await resumeToDocxBlob(sample);
    const buf = await new Promise<ArrayBuffer>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as ArrayBuffer);
      r.onerror = () => reject(r.error);
      r.readAsArrayBuffer(blob);
    });
    const bytes = new Uint8Array(buf);
    expect(bytes.length).toBeGreaterThan(1000);
    expect(String.fromCharCode(bytes[0], bytes[1])).toBe("PK");
  });

  it("names the file after the candidate", () => {
    expect(resumeFileName(sample, "docx")).toBe("k-navya-resume.docx");
    expect(resumeFileName({ ...sample, name: "" }, "pdf")).toBe("resume-resume.pdf");
  });
});

describe("normalizeResume (edge function helper)", () => {
  it("rejects unusable input", () => {
    expect(normalizeResume(null)).toBeNull();
    expect(normalizeResume("text")).toBeNull();
    expect(normalizeResume({})).toBeNull();
  });

  it("accepts the different skills shapes the model may return", () => {
    expect(normalizeResume({ name: "A", skills: ["Go", " C "] })!.skills[0].items).toEqual(["Go", "C"]);
    expect(normalizeResume({ name: "A", skills: { Languages: ["Go"] } })!.skills[0].category).toBe("Languages");
  });

  it("drops junk entries and caps list sizes", () => {
    const r = normalizeResume({
      name: "A",
      experience: [null, "x", { bullets: ["orphan"] }, { title: "Dev", bullets: Array.from({ length: 50 }, () => "b") }],
    })!;
    expect(r.experience).toHaveLength(1);
    expect(r.experience[0].bullets).toHaveLength(8);
  });

  it("builds plain text with standard headings", () => {
    const text = resumeToText(normalizeResume(sample)!);
    expect(text.startsWith("K. NAVYA")).toBe(true);
    expect(text).toContain("SKILLS\nLanguages: Java, Python");
    expect(text).toContain("EDUCATION");
  });
});
