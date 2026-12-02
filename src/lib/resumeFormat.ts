import {
  AlignmentType,
  BorderStyle,
  Document,
  LevelFormat,
  Packer,
  Paragraph,
  TabStopType,
  TextRun,
} from "docx";

// One standard, ATS-friendly resume template used for every resume.
// Single column, no tables or graphics, standard headings, consistent dates.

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

const dateRange = (start: string, end: string) => (start && end ? `${start} – ${end}` : start || end || "");

const contactParts = (d: ResumeData) =>
  [d.contact.email, d.contact.phone, d.contact.location, d.contact.linkedin, d.contact.github, d.contact.website].filter(Boolean);

export const resumeFileName = (d: ResumeData, ext: string) => {
  const slug = (d.name || "resume").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "resume";
  return `${slug}-resume.${ext}`;
};

// ───────────────────────── HTML (preview + PDF) ─────────────────────────

const esc = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const RESUME_CSS = `
.rdoc{font-family:Calibri,Arial,Helvetica,sans-serif;font-size:10.5pt;line-height:1.35;color:#111;background:#fff;padding:28px 36px;max-width:820px;margin:0 auto;box-sizing:border-box}
.rdoc *{box-sizing:border-box}
.rdoc .r-name{font-size:20pt;font-weight:700;text-align:center;letter-spacing:.3px;margin:0}
.rdoc .r-headline{text-align:center;font-size:11pt;margin:2px 0 0}
.rdoc .r-contact{text-align:center;font-size:9.5pt;margin:4px 0 0;color:#222}
.rdoc h2{font-size:11pt;font-weight:700;text-transform:uppercase;letter-spacing:.6px;border-bottom:1px solid #111;padding-bottom:2px;margin:14px 0 6px}
.rdoc p{margin:0 0 4px}
.rdoc .r-row{display:flex;justify-content:space-between;gap:12px;align-items:baseline;margin-top:6px}
.rdoc .r-row .r-l{font-weight:700}
.rdoc .r-row .r-l span{font-weight:400}
.rdoc .r-row .r-r{white-space:nowrap;font-size:10pt}
.rdoc .r-sub{font-style:italic;margin:0}
.rdoc ul{margin:3px 0 0;padding-left:18px;list-style:disc outside}
.rdoc li{margin:0 0 2px;display:list-item}
`;

export function resumeToHtml(d: ResumeData): string {
  const h: string[] = [`<style>${RESUME_CSS}</style><div class="rdoc">`];

  if (d.name) h.push(`<p class="r-name">${esc(d.name)}</p>`);
  if (d.headline) h.push(`<p class="r-headline">${esc(d.headline)}</p>`);
  const contact = contactParts(d);
  if (contact.length) h.push(`<p class="r-contact">${contact.map(esc).join(" &nbsp;|&nbsp; ")}</p>`);

  if (d.summary) h.push(`<h2>Summary</h2><p>${esc(d.summary)}</p>`);

  if (d.skills.length) {
    h.push(`<h2>Skills</h2>`);
    for (const s of d.skills) {
      const label = s.category && s.category !== "Skills" ? `<b>${esc(s.category)}:</b> ` : "";
      h.push(`<p>${label}${esc(s.items.join(", "))}</p>`);
    }
  }

  if (d.experience.length) {
    h.push(`<h2>Experience</h2>`);
    for (const e of d.experience) {
      const left = `${esc(e.title)}${e.company ? ` <span>– ${esc(e.company)}</span>` : ""}`;
      h.push(`<div class="r-row"><div class="r-l">${left}</div><div class="r-r">${esc(dateRange(e.start, e.end))}</div></div>`);
      if (e.location) h.push(`<p class="r-sub">${esc(e.location)}</p>`);
      if (e.bullets.length) h.push(`<ul>${e.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>`);
    }
  }

  if (d.projects.length) {
    h.push(`<h2>Projects</h2>`);
    for (const p of d.projects) {
      h.push(`<div class="r-row"><div class="r-l">${esc(p.name)}${p.tech.length ? ` <span>| ${esc(p.tech.join(", "))}</span>` : ""}</div></div>`);
      if (p.bullets.length) h.push(`<ul>${p.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>`);
    }
  }

  if (d.education.length) {
    h.push(`<h2>Education</h2>`);
    for (const e of d.education) {
      const left = `${esc(e.degree)}${e.institution ? ` <span>– ${esc(e.institution)}</span>` : ""}`;
      h.push(`<div class="r-row"><div class="r-l">${left}</div><div class="r-r">${esc(dateRange(e.start, e.end))}</div></div>`);
      const sub = [e.location, e.score].filter(Boolean).join(" | ");
      if (sub) h.push(`<p class="r-sub">${esc(sub)}</p>`);
    }
  }

  if (d.certifications.length) {
    h.push(`<h2>Certifications</h2><ul>${d.certifications.map((c) => `<li>${esc(c)}</li>`).join("")}</ul>`);
  }
  if (d.achievements.length) {
    h.push(`<h2>Achievements</h2><ul>${d.achievements.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>`);
  }

  h.push(`</div>`);
  return h.join("");
}

