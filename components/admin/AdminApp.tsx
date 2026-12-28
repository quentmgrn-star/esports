"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useAction, useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { authClient } from "@/lib/auth-client";
import { convex } from "@/components/ConvexClientProvider";
import { TEAMS, teamLabel } from "@/lib/teams";

type Me = {
  name: string;
  email: string;
  isAdmin: boolean;
  exec: boolean; // president or vice-president
  heads: string[]; // departments they head
  assoc: { department: string; teams: string[] }[];
  teams: string[]; // teams they captain
  viewer: boolean;
  full: boolean; // sees everything
  readOnly: boolean;
  board: boolean;
  label: string;
  seesMail: boolean; // admins, President, VPs, IT: "Email not sent" warnings and email statuses
} | null;
const roleLabel = (me: NonNullable<Me>) => me.label || (me.isAdmin ? "Admin" : "Member");
// Set when a sign-in or sign-up succeeds on this page; read once when the account has loaded.
const JUST_SIGNED_IN = "es-just-signed-in";
function markJustSignedIn() {
  try {
    sessionStorage.setItem(JUST_SIGNED_IN, "1");
  } catch {}
}
function takeJustSignedIn(): boolean {
  try {
    const v = sessionStorage.getItem(JUST_SIGNED_IN) === "1";
    sessionStorage.removeItem(JUST_SIGNED_IN);
    return v;
  } catch {
    return false;
  }
}

export default function AdminApp() {
  return (
    <div className="adm">
      <header className="adm-head">
        <div className="wrap">
          <a className="lockup" href="/">
            <span>ESADE SPORTS</span>
          </a>
          {convex ? <HeaderStatus /> : <span className="eyebrow">Admin</span>}
        </div>
      </header>
      {convex ? <Gate /> : <Panel title="Not configured">Convex is not configured for this deployment.</Panel>}
    </div>
  );
}

// Always says, in the header, whether you are signed in and as whom.
function HeaderStatus() {
  const { isAuthenticated } = useConvexAuth();
  const session = authClient.useSession();
  const me = useQuery(api.admin.me, isAuthenticated ? {} : "skip") as Me | undefined;
  const email = me?.email ?? session.data?.user?.email;
  return (
    <div className="adm-status">
      <a href="/">← Public site</a>
      {me?.label && <a href="/#hub-overview">Hub</a>}
      {email ? (
        <>
          <span className="adm-badge">
            <i>{me?.isAdmin ? "Admin" : me?.teams?.length ? "Captain" : "Signed in"}</i> {email}
          </span>
          <button type="button" onClick={() => authClient.signOut()}>
            Sign out
          </button>
        </>
      ) : (
        <span className="adm-badge adm-badge-off">
          <i>Not signed in</i>
        </span>
      )}
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <main className="wrap adm-main">
      <div className="adm-card">
        <h1 className="display adm-title">{title}</h1>
        {children}
      </div>
    </main>
  );
}

function Gate() {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const session = authClient.useSession();
  const me = useQuery(api.admin.me, isAuthenticated ? {} : "skip") as Me | undefined;
  const mustChange = useQuery(api.passwords.mustChange, isAuthenticated ? {} : "skip") as boolean | undefined;
  const signedInEmail = session.data?.user?.email;
  // First successful sign-in: recorded once in Convex, which notifies the right people (also done on the site).
  const recordFirstLogin = useMutation(api.notifications.recordFirstLogin);
  const memberEmail = me?.label ? me.email : "";
  useEffect(() => {
    if (memberEmail) recordFirstLogin({}).catch(() => {});
  }, [memberEmail]); // eslint-disable-line react-hooks/exhaustive-deps
  // "Forgot password?" email link: /admin?reset=<token>&lang=xx
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const l = q.get("lang");
    if (l === "en" || l === "ca" || l === "es") {
      try {
        localStorage.setItem("es-lang", l);
      } catch {}
    }
    if (q.get("reset")) setResetToken(q.get("reset"));
  }, []);

  if (resetToken)
    return (
      <ResetPassword
        token={resetToken}
        onDone={(msg) => {
          window.history.replaceState(null, "", "/admin");
          setResetToken(null);
          setNotice(msg);
        }}
      />
    );
  if (isLoading || session.isPending || (isAuthenticated && me === undefined)) {
    return <Panel title="Loading">Checking your session…</Panel>;
  }
  // Signed in with Better Auth, but Convex has not accepted the session (yet).
  if (signedInEmail && (!isAuthenticated || !me)) return <Connecting email={signedInEmail} convexOk={isAuthenticated} />;
  if (!isAuthenticated || !me) return <AuthForm notice={notice} />;
  // Signed in with a temporary password set by an admin: choose your own first.
  if (mustChange) return <ChooseOwnPassword />;
  // Right after signing in or creating an account, everyone except admins, the President and VPs
  // goes to the Hub (their home). /admin stays reachable from the Hub for requests, try-outs, etc.
  if (takeJustSignedIn() && me.label && !me.isAdmin && !me.exec) {
    window.location.replace("/#hub-overview");
    return <Panel title="Opening the Hub">Taking you to the Hub…</Panel>;
  }
  if (!me.label) {
    return (
      <Panel title="No access">
        <p className="adm-p">
          {me.email} has no approved role yet. Request access on the <a href="/#signin">Members page</a>; the Board or an
          admin will approve it.
        </p>
        <SignOut />
      </Panel>
    );
  }
  return <Dashboard me={me} />;
}

