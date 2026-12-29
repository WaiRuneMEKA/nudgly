// Builds the jobs of changed items, then sends the jobs that are due. The rules about which job may be
// written, claimed or tried again are in the SQL functions, so that several dispatchers can run at once.
import { getAlertTag } from '../../../shared/alertTag.ts'
import { getAlertText } from '../../../shared/alertText.ts'
import { getAlerts, type Reminder } from '../../../shared/alerts.ts'
import { getItemPath } from '../../../shared/itemPath.ts'
import {
  getOccurrencesByDate,
  SINGLE_KEY,
  type OccurrenceState,
  type OccurrenceTime,
  type ScheduledItem,
} from '../../../shared/recurrence.ts'
import {
  isGone,
  isSuccess,
  isTemporary,
  type PushMessage,
  type PushResult,
  type StoredSubscription,
} from './pushTypes.ts'

const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS
/** Alerts that are later than this are missed. The push service gives up after the same time. */
const MAX_DELAY_MS = 12 * HOUR_MS
export const TTL_SECONDS = MAX_DELAY_MS / 1000
const BUILD_AHEAD_MS = 35 * DAY_MS

const ITEMS_PER_READ = 100
const PARALLEL_BUILDS = 10
const JOBS_PER_CLAIM = 20
/** The rest is built in the next minute, because the function has little computing time. */
const MAX_BUILDS = 300
/** Building ends early enough to send what is due. */
const BUILD_BUDGET_MS = 10_000
/**
 * No new jobs are claimed after this. The last ones can take 10 seconds until the push service answers, and
 * pg_net hangs up after 30 seconds.
 */
const TOTAL_BUDGET_MS = 18_000
const FINISH_TRIES = 3

/** The part of the Supabase client that is needed here. It has to be the one with the secret key. */
export interface DispatchClient {
  rpc: (
    name: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { code?: string } | null }>
}

export interface DispatchOptions {
  client: DispatchClient
  /** Sends one message to several devices. It answers for each of them, also when that failed. */
  send: (subscriptions: StoredSubscription[], message: PushMessage) => Promise<PushResult[]>
  now?: () => Date
}

/** Only numbers, because the answer of the function is stored in the database for some hours. */
export interface DispatchSummary {
  /** Items whose jobs are up to date now */
  built: number
  /** Items that changed meanwhile, or have to wait for a message on its way. The next minute builds them. */
  changed: number
  /** Items that could not be built */
  broken: number
  claimed: number
  sent: number
  /** Jobs that will be tried again */
  retrying: number
  failed: number
}

interface ItemToBuild extends ScheduledItem {
  id: string
  rev: number
  reminders: Reminder[]
  states: OccurrenceState[]
}

interface ClaimedJob {
  id: string
  attempt: number
  item_id: string
  occurrence_key: string
  fire_at: string
  title: string
  category: string
  /** Of the user */
  timezone: string
  item: ScheduledItem
  subscriptions: StoredSubscription[]
}

/** Its message is safe to log: the name of the function and the code of the error, but no values. */
class DatabaseError extends Error {}

async function call(client: DispatchClient, name: string, args: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await client.rpc(name, args)
  if (error) throw new DatabaseError(`${name} failed (${error.code || 'no answer'})`)
  return data
}

/** Only the kind of other errors, because their messages could contain something of the item. */
function describeError(error: unknown): string {
  if (error instanceof DatabaseError) return error.message
  return error instanceof Error ? error.name : 'unknown'
}

async function buildItem(client: DispatchClient, item: ItemToBuild, now: Date): Promise<boolean> {
  const to = new Date(now.getTime() + BUILD_AHEAD_MS)
  const alerts = getAlerts(item, item.states, item.reminders, {
    from: new Date(now.getTime() - MAX_DELAY_MS),
    to,
  })
  const isSaved = await call(client, 'save_item_jobs', {
    p_item_id: item.id,
    p_rev: item.rev,
    p_built_until: to.toISOString(),
    p_alerts: alerts.map(({ occurrence: { key, time }, fireAt }) => ({
      occurrence_key: key,
      // Null for a whole day and for a task without a date: a date is no moment, and turning it into
      // midnight somewhere would be wrong elsewhere. The key has the date.
      occurs_at: time === null || time.allDay ? null : time.start.toISOString(),
      fire_at: fireAt.toISOString(),
    })),
  })
  return isSaved === true
}

