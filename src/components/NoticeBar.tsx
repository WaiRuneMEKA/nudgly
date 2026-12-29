import { useSyncExternalStore } from 'react'
import { useNotices } from '../lib/notices'
import { LayerLink } from './LayerLink'
import { Reveal } from './Reveal'

interface LineProps {
  text: string
  action?: string | undefined
  onAction?: () => void
  /** What the action opens */
  to?: string | undefined
}

const ACTION = 'press flex min-h-11 min-w-11 shrink-0 items-center px-2 font-semibold text-accent'

export function NoticeLine({ text, action, onAction, to }: LineProps) {
  return (
    <div className="hairline-b flex min-h-11 items-center justify-center px-4 text-[13px]">
      {/* It can have the title of an item in it. */}
      <p className="line-clamp-2 min-w-0 wrap-anywhere">{text}</p>
      {action !== undefined &&
        (to === undefined ? (
          <button type="button" onClick={onAction} className={ACTION}>
            {action}
          </button>
        ) : (
          <LayerLink to={to} onClick={onAction} className={ACTION}>
            {action}
          </LayerLink>
        ))}
    </div>
  )
}

/** Shows what useNotices().show was given last. Belongs at the bottom of every page. */
export function NoticeBar() {
  const notices = useNotices()
  const notice = useSyncExternalStore(notices.subscribe, notices.get)
  return (
    // Always mounted, because screen readers only announce changes of known regions.
    <div role="status">
      <Reveal isOpen={notice !== null}>
        {notice && (
          <NoticeLine
            text={notice.text}
            action={notice.action?.label}
            to={notice.action?.to}
            onAction={() => {
              notices.dismiss()
              notice.action?.onPress?.()
            }}
          />
        )}
      </Reveal>
    </div>
  )
}
