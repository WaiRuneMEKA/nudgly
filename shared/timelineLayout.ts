export interface TimelineSpan {
  start: number
  end: number
}

export interface TimelinePlace {
  column: number
  /** How many columns share the width. */
  columns: number
}

/**
 * Puts entries that overlap next to each other. Entries that are connected by overlaps have columns of
 * the same width. The result has the order of the input.
 */
export function layoutTimeline(spans: readonly TimelineSpan[]): TimelinePlace[] {
  const places: TimelinePlace[] = spans.map(() => ({ column: 0, columns: 1 }))
  const order = [...spans.keys()].sort((a, b) => {
    const [first, second] = [spans[a], spans[b]]
    if (!first || !second) return 0
    return first.start - second.start || second.end - first.end || a - b
  })

  let group: TimelinePlace[] = []
  /** Where the last entry of each column of the group ends */
  let columnEnds: number[] = []
  const closeGroup = () => {
    for (const place of group) place.columns = columnEnds.length
    group = []
    columnEnds = []
  }
  for (const index of order) {
    const span = spans[index]
    const place = places[index]
    if (!span || !place) continue
    if (columnEnds.every((end) => end <= span.start)) closeGroup()
    const free = columnEnds.findIndex((end) => end <= span.start)
    place.column = free === -1 ? columnEnds.length : free
    columnEnds[place.column] = span.end
    group.push(place)
  }
  closeGroup()
  return places
}