// Opens the browser's print dialog for the resume (choose "Save as PDF").
export function printResumeAsPdf(d: ResumeData) {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden";
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    iframe.remove();
    throw new Error("Could not open the print view.");
  }

  const title = esc(`${d.name || "Resume"} - Resume`);
  doc.open();
  doc.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>` +
      `<style>@page{size:A4;margin:12mm}html,body{margin:0;background:#fff}.rdoc{padding:0!important;max-width:none!important}</style>` +
      `</head><body>${resumeToHtml(d)}</body></html>`
  );
  doc.close();

  const win = iframe.contentWindow;
  const cleanup = () => setTimeout(() => iframe.remove(), 500);
  win.onafterprint = cleanup;
  setTimeout(() => {
    win.focus();
    win.print();
    setTimeout(() => iframe.remove(), 60_000); // safety net if afterprint never fires
  }, 250);
}

// ───────────────────────── DOCX ─────────────────────────

const FONT = "Calibri";
const PAGE_WIDTH = 11906; // A4
const PAGE_HEIGHT = 16838;
const MARGIN = 720; // 0.5"
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;

const run = (text: string, o: { bold?: boolean; italics?: boolean; size?: number } = {}) =>
  new TextRun({ text, font: FONT, bold: o.bold, italics: o.italics, size: o.size ?? 21 });

const heading = (text: string) =>
  new Paragraph({
    spacing: { before: 220, after: 80 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: "111111", space: 1 } },
    keepNext: true,
    children: [new TextRun({ text: text.toUpperCase(), font: FONT, bold: true, size: 22 })],
  });

const bullet = (text: string) =>
  new Paragraph({
    numbering: { reference: "resume-bullets", level: 0 },
    spacing: { after: 30 },
    children: [run(text)],
  });

const rowWithDates = (left: TextRun[], dates: string) =>
  new Paragraph({
    spacing: { before: 100 },
    keepNext: true,
    tabStops: [{ type: TabStopType.RIGHT, position: CONTENT_WIDTH }],
    children: dates ? [...left, new TextRun({ text: `\t${dates}`, font: FONT, size: 20 })] : left,
  });

export async function resumeToDocxBlob(d: ResumeData): Promise<Blob> {
  const c: Paragraph[] = [];

  if (d.name) {
    c.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ text: d.name, font: FONT, bold: true, size: 40 })],
      })
    );
  }
  if (d.headline) {
    c.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [run(d.headline, { size: 22 })] }));
  }
  const contact = contactParts(d);
  if (contact.length) {
    c.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 40 },
        children: [run(contact.join("  |  "), { size: 19 })],
      })
    );
  }

  if (d.summary) {
    c.push(heading("Summary"), new Paragraph({ children: [run(d.summary)] }));
  }

  if (d.skills.length) {
    c.push(heading("Skills"));
    for (const s of d.skills) {
      const label = s.category && s.category !== "Skills";
      c.push(
        new Paragraph({
          spacing: { after: 30 },
          children: [...(label ? [run(`${s.category}: `, { bold: true })] : []), run(s.items.join(", "))],
        })
      );
    }
  }

  if (d.experience.length) {
    c.push(heading("Experience"));
    for (const e of d.experience) {
      c.push(
        rowWithDates(
          [run(e.title, { bold: true }), ...(e.company ? [run(` – ${e.company}`)] : [])],
          dateRange(e.start, e.end)
        )
      );
      if (e.location) c.push(new Paragraph({ children: [run(e.location, { italics: true })] }));
      for (const b of e.bullets) c.push(bullet(b));
    }
  }

  if (d.projects.length) {
    c.push(heading("Projects"));
    for (const p of d.projects) {
      c.push(rowWithDates([run(p.name, { bold: true }), ...(p.tech.length ? [run(` | ${p.tech.join(", ")}`)] : [])], ""));
      for (const b of p.bullets) c.push(bullet(b));
    }
  }

  if (d.education.length) {
    c.push(heading("Education"));
    for (const e of d.education) {
      c.push(
        rowWithDates(
          [run(e.degree, { bold: true }), ...(e.institution ? [run(` – ${e.institution}`)] : [])],
          dateRange(e.start, e.end)
        )
      );
      const sub = [e.location, e.score].filter(Boolean).join(" | ");
      if (sub) c.push(new Paragraph({ children: [run(sub, { italics: true })] }));
    }
  }

  if (d.certifications.length) {
    c.push(heading("Certifications"));
    for (const x of d.certifications) c.push(bullet(x));
  }
  if (d.achievements.length) {
    c.push(heading("Achievements"));
    for (const x of d.achievements) c.push(bullet(x));
  }

  const doc = new Document({
    creator: "Careero",
    title: `${d.name || "Resume"} - Resume`,
    styles: { default: { document: { run: { font: FONT, size: 21 } } } },
    numbering: {
      config: [
        {
          reference: "resume-bullets",
          levels: [
            {
              level: 0,
              format: LevelFormat.BULLET,
              text: "•",
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 360, hanging: 260 } } },
            },
          ],
        },
      ],
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: PAGE_WIDTH, height: PAGE_HEIGHT },
            margin: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN },
          },
        },
        children: c,
      },
    ],
  });

  return Packer.toBlob(doc);
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
