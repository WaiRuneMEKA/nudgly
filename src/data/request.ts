import { toDataError } from './errors'

interface Failure {
  data: null
  error: { code: string }
}

/** Returns the data of a request, or throws a DataError. */
export async function send<Data>(
  request: PromiseLike<{ data: Data; error: null } | Failure>,
): Promise<Data> {
  const result = await request
  if (result.error) throw toDataError(result.error)
  return result.data
}

export const PAGE_SIZE = 1000

/**
 * Reads every row. The API cuts an answer off at its row limit without an error, so this asks for the
 * number of remaining rows and reads on until it has them all. Each page starts after the last row of
 * the one before, not at a position: positions move when another device adds or deletes rows, and
 * then a row would be skipped. The request must therefore sort by a unique key and filter by it. The
 * limit counts for embedded rows too, so do not embed.
 */
export async function readAll<Row>(
  readPage: (
    after: Row | undefined,
  ) => PromiseLike<{ data: Row[]; error: null; count: number | null } | Failure>,
): Promise<Row[]> {
  const rows: Row[] = []
  for (;;) {
    const page = await readPage(rows.at(-1))
    if (page.error) throw toDataError(page.error)
    rows.push(...page.data)
    if (page.data.length === 0 || page.data.length >= (page.count ?? Infinity)) return rows
  }
}
