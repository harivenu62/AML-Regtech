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
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false); });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => listener.subscription.unsubscribe();
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setMessage("");
    if (!supabase) { setBusy(false); return; }
    const result = mode === "signin"
      ? await supabase.auth.signInWithPassword({ email: email.trim(), password })
      : await supabase.auth.signUp({ email: email.trim(), password });
    setBusy(false);
    if (result.error) setMessage(result.error.message);
    else if (mode === "signup" && !result.data.session) setMessage("Account created. Check your email to confirm, then sign in.");
  };

  if (loading) return <div className="auth-screen"><div className="auth-card">Loading secure workspace…</div></div>;
  if (!supabaseConfigured) return <div className="auth-screen"><div className="auth-card"><div className="brand-mark">A</div><h1>Connect your Supabase project</h1><p>Authentication is prepared, but the project URL and public anon key are not configured.</p><p className="auth-help">Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> to your deployment environment. Never add a service-role key to frontend variables.</p><a href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">Open Supabase Dashboard ↗</a></div></div>;
  if (!session) return <div className="auth-screen"><form className="auth-card" onSubmit={submit}><div className="brand-mark">A</div><div className="eyebrow">AML EUROPE REGTECH</div><h1>{mode === "signin" ? "Sign in to your workspace" : "Create your account"}</h1><p>Secure access to your AML compliance workspace.</p><label className="field"><span>Email address</span><input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} /></label><label className="field"><span>Password</span><input type="password" autoComplete={mode === "signin" ? "current-password" : "new-password"} minLength={8} required value={password} onChange={e=>setPassword(e.target.value)} /></label>{message&&<div className="form-error">{message}</div>}<button className="primary auth-submit" disabled={busy}>{busy?"Please wait…":mode==="signin"?"Sign in":"Create account"}</button><button type="button" className="text-link auth-switch" onClick={()=>{setMode(mode==="signin"?"signup":"signin");setMessage("")}}>{mode==="signin"?"New here? Create an account":"Already registered? Sign in"}</button><small>Use a strong password. Email confirmation may be required by your Supabase Auth settings.</small></form></div>;
  return <AuthContext.Provider value={{user:session.user,session}}>{children}</AuthContext.Provider>;
}
