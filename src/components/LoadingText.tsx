interface Props {
  isLoading: boolean
  /** Why there is nothing to show, or null when loading failed. */
  error: string | null
  onRetry: () => void
}

/** In the place of a page that has no data. */
export function LoadingText({ isLoading, error, onRetry }: Props) {
  return (
    <div role="status" className="px-5 pt-16 text-center text-label-2">
      {isLoading ? (
        <p className="animate-appear-late">Loading…</p>
      ) : (
        <>
          <p>{error ?? 'The calendar could not be loaded.'}</p>
          {error === null && (
            <button type="button" onClick={onRetry} className="min-h-11 px-4 text-accent">
              Retry
            </button>
          )}
        </>
      )}
    </div>
  )
}
