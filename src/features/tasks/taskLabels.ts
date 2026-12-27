import type { Grouping, Sorting } from '../../../shared/taskList'
import { PRIORITIES } from '../items/priorities'

export const SORT_NAMES: Readonly<Record<Sorting, string>> = {
  'due-date': 'Due Date',
  category: 'Calendar',
  course: 'Course',
  priority: 'Priority',
  created: 'Date Created',
}

/** The usual direction, and the other one */
export const DIRECTION_NAMES: Readonly<Record<Sorting, readonly [string, string]>> = {
  'due-date': ['Earliest First', 'Latest First'],
  category: ['In Order', 'Reversed'],
  course: ['A to Z', 'Z to A'],
  priority: ['Highest First', 'Lowest First'],
  created: ['Oldest First', 'Newest First'],
}

export const GROUP_NAMES: Readonly<Record<Grouping, string>> = {
  'due-date': 'Due Date',
  category: 'Calendar',
  course: 'Course',
  none: 'None',
}

/** Beside the other filters, "None" alone would not say what is missing. */
export const getPriorityName = (priority: number) =>
  priority === 0 ? 'No Priority' : (PRIORITIES[priority] ?? '')
