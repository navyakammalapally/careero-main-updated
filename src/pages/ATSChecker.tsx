import { useState, useCallback, useMemo } from "react";
import { motion } from "framer-motion";
import {
  Upload, FileText, Loader2, CheckCircle2, XCircle, AlertTriangle,
  Copy, Download, RotateCcw, ScanSearch, ThumbsUp, Info, Printer,
} from "lucide-react";
import Navbar from "@/components/Navbar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/hooks/use-toast";
import { checkATS, readResumeFile, type ATSResult, type FitResult } from "@/lib/ai";
import { resumeToHtml, resumeToDocxBlob, printResumeAsPdf, downloadBlob, resumeFileName } from "@/lib/resumeFormat";

const scoreColor = (score: number) =>
  score >= 80 ? "text-success" : score >= 55 ? "text-warning" : "text-destructive";

const scoreLabel = (score: number) =>
  score >= 80 ? "Strong ATS match" : score >= 55 ? "Needs improvement" : "Likely to be filtered out";

const fitConfig: Record<FitResult["verdict"], { title: string; message: string; box: string; text: string; Icon: typeof XCircle }> = {
  suitable: {
    title: "Good match for this role",
    message: "Your resume covers most of what this job description asks for.",
    box: "border-success/30 bg-success/10", text: "text-success", Icon: ThumbsUp,
  },
  partially_suitable: {
    title: "Partial match — some gaps to close",
    message: "You meet part of the requirements. Closing the gaps below would make you a stronger candidate.",
    box: "border-warning/30 bg-warning/10", text: "text-warning", Icon: AlertTriangle,
  },
  not_suitable: {
    title: "Not a strong match for this role yet",
    message: "Based on your resume, this job description asks for skills or experience that aren't shown yet. Here is what's missing and what may suit you better.",
    box: "border-destructive/30 bg-destructive/10", text: "text-destructive", Icon: XCircle,
  },
};

const severityStyle = (s: string) =>
  s === "high" ? "bg-destructive/10 text-destructive border-destructive/20"
  : s === "low" ? "bg-muted text-muted-foreground border-border"
  : "bg-warning/10 text-warning border-warning/20";

