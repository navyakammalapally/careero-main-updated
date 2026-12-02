import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { REGEXP_ONLY_DIGITS } from "input-otp";
import { Brain, Mail, User, Loader2, ArrowRight, Sparkles, ArrowLeft, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { useAuth } from "@/contexts/AuthContext";
import { useNavigate } from "react-router-dom";
import { useToast } from "@/hooks/use-toast";

// Must match "Email OTP Length" in Supabase → Authentication → Providers → Email (default 6)
const OTP_LENGTH = 6;
const RESEND_SECONDS = 60;
const LAST_SENT_KEY = "careero:otp-last-sent";

// Remember when a code was last emailed, so refreshing the page / opening another tab / pressing
// "Change email" can't trigger a second email inside the 60-second window (Supabase rejects it
// with a 429, and every email counts toward the project's hourly email limit).
const rememberSent = (email: string) => {
  try { localStorage.setItem(LAST_SENT_KEY, JSON.stringify({ email, at: Date.now() })); } catch { /* ignore */ }
};
const secondsUntilResend = (email: string) => {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_SENT_KEY) || "null");
    if (!v || v.email !== email || typeof v.at !== "number") return 0;
    return Math.max(0, RESEND_SECONDS - Math.floor((Date.now() - v.at) / 1000));
  } catch {
    return 0;
  }
};

const friendlyError = (message: string, context: "send" | "verify", code?: string) => {
  const m = message.toLowerCase();
  // Per-address cooldown, e.g. "For security purposes, you can only request this after 42 seconds."
  // (checked first: Supabase can return it under the same error code as the hourly limit)
  if (m.includes("security purposes")) return message;
  // Supabase's built-in email service only allows a few emails per hour for the WHOLE project
  if (code === "over_email_send_rate_limit" || m.includes("email rate limit")) {
    return "The hourly email limit for this app has been reached, so a new code can't be sent right now. Please try again in about an hour.";
  }
  if (m.includes("signups not allowed") || m.includes("user not found")) {
    return "No account found for this email. Please sign up first.";
  }
  if (code === "over_request_rate_limit" || m.includes("rate limit")) {
    return "Too many attempts. Please wait a few minutes and try again.";
  }
  if (context === "verify" && (m.includes("expired") || m.includes("invalid"))) {
    return "That code is incorrect or has expired. Only the most recent code works — check your latest email, or request a new one.";
  }
  return message;
};

