/** A failed request. The message never contains details of the database, which can quote user text. */
export class DataError extends Error {
  override name = 'DataError'
  /** From Postgres or PostgREST, or empty when there was no answer. */
  readonly code: string

  constructor(code: string, message = `The request failed (${code || 'no answer'})`) {
    super(message)
    this.code = code
  }
}

/** The caller's version of the item is old. Load the item again before the next try. */
export class ConflictError extends DataError {
  override name = 'ConflictError'

  constructor(code: string) {
    super(code, 'This item was changed on another device.')
  }
}

/** The item, calendar or occurrence was deleted. */
export class NotFoundError extends DataError {
  override name = 'NotFoundError'

  constructor(code: string) {
    super(code, 'This item no longer exists.')
  }
}

/** Whether there was no answer, so that nobody knows if the change has arrived. */
export const isLost = (error: unknown) => error instanceof DataError && !error.code

/** The codes come from supabase/migrations/20261224120100_calendar_functions.sql. */
export function toDataError({ code }: { code: string }): DataError {
  if (code === 'PT409') return new ConflictError(code)
  if (code === 'PT404') return new NotFoundError(code)
  return new DataError(code)
}

/** The notice for a change without a form, which was taken back on the screen. */
export const SAVE_FAILED = { text: 'The change could not be saved.', action: { label: 'OK' } }
