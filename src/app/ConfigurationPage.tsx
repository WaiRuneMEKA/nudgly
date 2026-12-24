/** Shown instead of the app when it was built without its public settings. */
export function ConfigurationPage({ problems }: { problems: string[] }) {
  return (
    <main className="flex h-full flex-col items-center justify-center gap-2 px-5 text-center">
      <h1 className="text-[22px] font-bold">Nudgly Is Not Set Up</h1>
      <p>These settings are missing or not valid:</p>
      <ul className="max-w-full text-[15px] break-words">
        {problems.map((name) => (
          <li key={name}>
            <code>{name}</code>
          </li>
        ))}
      </ul>
      <p className="text-[15px] text-label-2">Set them as in .env.example, then build again.</p>
    </main>
  )
}
