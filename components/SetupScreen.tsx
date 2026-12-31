export default function SetupScreen({ problems }: { problems: string[] }) {
  return (
    <main className="gate">
      <div className="label-card">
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
      </div>
    </main>
  );
}
