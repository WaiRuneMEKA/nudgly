import { Link } from 'react-router'

export function NotFoundPage() {
  return (
    <main className="flex h-full flex-col items-center justify-center gap-1 px-5 text-center">
      <h1 className="text-[22px] font-bold">Page Not Found</h1>
      <Link to="/" className="flex min-h-11 items-center px-3 text-accent">
        Back to Calendar
      </Link>
    </main>
  )
}
