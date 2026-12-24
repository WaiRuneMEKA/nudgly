import { Group, LinkRow } from '../../components/GroupedList'
import { SheetPage } from '../../components/SheetPage'

/** The list of calendars comes in a later phase. Until then this is the way to Settings. */
export function CalendarsPage() {
  return (
    <SheetPage title="Calendars">
      <Group>
        <LinkRow to="/settings">Settings</LinkRow>
      </Group>
    </SheetPage>
  )
}