// Shown between a successful sign-in and Convex accepting the session. After a few
// seconds it checks the Convex token itself and says what is wrong.
function Connecting({ email, convexOk }: { email: string; convexOk: boolean }) {
  const [detail, setDetail] = useState("");
  useEffect(() => {
    const t = setTimeout(async () => {
      if (convexOk) {
        setDetail("Convex accepted your session but could not find your user. Sign out and sign in again.");
        return;
      }
      try {
        const res = (await authClient.$fetch("/convex/token", { method: "GET" })) as {
          data?: { token?: string } | null;
          error?: { status?: number; message?: string } | null;
        };
        if (res.error || !res.data?.token) {
          setDetail(`Could not get a Convex token: ${res.error?.message || "no token"}${res.error?.status ? ` (HTTP ${res.error.status})` : ""}.`);
        } else {
          setDetail("A Convex token was issued, but Convex rejected it. The Convex functions or auth config on this deployment are probably out of date: redeploy so the build runs \"npx convex deploy\".");
        }
      } catch (e) {
        setDetail(`Could not reach the sign-in service: ${e instanceof Error ? e.message : String(e)}.`);
      }
    }, 5000);
    return () => clearTimeout(t);
  }, [convexOk]);

  return (
    <Panel title="Signing in">
      <p className="adm-p">Signed in as {email}. Connecting to the database…</p>
      {detail && <p className="err">{detail}</p>}
      <SignOut />
    </Panel>
  );
}

function SignOut() {
  return (
    <button className="btn btn-ghost-navy" type="button" onClick={() => authClient.signOut()}>
      Sign out
    </button>
  );
}

// Turns a Better Auth error into something actionable, including the HTTP status.
function describeError(e: { message?: string; status?: number; statusText?: string }) {
  const status = e.status ? ` (HTTP ${e.status}${e.statusText ? " " + e.statusText : ""})` : "";
  if (e.message) return e.message + status;
  if (e.status === 404)
    return "The sign-in service was not found on Convex: the Convex functions are probably not deployed to this deployment" + status + ".";
  if (e.status && e.status >= 500)
    return "Server error in Convex. Open the Convex dashboard, Logs tab, for the details (often BETTER_AUTH_SECRET or SITE_URL missing on this deployment)" + status + ".";
  return "Something went wrong" + status + ". Please try again.";
}

// Same three languages as the public site; uses the language picked there (saved as "es-lang").
const MEMBERS_ONLY = {
  en: ["Members-only access", "Reserved for Esade Sports association members and team captains. Not for visitors or students in general.", "Want to get involved?", "Join the association"],
  ca: ["Accés només per a membres", "Reservat als membres de l'associació Esade Sports i als capitans dels equips. No és per a visitants ni per a estudiants en general.", "Vols implicar-t'hi?", "Uneix-te a l'associació"],
  es: ["Acceso solo para miembros", "Reservado a los miembros de la asociación Esade Sports y a los capitanes de los equipos. No es para visitantes ni para estudiantes en general.", "¿Quieres participar?", "Únete a la asociación"],
};

type Lang = keyof typeof MEMBERS_ONLY;
// The language picked on the public site or on this page (saved as "es-lang").
function useLang(): [Lang, (l: Lang) => void] {
  const [lang, setLang] = useState<Lang>("en");
  useEffect(() => {
    try {
      const v = localStorage.getItem("es-lang");
      if (v === "ca" || v === "es") setLang(v);
    } catch {}
  }, []);
  return [
    lang,
    (l: Lang) => {
      setLang(l);
      try {
        localStorage.setItem("es-lang", l);
      } catch {}
    },
  ];
}

function MembersOnlyNotice({ lang, setLang }: { lang: Lang; setLang: (l: Lang) => void }) {
  const [title, body, ask, link] = MEMBERS_ONLY[lang];
  return (
    <div className="members-only" role="note">
      <strong>{title}</strong>
      <p>{body}</p>
      <p className="mo-join">
        {ask}{" "}
        <a href="/#apply-associate" target="_blank" rel="noopener">
          {link}
        </a>
      </p>
      <div className="lang" role="group" aria-label="Language">
        {(["en", "ca", "es"] as const).map((l) => (
          <button
            key={l}
            type="button"
            aria-pressed={lang === l}
            onClick={() => setLang(l)}
          >
            {l.toUpperCase()}
          </button>
        ))}
      </div>
    </div>
  );
}

// Password help texts (sign-in page, reset link page, temporary password).
const PW = {
  en: {
    forgot: "Forgot password?",
    forgotTitle: "Reset your password",
    forgotIntro: "Enter the email of your account. We will email you a link to choose a new password.",
    send: "Email me a link",
    sent: "If an account exists for this email, a link to choose a new password is on its way. It works for 1 hour.",
    noEmail: "No email after a few minutes? Check your spam folder, or ask an association admin (or the President or a Vice-president) to set a temporary password for you.",
    back: "Back to sign in",
    newTitle: "Choose a new password",
    newPw: "New password (at least 8 characters)",
    again: "Type it again",
    mismatch: "The two passwords are not the same.",
    save: "Save my new password",
    done: "Password changed. Sign in with your new password.",
    expired: "This link has expired or was already used. Ask for a new one with \"Forgot password?\".",
    tempTitle: "Choose your own password",
    tempIntro: "You signed in with a temporary password. Choose your own password to continue.",
    tempCurrent: "Temporary password",
    wait: "Please wait…",
  },
  ca: {
    forgot: "Has oblidat la contrasenya?",
    forgotTitle: "Restableix la contrasenya",
    forgotIntro: "Escriu el correu del teu compte. T'enviarem un enllaç per triar una contrasenya nova.",
    send: "Envia'm un enllaç",
    sent: "Si hi ha un compte amb aquest correu, t'arribarà un enllaç per triar una contrasenya nova. Funciona durant 1 hora.",
    noEmail: "No t'arriba cap correu al cap d'uns minuts? Mira la carpeta de correu brossa, o demana a un administrador de l'associació (o al president o a un vicepresident) que et posi una contrasenya temporal.",
    back: "Torna a iniciar sessió",
    newTitle: "Tria una contrasenya nova",
    newPw: "Contrasenya nova (mínim 8 caràcters)",
    again: "Escriu-la una altra vegada",
    mismatch: "Les dues contrasenyes no són iguals.",
    save: "Desa la contrasenya nova",
    done: "Contrasenya canviada. Inicia sessió amb la contrasenya nova.",
    expired: "Aquest enllaç ha caducat o ja s'ha fet servir. Demana'n un de nou amb \"Has oblidat la contrasenya?\".",
    tempTitle: "Tria la teva contrasenya",
    tempIntro: "Has iniciat sessió amb una contrasenya temporal. Tria la teva pròpia contrasenya per continuar.",
    tempCurrent: "Contrasenya temporal",
    wait: "Un moment…",
  },
  es: {
    forgot: "¿Has olvidado la contraseña?",
    forgotTitle: "Restablece tu contraseña",
    forgotIntro: "Escribe el correo de tu cuenta. Te enviaremos un enlace para elegir una contraseña nueva.",
    send: "Envíame un enlace",
    sent: "Si existe una cuenta con este correo, te llegará un enlace para elegir una contraseña nueva. Funciona durante 1 hora.",
    noEmail: "¿No te llega ningún correo al cabo de unos minutos? Mira la carpeta de spam, o pide a un administrador de la asociación (o al presidente o a un vicepresidente) que te ponga una contraseña temporal.",
    back: "Volver a iniciar sesión",
    newTitle: "Elige una contraseña nueva",
    newPw: "Contraseña nueva (mínimo 8 caracteres)",
    again: "Escríbela otra vez",
    mismatch: "Las dos contraseñas no son iguales.",
    save: "Guardar la contraseña nueva",
    done: "Contraseña cambiada. Inicia sesión con tu contraseña nueva.",
    expired: "Este enlace ha caducado o ya se ha usado. Pide uno nuevo con \"¿Has olvidado la contraseña?\".",
    tempTitle: "Elige tu propia contraseña",
    tempIntro: "Has iniciado sesión con una contraseña temporal. Elige tu propia contraseña para continuar.",
    tempCurrent: "Contraseña temporal",
    wait: "Un momento…",
  },
};

