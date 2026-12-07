import { createContext, useContext, useEffect, useState, type ReactNode, type FormEvent } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase, supabaseConfigured } from "../lib/supabase";

type AuthValue = { user: User | null; session: Session | null };
const AuthContext = createContext<AuthValue>({ user: null, session: null });
export const useAuth = () => useContext(AuthContext);

export default function AuthGate({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState<"error" | "success">("error");
  const [showResend, setShowResend] = useState(false);
  const [busy, setBusy] = useState(false);
  const hasOrganisationInvite = new URLSearchParams(window.location.search).has("invite");

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }

    // Supabase returns auth errors as URL fragments after a failed email confirmation.
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const authError = hash.get("error_description");
    const errorCode = hash.get("error_code");
    if (authError || errorCode) {
      const readable = (authError || "The email confirmation link could not be used.").replace(/\+/g, " ");
      setMessage(readable.toLowerCase().includes("expired") || errorCode === "otp_expired"
        ? "This confirmation link has expired or has already been used. Request a fresh confirmation email below."
        : readable);
      setMessageType("error");
      setShowResend(true);
      window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
    }

    let mounted = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted) return;
      if (error) {
        setMessage(error.message);
        setMessageType("error");
      }
      setSession(data.session);
      setLoading(false);
    }).catch((error: unknown) => {
      if (!mounted) return;
      setMessage(error instanceof Error ? error.message : "Could not check your sign-in session.");
      setMessageType("error");
      setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      if (next) {
        setMessage("");
        setShowResend(false);
      }
    });
    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setMessage("");
    setShowResend(false);
    try {
      if (mode === "signin") {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            // Use the actual deployed host (or localhost during local development),
            // instead of Supabase's default localhost:3000 redirect.
            emailRedirectTo: new URL(window.location.pathname + window.location.search, window.location.origin).toString(),
          },
        });
        if (error) throw error;
        if (!data.session) {
          setMessage("Account request received. Check your inbox and open the new confirmation link on this same website.");
          setMessageType("success");
          setShowResend(true);
        }
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Authentication could not be completed.");
      setMessageType("error");
      if (mode === "signup" || /email not confirmed|confirm your email|confirmation/i.test(error instanceof Error ? error.message : "")) setShowResend(true);
    } finally {
      setBusy(false);
    }
  };

  const resendConfirmation = async () => {
    if (!supabase) return;
    if (!email.trim()) {
      setMessage("Enter your email address first, then request a new confirmation email.");
      setMessageType("error");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: email.trim(),
        options: { emailRedirectTo: new URL(window.location.pathname + window.location.search, window.location.origin).toString() },
      });
      if (error) throw error;
      setMessage("A new confirmation email has been requested. Use the newest email and open its link on this website. Older links may no longer work.");
      setMessageType("success");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not resend the confirmation email.");
      setMessageType("error");
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <div className="auth-screen"><div className="auth-card">Loading secure workspace…</div></div>;
  if (!supabaseConfigured) return <div className="auth-screen"><div className="auth-card"><div className="brand-mark">A</div><h1>Connect your Supabase project</h1><p>Authentication is prepared, but the project URL and public anon key are not configured.</p><p className="auth-help">Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> to your deployment environment. Never add a service-role key to frontend variables.</p><a href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">Open Supabase Dashboard ↗</a></div></div>;
  if (!session) return <div className="auth-screen"><form className="auth-card" onSubmit={submit}>
    <div className="brand-mark">A</div><div className="eyebrow">AML EUROPE REGTECH</div>
    <h1>{mode === "signin" ? "Sign in to your workspace" : "Create your account"}</h1>
    <p>Secure access to your AML compliance workspace.</p>
    {hasOrganisationInvite&&<div className="auth-invite-notice">You have an organisation invitation. Sign in or create your account using the exact email address that received the invitation. The invitation will be checked after email confirmation.</div>}
    <label className="field"><span>Email address</span><input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} /></label>
    <label className="field"><span>Password</span><input type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} minLength={8} required value={password} onChange={e=>setPassword(e.target.value)} /></label>
    {message&&<div className={messageType==="success"?"form-success":"form-error"} role="status">{message}</div>}
    <button className="primary auth-submit" disabled={busy}>{busy?"Please wait…":mode==="signin"?"Sign in":"Create account"}</button>
    {showResend&&<button type="button" className="secondary auth-resend" disabled={busy} onClick={resendConfirmation}>{busy?"Please wait…":"Resend confirmation email"}</button>}
    <button type="button" className="text-link auth-switch" onClick={()=>{setMode(mode==="signin"?"signup":"signin");setMessage("");setShowResend(false)}}>{mode==="signin"?"New here? Create an account":"Already registered? Sign in"}</button>
    <small>Use a strong password. Email confirmation may be required by your Supabase Auth settings.</small>
  </form></div>;
  return <AuthContext.Provider value={{user:session.user,session}}>{children}</AuthContext.Provider>;
}
