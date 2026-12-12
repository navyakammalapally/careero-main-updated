export type InterviewLevel = "fresher" | "junior" | "mid" | "senior" | "staff";

export interface InterviewPlan {
  totalMinutes: number;
  level: InterviewLevel;
  levelLabel: string;
  packageLpa?: number;
  reasons: string[];
}

const LEVELS: InterviewLevel[] = ["fresher", "junior", "mid", "senior", "staff"];
const LEVEL_LABELS: Record<InterviewLevel, string> = {
  fresher: "Fresher / Entry level",
  junior: "Junior (1–3 yrs)",
  mid: "Mid level (3–6 yrs)",
  senior: "Senior (6–10 yrs)",
  staff: "Staff / Lead (10+ yrs)",
};

const BIG_TECH = ["google", "amazon", "microsoft", "apple", "meta", "netflix"];
const PRODUCT = ["uber", "airbnb", "adobe", "salesforce", "oracle", "flipkart", "swiggy", "zomato", "paytm"];
const FINANCE = ["jpmorgan", "goldman"];
const SERVICES = ["tcs", "infosys", "wipro", "hcl", "cognizant", "accenture", "capgemini", "deloitte"];

const companyBase = (company?: string) => {
  if (company && BIG_TECH.includes(company)) return { minutes: 45, label: "Big Tech rounds run about 45 min" };
  if (company && PRODUCT.includes(company)) return { minutes: 40, label: "Product company rounds run about 40 min" };
  if (company && FINANCE.includes(company)) return { minutes: 40, label: "Finance rounds run about 40 min" };
  if (company && SERVICES.includes(company)) return { minutes: 25, label: "IT services rounds run about 25 min" };
  if (company === "startup") return { minutes: 30, label: "Startup rounds run about 30 min" };
  return { minutes: 30, label: "General interview length is about 30 min" };
};

const levelFromYears = (y: number) => (y <= 1 ? 0 : y <= 3 ? 1 : y <= 6 ? 2 : y <= 10 ? 3 : 4);
const levelFromPackage = (lpa: number) => (lpa < 8 ? 0 : lpa < 18 ? 1 : lpa < 35 ? 2 : lpa < 60 ? 3 : 4);

const levelFromRole = (role: string): number | null => {
  const r = role.toLowerCase();
  if (/\b(intern|trainee|graduate|fresher)\b/.test(r)) return 0;
  if (/\b(junior|jr|associate)\b/.test(r)) return 1;
  if (/\b(principal|staff|architect|head|director)\b/.test(r)) return 4;
  if (/\b(senior|sr|lead|manager)\b/.test(r)) return 3;
  return null;
};

const yearsFromJD = (jd: string): number | null => {
  const m = jd.match(/(\d{1,2})\s*(?:\+|-|–|to)?\s*(?:\d{1,2})?\s*\+?\s*(?:years?|yrs?)/i);
  return m ? parseInt(m[1], 10) : null;
};

export function computeInterviewPlan(input: {
  company?: string;
  role: string;
  jobDescription?: string;
  packageLpa?: number;
  resumeYears?: number;
}): InterviewPlan {
  const reasons: string[] = [];
  const jd = (input.jobDescription || "").trim();
  const signals: number[] = [];

  if (input.packageLpa && input.packageLpa > 0) signals.push(levelFromPackage(input.packageLpa));
  const roleLevel = levelFromRole(input.role || "");
  if (roleLevel !== null) signals.push(roleLevel);
  const jdYears = jd ? yearsFromJD(jd) : null;
  if (jdYears !== null) signals.push(levelFromYears(jdYears));
  if (typeof input.resumeYears === "number") signals.push(levelFromYears(input.resumeYears));

  const levelIdx = signals.length
    ? Math.min(4, Math.max(0, Math.round(signals.reduce((a, b) => a + b, 0) / signals.length)))
    : 1;
  const level = LEVELS[levelIdx];

  const base = companyBase(input.company);
  reasons.push(base.label);
  let minutes = base.minutes;

  const levelAdjust = [-5, 0, 5, 10, 15][levelIdx];
  if (levelAdjust !== 0) {
    minutes += levelAdjust;
    reasons.push(`${levelAdjust > 0 ? "+" : ""}${levelAdjust} min for ${LEVEL_LABELS[level].split(" (")[0].toLowerCase()} depth`);
  }
  if (/product manager/i.test(input.role)) { minutes += 5; reasons.push("+5 min for product case discussion"); }
  if (jd.length >= 1500) { minutes += 5; reasons.push("+5 min to cover a detailed job description"); }

  const isServices = !!input.company && SERVICES.includes(input.company);
  minutes = Math.round(minutes / 5) * 5;
  minutes = Math.min(isServices ? 40 : 60, Math.max(20, minutes));

  return {
    totalMinutes: minutes,
    level,
    levelLabel: LEVEL_LABELS[level],
    packageLpa: input.packageLpa && input.packageLpa > 0 ? input.packageLpa : undefined,
    reasons,
  };
}

export const formatClock = (totalSeconds: number): string => {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};