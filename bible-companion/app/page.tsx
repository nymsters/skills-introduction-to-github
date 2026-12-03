import StudyCall from "@/components/StudyCall";
import { personaName } from "@/lib/persona";

export const dynamic = "force-dynamic";

export default function Home() {
  const name = personaName();
  const maxSeconds = Number.parseInt(process.env.MAX_SESSION_SECONDS ?? "", 10);

  return (
    <main className="page">
      <header className="masthead">
        <h1>Scripture Companion</h1>
        <p>
          Talk with {name}, a reflective study partner, about any passage. Ask to read a passage and the exact text
          appears below from the World English Bible or King James Version.
        </p>
      </header>
      <StudyCall
        personaName={name}
        passcodeRequired={Boolean(process.env.APP_PASSCODE)}
        maxSessionSeconds={Number.isFinite(maxSeconds) && maxSeconds > 0 ? maxSeconds : 1200}
      />
      <footer className="footnote">
        {name} is an AI. It can be wrong, and it isn’t a pastor, counselor or substitute for your own community.
        Scripture text: World English Bible and King James Version (public domain), via bible-api.com.
      </footer>
    </main>
  );
}