// Opened from the "Forgot password?" email: choose a new password with the one-hour token.
function ResetPassword({ token, onDone }: { token: string; onDone: (notice: string) => void }) {
  const [lang] = useLang();
  const t = PW[lang];
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pw !== pw2) return setError(t.mismatch);
    setError("");
    setBusy(true);
    try {
      const res = await authClient.resetPassword({ newPassword: pw, token });
      if (res.error) setError(res.error.code === "INVALID_TOKEN" || res.error.status === 400 ? t.expired : describeError(res.error));
      else return onDone(t.done);
    } catch (err) {
      setError(`Could not reach the server (${err instanceof Error ? err.message : String(err)}).`);
    }
    setBusy(false);
  }
  return (
    <Panel title={t.newTitle}>
      <form className="adm-form" onSubmit={submit}>
        <label className="field">
          {t.newPw}
          <input type="password" required minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
        </label>
        <label className="field">
          {t.again}
          <input type="password" required minLength={8} value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />
        </label>
        {error && <p className="err">{error}</p>}
        <button className="btn btn-blue" type="submit" disabled={busy}>
          {busy ? t.wait : t.save}
        </button>
      </form>
      <button className="adm-link" type="button" onClick={() => onDone("")}>
        {t.back}
      </button>
    </Panel>
  );
}

// Signed in with a temporary password set by an admin / President / VP.
function ChooseOwnPassword() {
  const [lang] = useLang();
  const t = PW[lang];
  const done = useMutation(api.passwords.changed);
  const [current, setCurrent] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pw !== pw2) return setError(t.mismatch);
    setError("");
    setBusy(true);
    try {
      const res = await authClient.changePassword({ currentPassword: current, newPassword: pw, revokeOtherSessions: true });
      if (res.error) setError(describeError(res.error));
      else await done({});
    } catch (err) {
      setError(`Could not reach the server (${err instanceof Error ? err.message : String(err)}).`);
    }
    setBusy(false);
  }
  return (
    <Panel title={t.tempTitle}>
      <p className="adm-p">{t.tempIntro}</p>
      <form className="adm-form" onSubmit={submit}>
        <label className="field">
          {t.tempCurrent}
          <input type="password" required value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
        </label>
        <label className="field">
          {t.newPw}
          <input type="password" required minLength={8} value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
        </label>
        <label className="field">
          {t.again}
          <input type="password" required minLength={8} value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />
        </label>
        {error && <p className="err">{error}</p>}
        <button className="btn btn-blue" type="submit" disabled={busy}>
          {busy ? t.wait : t.save}
        </button>
      </form>
      <SignOut />
    </Panel>
  );
}

