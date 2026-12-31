export default function SetupScreen({ problems = [], signupsOpen = false }: { problems?: string[]; signupsOpen?: boolean }) {
  return (
    <main className="gate">
      <div className="label-card">
        {signupsOpen ? (
          <>
            <h1>Locked until sign-ups are off</h1>
            <p>Right now anyone could create an account here and see finds shared with friends.</p>
            <p>
              In Supabase, open Authentication, then Sign In / Providers, and turn off Allow new users to sign up. Save,
              then reload this page. You can still add people yourself.
            </p>
          </>
        ) : (
          <>
            <h1>Museum Map is online</h1>
            <p>It still needs its database settings before anyone can sign in.</p>
            <ul className="problems">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <p>
              In Vercel, open this project, then Settings, then Environment Variables. Add or correct the names above.
              Afterwards open Deployments and choose Redeploy on the newest one.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
