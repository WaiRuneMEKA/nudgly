import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useLayer, useSheetPages } from '../../app/layers'
import { useLayout } from '../../app/useLayout'
import { ButtonRow, Group } from '../../components/GroupedList'
import { SheetBackButton, SheetButton, SheetPage } from '../../components/SheetPage'
import type { Session } from '../auth/session'
import { signOut } from '../auth/signOut'
import { NotificationsSection } from '../notifications/NotificationsSection'
import type { PushDevice } from '../notifications/pushDevice'
import { AlertTimeSection } from './AlertTimeSection'

export function SettingsPage({ push, session }: { push: PushDevice; session: Session }) {
  const layout = useLayout()
  const navigate = useNavigate()
  const { close } = useLayer()
  const { goBack } = useSheetPages()
  const [isSigningOut, setIsSigningOut] = useState(false)

  return (
    <SheetPage
      title="Settings"
      // The Mac layout has no Calendars page, its sidebar shows the calendars.
      start={
        layout === 'phone' && (
          <SheetBackButton
            label="Calendars"
            onClick={() => {
              goBack('/calendars')
            }}
          />
        )
      }
      end={
        <SheetButton isMain onClick={close}>
          Done
        </SheetButton>
      }
    >
      <NotificationsSection push={push} />
      <AlertTimeSection />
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