async function buildJobs(
  { client, now }: Required<DispatchOptions>,
  summary: DispatchSummary,
  deadline: number,
): Promise<void> {
  // Broken items do not count. They stay on the list, and many of them would keep out all others for ever.
  const countLeft = () => MAX_BUILDS - summary.built - summary.changed
  let after: string | null = null
  while (now().getTime() < deadline) {
    const items = (await call(client, 'get_items_to_build', {
      p_limit: ITEMS_PER_READ,
      p_after: after,
    })) as ItemToBuild[]
    let start = 0
    while (start < items.length) {
      const count = Math.min(PARALLEL_BUILDS, countLeft())
      if (count === 0 || now().getTime() >= deadline) return
      await Promise.all(
        items.slice(start, start + count).map(async (item) => {
          try {
            if (await buildItem(client, item, now())) summary.built += 1
            else summary.changed += 1
          } catch (error) {
            // It stays on the list for the next minute, and the items behind it have their turn now.
            summary.broken += 1
            console.error(`Building the jobs of an item failed: ${describeError(error)}`)
          }
        }),
      )
      start += count
    }
    const last = items.at(-1)
    if (!last || items.length < ITEMS_PER_READ) return
    after = last.id
  }
}

function getTime({ item, occurrence_key: key }: ClaimedJob): OccurrenceTime | null {
  const [from, to] = key === SINGLE_KEY ? ['0000-01-01', '9999-12-31'] : [key, key]
  return getOccurrencesByDate(item, [], from, to)[0]?.time ?? null
}

export function createMessage(job: ClaimedJob, now: Date): PushMessage {
  const { item_id: id, occurrence_key: key, title, category, timezone } = job
  return {
    title,
    body: getAlertText({ category, kind: job.item.kind, time: getTime(job) }, now, timezone),
    url: getItemPath(id, key),
    tag: getAlertTag(id, key, new Date(job.fire_at)),
  }
}

async function finishJob(client: DispatchClient, args: Record<string, unknown>): Promise<unknown> {
  for (let tries = 1; ; tries += 1) {
    try {
      // Safe to repeat: when the first request did arrive, the job no longer belongs to this attempt.
      return await call(client, 'finish_job', args)
    } catch (error) {
      if (tries === FINISH_TRIES) throw error
    }
  }
}

async function sendJob(
  { client, send, now }: Required<DispatchOptions>,
  job: ClaimedJob,
  summary: DispatchSummary,
): Promise<void> {
  let results: PushResult[] = []
  let problem: string | null = null
  try {
    if (job.subscriptions.length > 0) {
      results = await send(job.subscriptions, createMessage(job, now()))
    }
  } catch (error) {
    problem = 'internal_error'
    console.error(`Sending an alert failed: ${describeError(error)}`)
  }

  const idsWhere = (test: (status: PushResult['status']) => boolean) =>
    results.filter(({ status }) => test(status)).map(({ id }) => id)
  const errors = new Set(results.filter(({ status }) => !isSuccess(status)).map(({ status }) => status))
  try {
    const status = await finishJob(client, {
      p_job_id: job.id,
      p_attempt: job.attempt,
      p_delivered: idsWhere(isSuccess),
      p_gone: idsWhere(isGone),
      p_error: problem ?? (errors.size > 0 ? [...errors].sort().join(', ') : null),
      p_can_retry: problem !== null || results.some(({ status }) => isTemporary(status)),
    })
    if (status === 'sent') summary.sent += 1
    else if (status === 'pending') summary.retrying += 1
    else if (status === 'failed') summary.failed += 1
  } catch (error) {
    // The lock of the job runs out, and another attempt follows.
    console.error(`Storing the result of an alert failed: ${describeError(error)}`)
  }
}

export async function dispatch(options: DispatchOptions): Promise<DispatchSummary> {
  const context = { now: () => new Date(), ...options }
  const { client, now } = context
  const summary = { built: 0, changed: 0, broken: 0, claimed: 0, sent: 0, retrying: 0, failed: 0 }
  const start = now().getTime()

  // First, because only items whose jobs are up to date send any.
  await buildJobs(context, summary, start + BUILD_BUDGET_MS)
  while (now().getTime() < start + TOTAL_BUDGET_MS) {
    const jobs = (await call(client, 'claim_jobs', { p_limit: JOBS_PER_CLAIM })) as ClaimedJob[]
    if (jobs.length === 0) break
    summary.claimed += jobs.length
    await Promise.all(jobs.map((job) => sendJob(context, job, summary)))
  }
  return summary
}
