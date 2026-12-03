import type { Metadata } from "next";
import Link from "next/link";
import PastSessions from "@/components/PastSessions";
import { personaName } from "@/lib/persona";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Past sessions · Scripture Companion" };

export default function SessionsPage() {
  return (
    <main className="page">
      <header className="masthead">
        <div className="brand">
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M12 6c-2-1.5-5-2-8-1.5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5v-13c-3-.5-6 0-8 1.5z" />
            <path d="M12 6v13" />
          </svg>
          <h1>Past sessions</h1>
        </div>
        <nav className="masthead-nav">
          <Link href="/">← Back to studying</Link>
        </nav>
      </header>
      <PastSessions personaName={personaName()} passcodeRequired={Boolean(process.env.APP_PASSCODE)} />
    </main>
  );
}