function AuthForm({ notice = "" }: { notice?: string }) {
  const [lang, setLang] = useLang();
  const t = PW[lang];
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">("signin");
  const [sent, setSent] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    if (mode === "forgot") {
      try {
        // Same answer whether or not the account exists (Better Auth), so nobody can check who has one.
        const res = await authClient.requestPasswordReset({ email, redirectTo: `/admin?lang=${lang}` });
        if (res.error) setError(describeError(res.error));
        else setSent(true);
      } catch (err) {
        setError(`Could not reach the server (${err instanceof Error ? err.message : String(err)}).`);
      }
      setBusy(false);
      return;
    }
    try {
      const res =
        mode === "signin"
          ? await authClient.signIn.email({ email, password })
          : await authClient.signUp.email({ email, password, name: name || email });
      if (!res.error) markJustSignedIn();
      if (res.error) {
        // First-timers often press "Sign in" before creating their account: say what to do, not only "Invalid email or password".
        const firstTime =
          mode === "signin" && (res.error.status === 401 || /invalid email or password/i.test(res.error.message || ""))
            ? ' First time here? Click "No account yet? Create one" below and use the email the Board approved.'
            : "";
        setError(describeError(res.error) + firstTime);
      }
    } catch (err) {
      setError(`Could not reach the server (${err instanceof Error ? err.message : String(err)}).`);
    }
    setBusy(false);
  }

  if (mode === "forgot")
    return (
      <Panel title={t.forgotTitle}>
        <MembersOnlyNotice lang={lang} setLang={setLang} />
        {sent ? (
          <p className="adm-p adm-ok" role="status">
            {t.sent}
          </p>
        ) : (
          <>
            <p className="adm-p">{t.forgotIntro}</p>
            <form className="adm-form" onSubmit={submit}>
              <label className="field">
                Email
                <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
              </label>
              {error && <p className="err">{error}</p>}
              <button className="btn btn-blue" type="submit" disabled={busy}>
                {busy ? t.wait : t.send}
              </button>
            </form>
          </>
        )}
        <p className="adm-p adm-sub">{t.noEmail}</p>
        <button
          className="adm-link"
          type="button"
          onClick={() => {
            setMode("signin");
            setSent(false);
            setError("");
          }}
        >
          {t.back}
        </button>
      </Panel>
    );

  return (
    <Panel title={mode === "signin" ? "Sign in" : "Create account"}>
      <MembersOnlyNotice lang={lang} setLang={setLang} />
      {notice && (
        <p className="adm-p adm-ok" role="status">
          {notice}
        </p>
      )}
      <p className="adm-p">
        {mode === "signin"
          ? "Members area for approved captains, Board members and associates. First time? Create your account first (link below)."
          : "Use the exact email the Board approved (or an admin added). Not approved yet? Send a request on the Members page first."}
      </p>
      <form className="adm-form" onSubmit={submit}>
        {mode === "signup" && (
          <label className="field">
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          </label>
        )}
        <label className="field">
          Email
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </label>
        <label className="field">
          Password
          <input
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
          />
        </label>
        {error && <p className="err">{error}</p>}
        <button className="btn btn-blue" type="submit" disabled={busy}>
          {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
        </button>
      </form>
      {mode === "signin" && (
        <button
          className="adm-link"
          type="button"
          onClick={() => {
            setMode("forgot");
            setError("");
          }}
        >
          {t.forgot}
        </button>
      )}
      <button
        className="adm-link"
        type="button"
        onClick={() => {
          setMode(mode === "signin" ? "signup" : "signin");
          setError("");
        }}
      >
        {mode === "signin" ? "No account yet? Create one" : "Already have an account? Sign in"}
      </button>
    </Panel>
  );
}

// Phone with a WhatsApp link (wa.me needs digits only).
function Phone({ value }: { value?: string }) {
  if (!value) return <>—</>;
  const digits = value.replace(/\D/g, "");
  return (
    <>
      <a href={`tel:${value}`}>{value}</a>
      {" · "}
      <a href={`https://wa.me/${digits}`} target="_blank" rel="noopener noreferrer">
        WhatsApp
      </a>
    </>
  );
}

// Top-level switch between the admin sections.
type Section = "organisation" | "requests" | "alumni";
const SECTION_TITLE: Record<Section, string> = {
  organisation: "Organisation",
  requests: "People & requests",
  alumni: "Alumni profiles",
};

function ConfirmEmail({ status }: { status?: string }) {
  if (!status) return <>Not recorded</>;
  if (status === "sent") return <>Sent</>;
  return <span className="adm-mailfail" title={status}>Email not sent · {status}</span>;
}

// /admin keeps only what the Hub does not have: Organisation, People & requests and Alumni profiles.
// Applications, try-outs, contact messages, emails not sent, captains and chat are in the Hub (Inbox, People, Chat).
function Dashboard({ me }: { me: NonNullable<Me> }) {
  const approves = me.board && !me.readOnly;
  // Organisation (every member and email): admins, President and VPs only.
  const seesOrg = me.isAdmin || me.exec;
  const [section, setSection] = useState<Section>(approves ? "requests" : seesOrg ? "organisation" : "alumni");
  // /admin#people (link from the Hub) opens "People & requests".
  useEffect(() => {
    if (approves && window.location.hash === "#people") setSection("requests");
  }, [approves]);
  const requests = useQuery(api.org.manageable, approves ? {} : "skip") as MemberRow[] | null | undefined;
  const waiting = (requests ?? []).filter((r) => r.status === "requested").length;
  const tabs: [Section, boolean, number?][] = [
    ["requests", approves, waiting],
    ["organisation", seesOrg],
    ["alumni", me.full],
  ];
  const shown = tabs.filter(([, show]) => show);
  return (
    <main className="wrap adm-main">
      <div className="adm-top">
        <div>
          <p className="eyebrow">
            Signed in as {me.email} · {roleLabel(me)}
          </p>
          <h1 className="display adm-title">{shown.length ? SECTION_TITLE[section] : "Members area"}</h1>
        </div>
        <div className="adm-user">
          <a className="btn btn-blue" href="/#hub-overview">
            Open the Hub
          </a>
          <SignOut />
        </div>
      </div>
      <nav className="adm-sections" aria-label="Admin sections">
        {shown.map(([k, , n]) => (
          <button key={k} type="button" aria-pressed={section === k} onClick={() => setSection(k)}>
            {SECTION_TITLE[k]}
            {!!n && <span>{n}</span>}
          </button>
        ))}
      </nav>
      <p className="adm-p">
        Applications, try-outs, contact messages and emails not sent are in the <a href="/#hub-inbox">Hub Inbox</a>; chat and captains
        are in the <a href="/#hub-overview">Hub</a> too.
      </p>
      {me.readOnly && (
        <p className="adm-p adm-readonly">View-only access: you can see everything, but not change anything.</p>
      )}
      {section === "requests" && approves ? (
        <Requests me={me} rows={requests ?? undefined} />
      ) : section === "organisation" && seesOrg ? (
        <Organisation me={me} />
      ) : section === "alumni" && me.full ? (
        <AlumniProfiles />
      ) : null}
    </main>
  );
}

// ---------- Captains (admins only) ----------
type Captain = { _id: string; email: string; name?: string; teams: string[]; vice?: string[] };

