# Setup: OTP login, role-fit check, formatted resume

## 1. Install and run

```
npm install        # adds the new "docx" package (Word export)
npm run dev
```

## 2. Supabase dashboard (one-time, required for OTP)

The app now signs users in with a **6-digit code emailed to them**. Supabase only emails a
code (not a link) if the email template contains `{{ .Token }}`.

1. **Authentication → Emails → Templates** (or *Email Templates*). Edit BOTH:
   - **Magic Link** (sent to existing users when they sign in)
   - **Confirm signup** (sent to new users when they sign up)

   Use a body like:

   ```html
   <h2>Your Careero code</h2>
   <p>Enter this code to continue:</p>
   <h1 style="letter-spacing:6px">{{ .Token }}</h1>
   <p>It expires soon. If you didn't request it, ignore this email.</p>
   ```

2. **Authentication → Providers → Email**: keep *Email* enabled. If your project shows an
   **Email OTP Length** setting, keep it at **6** (the app expects 6; to change it, edit
   `OTP_LENGTH` at the top of `src/pages/Auth.tsx`). You can also set the code expiry here.

3. **Email sending limits (important).** Supabase's built-in email service allows only a few
   emails per hour, which is not enough for real users. Under **Project Settings →
   Authentication → SMTP Settings** add a custom SMTP provider (Resend, Brevo, Gmail SMTP, etc.).

## 3. Deploy the edge functions

```
supabase functions deploy ats-check
supabase functions deploy fit-check      # new function
```

`GEMINI_API_KEY` must already be set as a secret (same as for the other functions).
The old functions keep running until you redeploy, so the new features won't appear before this.

## 4. What changed

| Area | Change |
|---|---|
| Login (`src/pages/Auth.tsx`, `src/contexts/AuthContext.tsx`) | Email → 6-digit code → signed in. Sign-up asks for a name, then verifies the email with a code. Resend after 60 s. Password sign-in removed from the UI. |
| ATS Checker | Target-role box, suitability banner (suitable / partial / not suitable) against the role or JD, formatting issues with severity + fix, and a **Formatted Resume** card (same template for every resume) with **Word (.docx)**, **PDF**, Copy and .txt. |
| Interview page | After you upload a resume and click Start, the resume is checked against the role/JD. If it is a weak match you see why and can **Practice anyway** or **Improve my resume**. A failed check never blocks the interview. |
| `supabase/functions/ats-check` | Role/JD fit, structured `resume_data`, no more fake "50" score on errors, higher text limits. |
| `supabase/functions/fit-check` | New: lightweight fit check used by the Interview page. |

## 5. Notes

- Password sign-in is removed from the screen, so the OTP code is the only way in through the app.
  Existing users keep their accounts and sign in with the code sent to the same email. Supabase
  itself has no switch to disable password login while keeping email OTP, so a developer calling
  the Supabase API directly could still use a password. If you need that closed too, tell me
  and I'll add a server-side check.
- The suitability verdict and the formatted resume come from the AI. They are guidance, so
  skim the formatted resume before sending it to an employer.
- `.env` is included so the app runs as-is. Don't commit it to a public repository.
