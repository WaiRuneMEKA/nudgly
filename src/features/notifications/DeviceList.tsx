import { useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { getDeviceLine } from '../../../shared/deviceLine'
import { ActionSheet } from '../../components/ActionSheet'
import { ButtonRow, Group, TextRow } from '../../components/GroupedList'
import { getDeviceTimezone } from '../../lib/timezone'
import { useNow } from '../../lib/useNow'
import type { RegisteredDevice } from './pushDevice'

const getName = ({ name }: RegisteredDevice) => name || 'Unknown Device'

function DeviceRow({
  device,
  isRemoving,
  onRemove,
}: {
  device: RegisteredDevice
  isRemoving: boolean
  onRemove: (button: HTMLElement) => void
}) {
  const id = useId()
  const now = useNow()
  const name = getName(device)
  return (
    <TextRow>
      <div className="min-w-0">
        <p className="wrap-anywhere">{name}</p>
        <p id={id} className="text-[13px] text-label-2">
          {getDeviceLine(device, now, getDeviceTimezone())}
        </p>
      </div>
      {device.isThisDevice ? (
        <span className="shrink-0 text-label-2">This Device</span>
      ) : (
        <button
          type="button"
          disabled={isRemoving}
          aria-label={`Remove ${name}`}
          // Two devices can have the same name.
          aria-describedby={id}
          onClick={(event) => {
            onRemove(event.currentTarget)
          }}
          className="press -my-2 -mr-4 min-h-11 shrink-0 px-4 text-accent disabled:text-label-3"
        >
          Remove
        </button>
      )}
    </TextRow>
  )
}

interface Props {
  /** Null when they could not be loaded */
  devices: RegisteredDevice[] | null
  onReload: () => Promise<void>
  /** Returns whether the device is gone. */
  onRemove: (id: string) => Promise<boolean>
}

/** All devices of the user that get notifications. */
export function DeviceList({ devices, onReload, onRemove }: Props) {
  const [asked, setAsked] = useState<RegisteredDevice | null>(null)
  const askedBy = useRef<HTMLElement>(null)
  const title = useRef<HTMLHeadingElement>(null)
  const [isBusy, setIsBusy] = useState(false)
  const [hasFailed, setHasFailed] = useState(false)
  const [removed, setRemoved] = useState('')
  // After the last one was removed, the title still has the focus.
  if (devices?.length === 0 && removed === '') return null

  const run = async (action: () => Promise<unknown>) => {
    setIsBusy(true)
    setHasFailed(false)
    setRemoved('')
    await action()
    setIsBusy(false)
  }
  const remove = (device: RegisteredDevice) => {
    // Behind an open question nothing can get the focus, and the button goes away with the device.
    flushSync(() => {
      setAsked(null)
    })
    title.current?.focus({ preventScroll: true })
    void run(async () => {
      if (await onRemove(device.id)) setRemoved(`${getName(device)} was removed.`)
      else setHasFailed(true)
    })
  }

  return (
    <>
      {/* Always mounted, because screen readers only announce changes of known regions. */}
      <p role="status" className="sr-only">
        {removed}
      </p>
      <Group
        title="Devices"
        titleRef={title}
        footer={
          hasFailed && (
            <p role="alert" className="text-accent">
              The device could not be removed. Check your connection and try again.
            </p>
          )
        }
      >
        {devices === null ? (
          <>
            <TextRow>
              <span className="text-[15px]">
                Your devices could not be loaded. Check your connection.
              </span>
            </TextRow>
            <ButtonRow
              disabled={isBusy}
              onClick={() => {
                void run(onReload)
              }}
            >
              Try Again
            </ButtonRow>
          </>
        ) : devices.length === 0 ? (
          <TextRow>No devices</TextRow>
        ) : (
          devices.map((device) => (
            <DeviceRow
              key={device.id}
              device={device}
              isRemoving={isBusy}
              onRemove={(button) => {
                askedBy.current = button
                setAsked(device)
              }}
            />
          ))
        )}
      </Group>
      {asked && (
        <ActionSheet
          message={`Are you sure you want to remove “${getName(asked)}”?`}
          detail="It gets no more notifications until they are turned on there again."
          actions={[
            {
              label: 'Remove Device',
              isDestructive: true,
              onPress: () => {
                remove(asked)
              },
            },
          ]}
          onCancel={() => {
            // Behind an open question nothing can get the focus.
            flushSync(() => {
              setAsked(null)
            })
            askedBy.current?.focus({ preventScroll: true })
          }}
        />
      )}
    </>
  )
}