const Auth = () => {
  const [step, setStep] = useState<"email" | "otp">("email");
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const { sendOtp, verifyOtp } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();

  // Countdown for the "Resend code" button
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const cleanEmail = () => email.trim().toLowerCase();

  const sendCode = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (loading || (step === "otp" && cooldown > 0)) return;
    const address = cleanEmail();

    // A code was emailed to this address less than a minute ago: reuse it instead of sending another.
    const wait = step === "email" ? secondsUntilResend(address) : 0;
    if (wait > 0) {
      setCode("");
      setStep("otp");
      setCooldown(wait);
      toast({ title: "Use the code we already sent", description: `A code was emailed to ${address} a moment ago. Enter the most recent code from your inbox.` });
      return;
    }

    setLoading(true);
    try {
      await sendOtp(address, { fullName: isLogin ? undefined : fullName.trim(), createUser: !isLogin });
      rememberSent(address);
      setCode("");
      setStep("otp");
      setCooldown(RESEND_SECONDS);
      toast({ title: "Code sent", description: `We emailed a ${OTP_LENGTH}-digit code to ${address}.` });
    } catch (err) {
      console.error("sendOtp failed:", err);
      const message = err instanceof Error ? err.message : "Please try again.";

      // "For security purposes, you can only request this after 42 seconds." means a code
      // was ALREADY sent to this address moments ago, so take the user to the code screen.
      const cooldownMatch = /after (\d+) seconds?/i.exec(message);
      if (cooldownMatch) {
        const seconds = Math.min(Number(cooldownMatch[1]), RESEND_SECONDS);
        rememberSent(address);
        setCode("");
        setStep("otp");
        setCooldown(seconds);
        toast({ title: "A code was already sent", description: `Enter the most recent code from your inbox, or request a new one in ${seconds}s.` });
      } else {
        toast({ title: "Couldn't send code", description: friendlyError(message, "send", (err as { code?: string }).code), variant: "destructive" });
      }
    } finally {
      setLoading(false);
    }
  };

  const verify = async (value: string = code) => {
    if (value.length !== OTP_LENGTH || verifying) return;
    setVerifying(true);
    try {
      await verifyOtp(cleanEmail(), value);
      navigate("/dashboard");
    } catch (err) {
      toast({ title: "Verification failed", description: friendlyError(err instanceof Error ? err.message : "Please try again.", "verify", (err as { code?: string }).code), variant: "destructive" });
      setCode("");
    } finally {
      setVerifying(false);
    }
  };

  const backToEmail = () => {
    setStep("email");
    setCode("");
    setCooldown(0);
  };

  return (
    <div className="min-h-screen flex">
      {/* Left panel - branding */}
      <div className="hidden lg:flex lg:w-1/2 gradient-hero relative overflow-hidden items-center justify-center p-12">
        <div className="absolute inset-0 opacity-20">
          <div className="absolute top-20 left-20 w-72 h-72 rounded-full bg-primary/30 blur-3xl" />
          <div className="absolute bottom-20 right-20 w-96 h-96 rounded-full bg-accent/20 blur-3xl" />
        </div>
        <motion.div
          initial={{ opacity: 0, x: -30 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.8, ease: "easeOut" }}
          className="relative z-10 max-w-lg"
        >
          <div className="gradient-primary rounded-2xl p-4 inline-flex mb-8">
            <Brain className="h-10 w-10 text-primary-foreground" />
          </div>
          <h1 className="text-4xl font-extrabold text-primary-foreground mb-4 tracking-tight">
           Careero
          </h1>
          <p className="text-lg text-primary-foreground/70 leading-relaxed mb-8">
            AI-powered mock interviews that adapt to your resume, 
            give real-time feedback, and help you land your dream job.
          </p>
          <div className="space-y-4">
            {[
              "Smart resume analysis & tailored questions",
              "Real-time AI feedback on every answer",
              "Detailed performance scoring & skill gaps",
            ].map((feature, i) => (
              <motion.div
                key={i}
                initial={{ opacity: 0, x: -20 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.4 + i * 0.15 }}
                className="flex items-center gap-3"
              >
                <div className="h-2 w-2 rounded-full gradient-primary shrink-0" />
                <span className="text-sm text-primary-foreground/60">{feature}</span>
              </motion.div>
            ))}
          </div>
        </motion.div>
      </div>

      {/* Right panel - form */}
      <div className="w-full lg:w-1/2 flex items-center justify-center p-6 sm:p-12 bg-background">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
          className="w-full max-w-sm"
        >
          {/* Mobile logo */}
          <div className="lg:hidden text-center mb-8">
            <div className="gradient-primary rounded-2xl p-3 inline-flex mb-3">
              <Brain className="h-8 w-8 text-primary-foreground" />
            </div>
            <h2 className="text-xl font-bold text-foreground tracking-tight">Careero</h2>
          </div>

          {step === "email" ? (
            <>
              <div className="mb-8">
                <h2 className="text-2xl font-bold text-foreground tracking-tight">
                  {isLogin ? "Welcome back" : "Get started"}
                </h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  {isLogin
                    ? "Enter your email and we'll send you a one-time code to sign in"
                    : "Create your account — we'll email you a one-time code to verify it"}
                </p>
              </div>

              <form onSubmit={sendCode} className="space-y-4">
                {!isLogin && (
                  <div>
                    <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Full Name</label>
                    <div className="relative">
                      <User className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                      <Input
                        placeholder="John Doe"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="pl-10 h-11 bg-muted/50 border-border focus:bg-background transition-colors"
                        required
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Email</label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                    <Input
                      type="email"
                      placeholder="you@example.com"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="pl-10 h-11 bg-muted/50 border-border focus:bg-background transition-colors"
                      required
                    />
                  </div>
                </div>

                <Button
                  type="submit"
                  disabled={loading}
                  className="w-full h-11 gradient-primary text-primary-foreground border-0 hover:opacity-90 font-semibold text-sm gap-2"
                >
                  {loading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      Send code
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </Button>
              </form>

              <div className="mt-6 text-center">
                <p className="text-sm text-muted-foreground">
                  {isLogin ? "Don't have an account?" : "Already have an account?"}{" "}
                  <button
                    type="button"
                    onClick={() => setIsLogin(!isLogin)}
                    className="text-primary font-semibold hover:underline underline-offset-2"
                  >
                    {isLogin ? "Sign Up" : "Sign In"}
                  </button>
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="mb-8">
                <div className="rounded-xl bg-primary/10 p-3 inline-flex mb-4">
                  <ShieldCheck className="h-6 w-6 text-primary" />
                </div>
                <h2 className="text-2xl font-bold text-foreground tracking-tight">Check your email</h2>
                <p className="mt-2 text-sm text-muted-foreground">
                  We sent a {OTP_LENGTH}-digit code to <span className="font-medium text-foreground">{cleanEmail()}</span>.
                  It expires soon, so enter it now.
                </p>
              </div>

              <div className="space-y-6">
                <div className="flex justify-center">
                  <InputOTP
                    maxLength={OTP_LENGTH}
                    value={code}
                    onChange={setCode}
                    onComplete={verify}
                    disabled={verifying}
                    pattern={REGEXP_ONLY_DIGITS}
                    inputMode="numeric"
                    autoFocus
                  >
                    <InputOTPGroup>
                      {Array.from({ length: OTP_LENGTH }).map((_, i) => (
                        <InputOTPSlot key={i} index={i} />
                      ))}
                    </InputOTPGroup>
                  </InputOTP>
                </div>

                <Button
                  onClick={() => verify()}
                  disabled={verifying || code.length !== OTP_LENGTH}
                  className="w-full h-11 gradient-primary text-primary-foreground border-0 hover:opacity-90 font-semibold text-sm gap-2"
                >
                  {verifying ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      Verify &amp; continue
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </Button>

                <div className="flex items-center justify-between text-sm">
                  <button
                    type="button"
                    onClick={backToEmail}
                    className="text-muted-foreground hover:text-foreground flex items-center gap-1"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" /> Change email
                  </button>
                  <button
                    type="button"
                    onClick={() => sendCode()}
                    disabled={loading || cooldown > 0}
                    className="text-primary font-semibold hover:underline underline-offset-2 disabled:opacity-50 disabled:no-underline disabled:cursor-not-allowed"
                  >
                    {cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}
                  </button>
                </div>
              </div>
            </>
          )}

          <div className="mt-8 flex items-center gap-2 justify-center text-xs text-muted-foreground/60">
            <Sparkles className="h-3 w-3" />
            <span>Powered by AI interview technology</span>
          </div>
        </motion.div>
      </div>
    </div>
  );
};

export default Auth;