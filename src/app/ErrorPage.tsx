/** Shown when a page fails to render. */
export function ErrorPage() {
  return (
    <main className="flex h-full flex-col items-center justify-center gap-1 px-5 text-center">
      <h1 className="text-[22px] font-bold">Something Went Wrong</h1>
      <a href="/" className="flex min-h-11 items-center px-3 text-accent">
        Back to Calendar
      </a>
    </main>
  )
}
