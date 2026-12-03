import Link from "next/link";
import StudyCall from "@/components/StudyCall";
import { personaName } from "@/lib/persona";

export const dynamic = "force-dynamic";

export default function Home() {
  const name = personaName();
  const maxSeconds = Number.parseInt(process.env.MAX_SESSION_SECONDS ?? "", 10);

  return (
    <main className="page">
      <header className="masthead">
        <div className="brand">
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M12 6c-2-1.5-5-2-8-1.5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5v-13c-3-.5-6 0-8 1.5z" />
            <path d="M12 6v13" />
          </svg>
          <h1>Scripture Companion</h1>
        </div>
        <p className="tagline">Read slowly. Notice. Wonder together.</p>
        <nav className="masthead-nav">
          <Link href="/sessions">Past sessions</Link>
        </nav>
      </header>
      <StudyCall
        personaName={name}
        passcodeRequired={Boolean(process.env.APP_PASSCODE)}
        maxSessionSeconds={Number.isFinite(maxSeconds) && maxSeconds > 0 ? maxSeconds : 1200}
      />
      <footer className="footnote">
        {name} is an AI study partner. It can be wrong, and it isn’t a pastor, counselor or substitute for your own
        community. Scripture text: World English Bible and King James Version (public domain), via bible-api.com.
      </footer>
    </main>
  );
}