const ATSChecker = () => {
  const [file, setFile] = useState<File | null>(null);
  const [resumeText, setResumeText] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [targetRole, setTargetRole] = useState("");
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<ATSResult | null>(null);
  const { toast } = useToast();

  // Standard-template preview of the formatted resume (all text is HTML-escaped in resumeToHtml)
  const resumeHtml = useMemo(() => (result?.resume_data ? resumeToHtml(result.resume_data) : ""), [result]);

  const handleFile = useCallback(async (f: File) => {
    const ext = f.name.split(".").pop()?.toLowerCase();
    if (!["txt", "md", "pdf"].includes(ext || "")) {
      toast({ title: "Unsupported format", description: "Please upload a .txt, .md, or .pdf file.", variant: "destructive" });
      return;
    }
    if (ext === "pdf" && f.size > 4 * 1024 * 1024) {
      toast({ title: "PDF too large", description: "Please use a PDF under 4 MB, or paste your resume as text.", variant: "destructive" });
      return;
    }

    setFile(f);
    try {
      const text = await readResumeFile(f);
      setResumeText(text);
    } catch (e) {
      toast({ title: "Couldn't read file", description: e instanceof Error ? e.message : "Try again.", variant: "destructive" });
    }
  }, [toast]);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    const f = e.dataTransfer.files[0];
    if (f) handleFile(f);
  }, [handleFile]);

  const runCheck = async () => {
    if (!resumeText.trim() || resumeText.trim().length < 50) {
      toast({ title: "Resume too short", description: "Upload or paste a resume with more content first.", variant: "destructive" });
      return;
    }
    setChecking(true);
    setResult(null);
    try {
      const res = await checkATS(resumeText, jobDescription.trim() || undefined, targetRole.trim() || undefined);
      setResult(res);
    } catch (e) {
      toast({ title: "ATS check failed", description: e instanceof Error ? e.message : "Please try again.", variant: "destructive" });
    } finally {
      setChecking(false);
    }
  };

  const reset = () => {
    setFile(null);
    setResumeText("");
    setJobDescription("");
    setTargetRole("");
    setResult(null);
  };

  const copyRewrite = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.ats_friendly_resume);
      toast({ title: "Copied", description: "ATS-friendly resume copied to clipboard." });
    } catch {
      toast({ title: "Couldn't copy", description: "Your browser blocked clipboard access. Use the .txt download instead.", variant: "destructive" });
    }
  };

  const downloadRewrite = () => {
    if (!result) return;
    const blob = new Blob([result.ats_friendly_resume], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "ats-friendly-resume.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadDocx = async () => {
    if (!result?.resume_data) return;
    try {
      const blob = await resumeToDocxBlob(result.resume_data);
      downloadBlob(blob, resumeFileName(result.resume_data, "docx"));
    } catch (e) {
      toast({ title: "Couldn't create Word file", description: e instanceof Error ? e.message : "Try again.", variant: "destructive" });
    }
  };

  const downloadPdf = () => {
    if (!result?.resume_data) return;
    try {
      printResumeAsPdf(result.resume_data);
    } catch (e) {
      toast({ title: "Couldn't open print view", description: e instanceof Error ? e.message : "Try again.", variant: "destructive" });
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <Navbar />
      <main className="flex-1 container mx-auto px-6 pt-24 pb-16">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mx-auto w-full max-w-3xl">

          <div className="text-center mb-8">
            <div className="gradient-primary rounded-2xl p-4 inline-block mb-4">
              <ScanSearch className="h-10 w-10 text-primary-foreground" />
            </div>
            <h1 className="text-3xl font-bold text-foreground">ATS Resume Checker</h1>
            <p className="mt-2 text-muted-foreground">
              See your resume the way an Applicant Tracking System does — score, gaps, and an ATS-friendly rewrite.
            </p>
          </div>

          {!result ? (
            <div className="space-y-6">
              {/* Upload */}
              <div>
                <p className="text-sm font-medium text-foreground mb-2">1. Upload or paste your resume</p>
                <div
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={handleDrop}
                  className="rounded-xl border-2 border-dashed border-border bg-muted/30 p-8 text-center hover:border-primary/40 transition-colors cursor-pointer"
                  onClick={() => {
                    const input = document.createElement("input");
                    input.type = "file";
                    input.accept = ".txt,.md,.pdf";
                    input.onchange = (e) => {
                      const f = (e.target as HTMLInputElement).files?.[0];
                      if (f) handleFile(f);
                    };
                    input.click();
                  }}
                >
                  <Upload className="h-8 w-8 mx-auto text-muted-foreground mb-3" />
                  <p className="text-sm font-medium text-foreground">Drop your resume here</p>
                  <p className="text-xs text-muted-foreground mt-1">Supports .txt, .md, .pdf (under 4 MB)</p>
                  {file && (
                    <div className="mt-3 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                      <FileText className="h-3.5 w-3.5" /> {file.name}
                    </div>
                  )}
                </div>
                <p className="text-xs text-muted-foreground mt-2 text-center">or paste the text directly below</p>
                <Textarea
                  value={resumeText.startsWith("[PDF_BASE64]") ? "" : resumeText}
                  onChange={(e) => setResumeText(e.target.value)}
                  placeholder={resumeText.startsWith("[PDF_BASE64]") ? "PDF loaded — text will be extracted on check" : "Paste your resume text here..."}
                  className="min-h-[140px] mt-3"
                  disabled={resumeText.startsWith("[PDF_BASE64]")}
                />
                {resumeText.startsWith("[PDF_BASE64]") && (
                  <Button variant="ghost" size="sm" className="mt-1" onClick={() => { setFile(null); setResumeText(""); }}>
                    Clear PDF and paste text instead
                  </Button>
                )}
              </div>

              {/* Target role */}
              <div>
                <p className="text-sm font-medium text-foreground mb-2">
                  2. Target role <span className="font-normal text-muted-foreground">(e.g. Backend Developer — used if you don't paste a job description)</span>
                </p>
                <Input
                  value={targetRole}
                  onChange={(e) => setTargetRole(e.target.value)}
                  placeholder="Role you are applying for..."
                />
              </div>

              {/* Job description */}
              <div>
                <p className="text-sm font-medium text-foreground mb-2">
                  3. Job description <span className="font-normal text-muted-foreground">(recommended — gives the most accurate suitability check)</span>
                </p>
                <Textarea
                  value={jobDescription}
                  onChange={(e) => setJobDescription(e.target.value)}
                  placeholder="Paste the job description to check keyword match against this specific role..."
                  className="min-h-[100px]"
                />
              </div>

              <Button
                onClick={runCheck}
                disabled={checking || !resumeText.trim()}
                className="w-full gradient-primary text-primary-foreground border-0 hover:opacity-90"
                size="lg"
              >
                {checking ? (
                  <span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Analyzing against ATS rules...</span>
                ) : (
                  "Run ATS Check"
                )}
              </Button>
            </div>
          ) : (
            <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">

              {/* Role suitability */}
              {result.fit ? (() => {
                const cfg = fitConfig[result.fit.verdict];
                const Icon = cfg.Icon;
                return (
                  <div className={`rounded-xl border p-6 ${cfg.box}`}>
                    <div className="flex items-start gap-3">
                      <Icon className={`h-6 w-6 shrink-0 mt-0.5 ${cfg.text}`} />
                      <div className="flex-1">
                        <div className="flex items-center justify-between gap-3">
                          <h3 className={`text-lg font-semibold ${cfg.text}`}>{cfg.title}</h3>
                          <span className={`text-sm font-bold ${cfg.text}`}>{result.fit.fit_score}/100 fit</span>
                        </div>
                        <p className="text-sm text-foreground/80 mt-1">{cfg.message}</p>

                        {result.fit.reasons.length > 0 && (
                          <ul className="mt-3 space-y-1">
                            {result.fit.reasons.map((r, i) => (
                              <li key={i} className="text-sm text-foreground flex items-start gap-2"><span>•</span> {r}</li>
                            ))}
                          </ul>
                        )}

                        {result.fit.missing_must_haves.length > 0 && (
                          <div className="mt-4">
                            <p className="text-xs font-semibold text-muted-foreground mb-1.5">Required by the job but not found in your resume</p>
                            <div className="flex flex-wrap gap-1.5">
                              {result.fit.missing_must_haves.map((k) => (
                                <Badge key={k} variant="outline" className="text-xs bg-destructive/10 text-destructive border-destructive/20">{k}</Badge>
                              ))}
                            </div>
                          </div>
                        )}

                        {result.fit.transferable_strengths.length > 0 && (
                          <div className="mt-4">
                            <p className="text-xs font-semibold text-muted-foreground mb-1.5">Your strengths that still help</p>
                            <div className="flex flex-wrap gap-1.5">
                              {result.fit.transferable_strengths.map((k) => (
                                <Badge key={k} variant="secondary" className="text-xs">{k}</Badge>
                              ))}
                            </div>
                          </div>
                        )}

                        {result.fit.verdict !== "suitable" && result.fit.closest_roles.length > 0 && (
                          <div className="mt-4">
                            <p className="text-xs font-semibold text-muted-foreground mb-1.5">Roles that may suit your resume better</p>
                            <div className="flex flex-wrap gap-1.5">
                              {result.fit.closest_roles.map((k) => (
                                <Badge key={k} variant="outline" className="text-xs">{k}</Badge>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })() : (
                <div className="rounded-xl border border-border bg-muted/30 p-4 flex items-start gap-2 text-sm text-muted-foreground">
                  <Info className="h-4 w-4 shrink-0 mt-0.5" />
                  No job description or target role was added, so role suitability was not checked. Add a target role or paste a job description and run the check again.
                </div>
              )}

              {/* Score */}
              <div className="rounded-xl border border-border bg-card p-6 text-center">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-2">ATS Compatibility Score</p>
                <p className={`text-5xl font-bold ${scoreColor(result.ats_score)}`}>{result.ats_score}<span className="text-2xl text-muted-foreground">/100</span></p>
                <p className={`text-sm font-medium mt-2 ${scoreColor(result.ats_score)}`}>{scoreLabel(result.ats_score)}</p>
                <Progress value={result.ats_score} className="h-1.5 mt-4 max-w-xs mx-auto" />
              </div>

              {/* Sections */}
              <div className="rounded-xl border border-border bg-card p-6">
                <h3 className="text-sm font-semibold text-foreground mb-3">Resume Sections</h3>
                <div className="flex flex-wrap gap-2">
                  {result.sections_detected.map((s) => (
                    <Badge key={s} variant="outline" className="text-xs bg-success/10 text-success border-success/20">
                      <CheckCircle2 className="h-3 w-3 mr-1" /> {s}
                    </Badge>
                  ))}
                  {result.sections_missing.map((s) => (
                    <Badge key={s} variant="outline" className="text-xs bg-destructive/10 text-destructive border-destructive/20">
                      <XCircle className="h-3 w-3 mr-1" /> {s} missing
                    </Badge>
                  ))}
                </div>
              </div>

              {/* Formatting issues */}
              {result.formatting_issues.length > 0 && (
                <div className="rounded-xl border border-border bg-card p-6">
                  <h3 className="text-sm font-semibold text-foreground mb-3 flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 text-warning" /> Formatting Issues
                  </h3>
                  <ul className="space-y-3">
                    {result.formatting_issues.map((f, i) => (
                      <li key={i} className="text-sm">
                        <div className="flex items-start gap-2">
                          <Badge variant="outline" className={`text-[10px] uppercase shrink-0 ${severityStyle(f.severity)}`}>{f.severity}</Badge>
                          <span className="text-foreground">{f.issue}</span>
                        </div>
                        {f.fix && <p className="text-xs text-muted-foreground mt-1 ml-1 pl-12">Fix: {f.fix}</p>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Keywords */}
              {(result.keyword_analysis.matched_keywords.length > 0 || result.keyword_analysis.missing_keywords.length > 0) && (
                <div className="rounded-xl border border-border bg-card p-6">
                  <h3 className="text-sm font-semibold text-foreground mb-3">Keyword Match</h3>
                  {result.keyword_analysis.matched_keywords.length > 0 && (
                    <div className="mb-4">
                      <p className="text-xs font-medium text-muted-foreground mb-2">Matched</p>
                      <div className="flex flex-wrap gap-1.5">
                        {result.keyword_analysis.matched_keywords.map((k) => (
                          <Badge key={k} variant="secondary" className="text-xs">{k}</Badge>
                        ))}
                      </div>
                    </div>
                  )}
                  {result.keyword_analysis.missing_keywords.length > 0 && (
                    <div>
                      <p className="text-xs font-medium text-muted-foreground mb-2">Missing</p>
                      <div className="flex flex-wrap gap-1.5">
                        {result.keyword_analysis.missing_keywords.map((k) => (
                          <Badge key={k} variant="outline" className="text-xs bg-destructive/10 text-destructive border-destructive/20">{k}</Badge>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Suggestions */}
              <div className="rounded-xl border border-border bg-card p-6">
                <h3 className="text-sm font-semibold text-foreground mb-3">Suggestions</h3>
                <ul className="space-y-2">
                  {result.suggestions.map((s, i) => (
                    <li key={i} className="text-sm text-foreground flex items-start gap-2">
                      <span className="shrink-0 rounded-full bg-primary/10 text-primary text-xs font-semibold h-5 w-5 flex items-center justify-center mt-0.5">{i + 1}</span>
                      {s}
                    </li>
                  ))}
                </ul>
              </div>

              {/* Formatted resume (standard template) */}
              <div className="rounded-xl border border-border bg-card p-6">
                <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
                  <h3 className="text-sm font-semibold text-foreground">
                    {result.resume_data ? "Formatted Resume" : "ATS-Friendly Rewrite"}
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {result.resume_data && (
                      <>
                        <Button variant="outline" size="sm" onClick={downloadDocx}>
                          <Download className="h-3.5 w-3.5 mr-1" /> Word (.docx)
                        </Button>
                        <Button variant="outline" size="sm" onClick={downloadPdf}>
                          <Printer className="h-3.5 w-3.5 mr-1" /> PDF
                        </Button>
                      </>
                    )}
                    <Button variant="outline" size="sm" onClick={copyRewrite}>
                      <Copy className="h-3.5 w-3.5 mr-1" /> Copy
                    </Button>
                    <Button variant="outline" size="sm" onClick={downloadRewrite}>
                      <Download className="h-3.5 w-3.5 mr-1" /> .txt
                    </Button>
                  </div>
                </div>

                {result.resume_data && result.formatting_changes.length > 0 && (
                  <div className="mb-4 rounded-lg bg-muted/30 p-3">
                    <p className="text-xs font-semibold text-muted-foreground mb-1.5">Changes applied to your resume</p>
                    <ul className="space-y-1">
                      {result.formatting_changes.map((c, i) => (
                        <li key={i} className="text-xs text-foreground flex items-start gap-2">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5 text-success" /> {c}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {result.resume_data ? (
                  <div className="rounded-lg border border-border bg-white max-h-[640px] overflow-auto">
                    <div dangerouslySetInnerHTML={{ __html: resumeHtml }} />
                  </div>
                ) : (
                  <pre className="text-xs text-muted-foreground whitespace-pre-wrap bg-muted/30 rounded-lg p-4 max-h-96 overflow-y-auto font-mono">
                    {result.ats_friendly_resume}
                  </pre>
                )}
              </div>

              <Button variant="ghost" onClick={reset} className="w-full">
                <RotateCcw className="h-4 w-4 mr-2" /> Check Another Resume
              </Button>
            </motion.div>
          )}
        </motion.div>
      </main>
    </div>
  );
};

export default ATSChecker;