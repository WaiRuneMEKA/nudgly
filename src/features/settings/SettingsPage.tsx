import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useLayout } from '../../app/useLayout'
import { ButtonRow, Group } from '../../components/GroupedList'
import { SheetPage } from '../../components/SheetPage'
import type { Session } from '../auth/session'
import { signOut } from '../auth/signOut'
import { NotificationsSection } from '../notifications/NotificationsSection'
import type { PushDevice } from '../notifications/pushDevice'

export function SettingsPage({ push, session }: { push: PushDevice; session: Session }) {
  const layout = useLayout()
  const navigate = useNavigate()
  const [isSigningOut, setIsSigningOut] = useState(false)

  return (
    <SheetPage
      title="Settings"
      // The Mac layout has no Calendars page, its sidebar shows the calendars.
      {...(layout === 'phone' && { back: { to: '/calendars', label: 'Calendars' } })}
    >
      <NotificationsSection push={push} />
      <Group>
        <ButtonRow
          disabled={isSigningOut}
          onClick={() => {
            setIsSigningOut(true)
            // The login page replaces this one. Whoever logs in next starts at the calendar.
            void signOut(push, session).then(() => navigate('/', { replace: true }))
          }}
        >
          {isSigningOut ? 'Signing Out…' : 'Sign Out'}
        </ButtonRow>
      </Group>
    </SheetPage>
  )
}