type AlumniStatus = "pending" | "approved" | "rejected";
type AlumniProfile = {
  confirmEmail?: string;
  _id: string;
  _creationTime: number;
  first: string;
  last: string;
  nationality: string;
  programme: string;
  grad: number;
  sports: string[];
  esadeRole?: string;
  headline?: string;
  exUni: string;
  exCity: string;
  inCo: string;
  inRole: string;
  interns: { co: string; role: string; year?: string }[];
  assocs: { name: string }[];
  linkedin?: string;
  photo?: string;
  email: string;
  phone?: string;
  status: AlumniStatus;
};
const ALUMNI_TABS: [AlumniStatus, string][] = [
  ["pending", "Waiting for approval"],
  ["approved", "On the website"],
  ["rejected", "Rejected"],
];

// Profiles sent from the Alumni corner. Approving one publishes it (without email and phone).
function AlumniProfiles() {
  const rows = useQuery(api.admin.listAlumniProfiles, {}) as AlumniProfile[] | undefined;
  const setStatus = useMutation(api.admin.setAlumniStatus);
  const remove = useMutation(api.admin.deleteAlumniProfile);
  const [tab, setTab] = useState<AlumniStatus>("pending");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const list = (rows ?? []).filter((r) => r.status === tab);
  async function run(r: AlumniProfile, what: "approved" | "rejected" | "delete") {
    setMsg(null);
    const who = `${r.first} ${r.last}`.trim() || "This profile";
    try {
      if (what === "delete") await remove({ id: r._id as never });
      else await setStatus({ id: r._id as never, status: what });
      setConfirmDelete(null);
      setMsg({
        ok: true,
        text: what === "approved" ? `${who} is approved and now shows on the website.` : what === "rejected" ? `${who} is hidden from the website (in Rejected).` : `${who} was deleted.`,
      });
    } catch (err) {
      setMsg({ ok: false, text: errText(err) });
    }
  }
  return (
    <>
      <p className="adm-p">
        Alumni send their profile from the Alumni corner, without an account. Approve it to show it on the website. Email
        and phone are never shown publicly, only here.
      </p>
      <nav className="adm-tabs" role="tablist" aria-label="Profile status">
        {ALUMNI_TABS.map(([k, label]) => (
          <button key={k} type="button" className="adm-tab" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
            {label} <span>{(rows ?? []).filter((r) => r.status === k).length}</span>
          </button>
        ))}
      </nav>
      {msg && (
        <p className={`adm-msg ${msg.ok ? "ok" : "bad"}`} role={msg.ok ? "status" : "alert"}>
          {msg.text}
        </p>
      )}
      {rows === undefined ? (
        <p className="adm-p">Loading…</p>
      ) : list.length === 0 ? (
        <p className="adm-p">No profiles here.</p>
      ) : (
        <div className="adm-alumni">
          {list.map((r) => (
            <article key={r._id} className="adm-alumni-card">
              <header>
                {r.photo ? <img src={r.photo} alt="" /> : <div className="adm-av">{(r.first[0] ?? "") + (r.last[0] ?? "")}</div>}
                <div>
                  <strong>
                    {r.first} {r.last}
                  </strong>
                  <span className="adm-sub">
                    {r.programme} · Class of {r.grad} · {r.nationality}
                  </span>
                  <span className="adm-sub">Sent {new Date(r._creationTime).toLocaleDateString("en-GB")}</span>
                </div>
              </header>
              <dl>
                {r.confirmEmail && r.confirmEmail !== "sent" && (
                  <>
                    <dt>Confirmation</dt>
                    <dd>
                      <ConfirmEmail status={r.confirmEmail} />
                    </dd>
                  </>
                )}
                <dt>Sports</dt>
                <dd>{r.sports.join(", ")}{r.esadeRole ? ` · ${r.esadeRole}` : ""}</dd>
                {r.headline && (
                  <>
                    <dt>Now</dt>
                    <dd>{r.headline}</dd>
                  </>
                )}
                <dt>Exchange</dt>
                <dd>
                  {r.exUni}, {r.exCity}
                </dd>
                <dt>Internship</dt>
                <dd>
                  {r.inRole}, {r.inCo}
                  {r.interns.map((x, i) => (
                    <span key={i} className="adm-sub">
                      {x.role} {x.co && `· ${x.co}`} {x.year && `· ${x.year}`}
                    </span>
                  ))}
                </dd>
                <dt>Associations</dt>
                <dd>{r.assocs.map((x) => x.name).join(", ")}</dd>
                <dt>Email</dt>
                <dd>
                  <a href={`mailto:${r.email}`}>{r.email}</a>
                </dd>
                {r.phone && (
                  <>
                    <dt>Phone</dt>
                    <dd>
                      <Phone value={r.phone} />
                    </dd>
                  </>
                )}
                {r.linkedin && (
                  <>
                    <dt>LinkedIn</dt>
                    <dd>
                      <a href={`https://${r.linkedin}`} target="_blank" rel="noopener noreferrer">
                        {r.linkedin}
                      </a>
                    </dd>
                  </>
                )}
              </dl>
              <div className="adm-alumni-actions">
                {r.status !== "approved" && (
                  <button className="btn btn-blue" type="button" onClick={() => run(r, "approved")}>
                    Approve
                  </button>
                )}
                {r.status !== "rejected" && (
                  <button className="btn btn-ghost-navy" type="button" onClick={() => run(r, "rejected")}>
                    {r.status === "approved" ? "Hide from website" : "Reject"}
                  </button>
                )}
                {confirmDelete === r._id ? (
                  <button className="btn btn-ghost-navy adm-danger" type="button" onClick={() => run(r, "delete")}>
                    Confirm delete
                  </button>
                ) : (
                  <button className="btn btn-ghost-navy" type="button" onClick={() => setConfirmDelete(r._id)}>
                    Delete
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}

// ---------- Organisation, requests and chat ----------
type Person = { name: string | null; email: string; teams?: string[]; position?: string };
type MemberRow = {
  _id: string;
  email: string;
  name: string;
  role: "board" | "associate" | "captain" | "vicecaptain" | "viewer";
  position?: Position;
  department?: string;
  teams?: string[];
  note?: string;
  status: "requested" | "approved" | "rejected" | "revoked";
  requestedAt: number;
  decidedBy?: string;
  decidedAt?: number;
};
type Position = "president" | "vice-president" | "head";
type AddKind = Position | "associate" | "captain" | "vicecaptain" | "viewer";
const ADD_LABEL: Record<AddKind, string> = {
  president: "President",
  "vice-president": "Vice-president",
  head: "Head of department",
  associate: "Associate",
  captain: "Captain",
  vicecaptain: "Vice-captain",
  viewer: "View only (Student Council)",
};
const ROLE_LABEL = { board: "Board", associate: "Associate", captain: "Captain", vicecaptain: "Vice-captain", viewer: "View only (Student Council)" };
const POSITION_LABEL: Record<Position, string> = { president: "President", "vice-president": "Vice-president", head: "Head of department" };
const whereOf = (m: Pick<MemberRow, "role" | "department" | "teams" | "position">) =>
  [m.role === "board" ? POSITION_LABEL[m.position ?? "head"] : "", m.department ?? "", (m.teams ?? []).map(teamLabel).join(", ")]
    .filter(Boolean)
    .join(" · ");
const errText = (err: unknown) => (err instanceof Error ? err.message.replace(/^[\s\S]*ConvexError:\s*/, "").split("\n")[0] : String(err));

function PersonLine({ p, tag, reset }: { p: Person; tag?: string; reset?: boolean }) {
  return (
    <li>
      <strong>{p.name || p.email.split("@")[0]}</strong>
      {tag && <i className="adm-tag">{tag}</i>}
      <a className="adm-sub" href={`mailto:${p.email}`}>
        {p.email}
      </a>
      {reset && <TempPassword email={p.email} name={p.name || p.email} />}
    </li>
  );
}

// Organisation tab: set a temporary password for someone who forgot theirs. Shown once, never emailed or stored.
function TempPassword({ email, name }: { email: string; name: string }) {
  const setTemporary = useAction(api.passwords.setTemporary);
  const [step, setStep] = useState<"idle" | "confirm" | "busy" | "done">("idle");
  const [pw, setPw] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  async function go() {
    setStep("busy");
    setError("");
    try {
      const r = await setTemporary({ email });
      setPw(r.password);
      setStep("done");
    } catch (e) {
      const data = (e as { data?: unknown }).data;
      setError(typeof data === "string" ? data : e instanceof Error ? e.message : String(e));
      setStep("idle");
    }
  }
  if (step === "idle")
    return (
      <span className="adm-temp-line">
        <button className="adm-link adm-temp-btn" type="button" onClick={() => setStep("confirm")}>
          Temporary password
        </button>
        {error && <span className="err">{error}</span>}
      </span>
    );
  if (step === "done")
    return (
      <div className="adm-temp" role="status">
        <p>
          Temporary password for <strong>{name}</strong>:
        </p>
        <p className="adm-temp-pw">
          <code>{pw}</code>
          <button
            type="button"
            className="btn btn-ghost-navy"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(pw);
                setCopied(true);
              } catch {}
            }}
          >
            {copied ? "Copied" : "Copy"}
          </button>
        </p>
        <p className="adm-sub">
          Shown only once. Give it to them in person or by private message (not by email). When they sign in, they will be asked to
          choose their own password.
        </p>
        <button
          className="adm-link"
          type="button"
          onClick={() => {
            setPw("");
            setCopied(false);
            setStep("idle");
          }}
        >
          Done, hide it
        </button>
      </div>
    );
  return (
    <div className="adm-temp">
      <p>
        Set a temporary password for <strong>{name}</strong>? Their current password stops working and they are signed out
        everywhere.
      </p>
      <p className="adm-temp-pw">
        <button className="btn btn-blue" type="button" disabled={step === "busy"} onClick={go}>
          {step === "busy" ? "Please wait…" : "Yes, set it"}
        </button>
        <button className="btn btn-ghost-navy" type="button" disabled={step === "busy"} onClick={() => setStep("idle")}>
          Cancel
        </button>
      </p>
    </div>
  );
}

// Last password resets (temporary passwords and "Forgot password?" emails), newest first.
function PasswordHistory() {
  const rows = useQuery(api.passwords.recent, {}) as
    | { email: string; kind: "temporary" | "reset-email"; by: string | null; at: number; mustChange: boolean; emailStatus: string | null }[]
    | undefined;
  return (
    <section>
      <h2 className="adm-h3">Password help</h2>
      <p className="adm-p">
        Forgot their password? They click &quot;Forgot password?&quot; on the sign-in page and get a link by email. If no email arrives,
        click &quot;Temporary password&quot; next to their name above and pass it on in person.
      </p>
      {rows?.length ? (
        <ul className="adm-people">
          {rows.map((r, i) => (
            <li key={i}>
              <strong>{r.email}</strong>
              <i className="adm-tag">{r.kind === "temporary" ? "Temporary password" : "Reset link"}</i>
              <span className="adm-sub">
                {new Date(r.at).toLocaleString("en-GB")}
                {r.kind === "temporary"
                  ? ` · set by ${r.by ?? "?"}${r.mustChange ? " · not changed yet" : " · own password chosen"}`
                  : r.emailStatus === "sent"
                    ? " · email sent"
                    : r.emailStatus === "sending"
                      ? " · sending"
                      : ` · email not sent (${r.emailStatus ?? "?"})`}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="adm-sub">No password resets yet.</p>
      )}
    </section>
  );
}

function Organisation({ me }: { me: NonNullable<Me> }) {
  const o = useQuery(api.org.overview, {}) as
    | {
        admins: Person[];
        exec: Person[];
        departments: { name: string; heads: Person[]; associates: Person[] }[];
        teams: { id: string; captains: (Person & { vice?: boolean })[] }[];
        viewers: Person[];
      }
    | null
    | undefined;
  if (o === undefined) return <p className="adm-p">Loading…</p>;
  if (o === null) return <p className="adm-p">Not authorised.</p>;
  const sports = [...new Set(TEAMS.map((t) => t.sport))];
  // Same rule as convex/passwords.ts: not yourself; only an admin resets an admin, the President or a VP.
  const canReset = (p: Person, top = false) => !me.readOnly && p.email !== me.email && (me.isAdmin || (me.exec && !top));
  return (
    <div className="adm-org">
      <section>
        <h2 className="adm-h3">Admin</h2>
        <ul className="adm-people">
          {o.admins.map((p) => (
            <PersonLine key={p.email} p={p} tag="Admin" reset={canReset(p, true)} />
          ))}
        </ul>
      </section>
      <section>
        <h2 className="adm-h3">President and vice-presidents</h2>
        <ul className="adm-people">
          {o.exec.length ? o.exec.map((p) => <PersonLine key={p.email} p={p} tag={p.position} reset={canReset(p, true)} />) : <li className="adm-sub">Not set yet</li>}
        </ul>
      </section>
      <section>
        <h2 className="adm-h3">Departments (head first, then associates)</h2>
        <div className="adm-org-grid">
          {o.departments.map((d) => (
            <article key={d.name} className="adm-org-card">
              <h3>{d.name}</h3>
              <ul className="adm-people">
                {d.heads.length ? d.heads.map((p) => <PersonLine key={p.email} p={p} tag="Head" reset={canReset(p)} />) : <li className="adm-sub">No head yet</li>}
                {d.associates.map((p) => (
                  <PersonLine key={p.email} p={p} tag={(p.teams ?? []).map(teamLabel).join(", ")} reset={canReset(p)} />
                ))}
              </ul>
              {!d.associates.length && <p className="adm-sub">No associates yet</p>}
            </article>
          ))}
        </div>
      </section>
      {o.viewers.length > 0 && (
        <section>
          <h2 className="adm-h3">View only</h2>
          <ul className="adm-people">
            {o.viewers.map((p) => (
              <PersonLine key={p.email} p={p} tag="Student Council" reset={canReset(p)} />
            ))}
          </ul>
        </section>
      )}
      <section>
        <h2 className="adm-h3">Team captains</h2>
        <div className="adm-org-grid">
          {sports.map((sp) => (
            <article key={sp} className="adm-org-card">
              <h3>{sp}</h3>
              <ul className="adm-people">
                {o.teams
                  .filter((t) => TEAMS.find((x) => x.id === t.id)?.sport === sp)
                  .map((t) => {
                    const squad = TEAMS.find((x) => x.id === t.id)?.squad;
                    return t.captains.length ? (
                      t.captains.map((p) => (
                        <PersonLine key={t.id + p.email} p={p} tag={p.vice ? `${squad} · vice-captain` : squad} reset={canReset(p)} />
                      ))
                    ) : (
                      <li key={t.id} className="adm-sub">
                        {squad}: no captain yet
                      </li>
                    );
                  })}
              </ul>
            </article>
          ))}
        </div>
      </section>
      <PasswordHistory />
    </div>
  );
}

const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DEPARTMENT_LIST = ["Finance", "Media & Marketing", "Operations", "Partnerships", "IT"]; // same as convex/roles.ts

function Requests({ me, rows }: { me: NonNullable<Me>; rows: MemberRow[] | undefined }) {
  const decide = useMutation(api.org.decide);
  const add = useMutation(api.org.addMember);
  const [tab, setTab] = useState<"requested" | "approved" | "closed">("requested");
  const [error, setError] = useState("");
  // Admin, President and VPs add anyone; heads add associates of their own department, captains and vice-captains (checked again in Convex: org.canAdd).
  const addsAnyone = me.isAdmin || me.exec;
  // Only an admin adds (or removes) the President.
  const kinds: AddKind[] = me.isAdmin
    ? ["president", "vice-president", "head", "associate", "captain", "vicecaptain", "viewer"]
    : me.exec
      ? ["vice-president", "head", "associate", "captain", "vicecaptain", "viewer"]
      : ["associate", "captain", "vicecaptain"];
  const depts = addsAnyone ? DEPARTMENT_LIST : me.heads;
  const [f, setF] = useState({ email: "", name: "", kind: kinds[0], department: depts[0] ?? "", teams: [] as string[] });
  const isBoard = f.kind === "president" || f.kind === "vice-president" || f.kind === "head";
  const role: MemberRow["role"] = isBoard ? "board" : (f.kind as MemberRow["role"]);
  const needsDept = f.kind === "associate" || f.kind === "head";
  const needsTeams = f.kind === "associate" || f.kind === "captain" || f.kind === "vicecaptain";
  const [added, setAdded] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [fresh, setFresh] = useState("");
  const [busy, setBusy] = useState(false);
  const list = (rows ?? []).filter((r) => (tab === "closed" ? r.status === "rejected" || r.status === "revoked" : r.status === tab));
  async function act(id: string, decision: "approved" | "rejected" | "revoked") {
    setError("");
    setNotice("");
    const who = (rows ?? []).find((r) => r._id === id)?.name ?? "This person";
    try {
      await decide({ id: id as never, decision });
      setNotice(
        decision === "approved"
          ? `${who} was approved. They are now in the Approved tab.`
          : decision === "rejected"
            ? `${who}'s request was rejected. It is now in Rejected or removed.`
            : `${who} was removed. They are now in Rejected or removed.`,
      );
    } catch (err) {
      setError(errText(err));
    }
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError("");
    setAdded("");
    const name = f.name.trim();
    const email = f.email.trim().toLowerCase();
    const missing = !name ? "Enter their name." : !email ? "Enter the email they will sign in with." : !EMAIL_OK.test(email) ? "This email doesn't look right. Check it (for example name@alumni.esade.edu)." : needsTeams && !f.teams.length ? "Tick at least one team." : needsDept && !f.department ? "Choose a department." : "";
    if (missing) {
      setFormError(missing);
      return;
    }
    if ((rows ?? []).some((r) => r.status === "approved" && r.email === email && r.role === role && (r.position ?? null) === (isBoard ? f.kind : null))) {
      setFormError(`${email} is already approved with this role. Look in the Approved tab.`);
      return;
    }
    setBusy(true);
    try {
      const r = await add({
        email: f.email,
        name: f.name,
        role,
        position: isBoard ? (f.kind as Position) : undefined,
        department: needsDept ? f.department : undefined,
        teams: needsTeams ? f.teams : undefined,
      });
      setAdded(
        `✓ ${name} was ${r?.approvedRequest ? "approved (their waiting request was used)" : "added"} as ${ADD_LABEL[f.kind]}${needsDept ? ` (${f.department})` : ""}. They are in the Approved tab below and can now create their account on /admin with ${email}.`,
      );
      setF({ ...f, email: "", name: "", teams: [] });
      setTab("approved");
      setFresh(email);
    } catch (err) {
      setFormError(errText(err));
    }
    setBusy(false);
  }
  return (
    <>
      <p className="adm-p">
        {me.isAdmin
          ? "As admin you can add, approve or remove anyone, including the President, vice-presidents and heads of department."
          : me.exec
            ? "As President or vice-president you can add, approve or remove anyone except the President (only an admin can change the President)."
            : `As head of ${me.heads.join(", ")} you add and approve your department's associates, captains and vice-captains.`}{" "}
        People request access on the Members page of the website; once approved they create their account on /admin with the
        same email.
      </p>
      <form className="adm-captain-form" onSubmit={submit} noValidate style={{ marginBottom: 28 }}>
        <h2 className="adm-h3" style={{ marginTop: 0 }}>
          Add someone directly
        </h2>
        <p className="adm-p" style={{ marginTop: 0 }}>
          {addsAnyone
            ? `Add ${me.isAdmin ? "a President, " : ""}vice-presidents, heads of department, associates, captains or a view-only account. They are approved straight away.`
            : `As head of ${me.heads.join(", ")} you can add associates to your department, captains and vice-captains. They are approved straight away.`}
        </p>
        <div className="adm-filters" style={{ padding: 0 }}>
          <label className="field">
            Name
            <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          </label>
          <label className="field">
            Email they will sign in with
            <input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="name@example.com" />
          </label>
          <label className="field">
            Role
            <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as AddKind })}>
              {kinds.map((k) => (
                <option key={k} value={k}>
                  {ADD_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
          {needsDept && (
            <label className="field">
              Department
              <select value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })}>
                {depts.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </label>
          )}
        </div>
        {needsTeams && (
          <fieldset className="adm-team-checks">
            <legend>{f.kind === "associate" ? "Teams they work with" : "Teams"}</legend>
            {TEAMS.map((t) => (
              <label key={t.id}>
                <input
                  type="checkbox"
                  checked={f.teams.includes(t.id)}
                  onChange={() => setF({ ...f, teams: f.teams.includes(t.id) ? f.teams.filter((x) => x !== t.id) : [...f.teams, t.id] })}
                />{" "}
                {teamLabel(t.id)}
              </label>
            ))}
          </fieldset>
        )}
        <button className="btn btn-blue" type="submit" disabled={busy}>
          {busy ? "Saving…" : "Add"}
        </button>
        {formError && (
          <p className="adm-msg bad" role="alert">
            {formError}
          </p>
        )}
        {added && (
          <p className="adm-msg ok" role="status">
            {added}
          </p>
        )}
      </form>
      <nav className="adm-tabs" role="tablist" aria-label="Request status">
        {(
          [
            ["requested", "Waiting"],
            ["approved", "Approved"],
            ["closed", "Rejected or removed"],
          ] as const
        ).map(([k, l]) => (
          <button key={k} type="button" className="adm-tab" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>
            {l}{" "}
            <span>
              {(rows ?? []).filter((r) => (k === "closed" ? r.status === "rejected" || r.status === "revoked" : r.status === k)).length}
            </span>
          </button>
        ))}
      </nav>
      {error && (
        <p className="adm-msg bad" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="adm-msg ok" role="status">
          {notice}
        </p>
      )}
      <div className="adm-table-wrap">
        <table className="adm-table">
          <thead>
            <tr>
              <th>Person</th>
              <th>Role</th>
              <th>Note</th>
              <th>{tab === "requested" ? "Requested" : "Decided"}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows === undefined ? (
              <tr>
                <td colSpan={5}>Loading…</td>
              </tr>
            ) : list.length === 0 ? (
              <tr>
                <td colSpan={5}>Nothing here.</td>
              </tr>
            ) : (
              list.map((r) => (
                <tr key={r._id} className={fresh && r.email === fresh && r.status === "approved" ? "adm-fresh" : undefined}>
                  <td>
                    <strong>{r.name}</strong>
                    <span className="adm-sub">{r.email}</span>
                  </td>
                  <td>
                    {ROLE_LABEL[r.role]}
                    <span className="adm-sub">{whereOf(r)}</span>
                  </td>
                  <td>{r.note ?? ""}</td>
                  <td>
                    {new Date(r.decidedAt ?? r.requestedAt).toLocaleDateString("en-GB")}
                    {r.decidedBy && <span className="adm-sub">by {r.decidedBy}</span>}
                  </td>
                  <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                    {r.status === "requested" && (
                      <>
                        <button className="btn btn-blue" type="button" onClick={() => act(r._id, "approved")}>
                          Approve
                        </button>{" "}
                        <button className="btn btn-ghost-navy" type="button" onClick={() => act(r._id, "rejected")}>
                          Reject
                        </button>
                      </>
                    )}
                    {r.status === "approved" && (
                      <button className="btn btn-ghost-navy" type="button" onClick={() => act(r._id, "revoked")}>
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

    </>
  );
}

