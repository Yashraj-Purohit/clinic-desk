import { Alert, Badge, Card, Group, Loader, SimpleGrid, Stack, Text, Title } from '@mantine/core'
import { IconAlertTriangle, IconShieldLock } from '@tabler/icons-react'
import { useEffect, useState } from 'react'
import type { SystemStatus } from '@shared/ipc'

function formatDay(isoDate: string): string {
  return new Date(`${isoDate}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Card withBorder padding="lg">
      <Text size="sm" c="dimmed">
        {label}
      </Text>
      <Text fz={36} fw={800} lh={1.1}>
        {value.toLocaleString('en-IN')}
      </Text>
    </Card>
  )
}

export function Dashboard() {
  const [status, setStatus] = useState<SystemStatus | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!window.clinic) {
      setError('This page only shows clinic data inside the Clinic Desk app window, not in a web browser.')
      return
    }
    window.clinic.system
      .status()
      .then(setStatus)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [])

  if (error) {
    return (
      <Alert color="red" icon={<IconAlertTriangle />} title="Could not read the clinic data">
        {error}
      </Alert>
    )
  }
  if (!status) return <Loader />

  return (
    <Stack gap="lg" maw={1100}>
      <div>
        <Title order={1}>{status.clinicName}</Title>
        <Text c="dimmed">{formatDay(status.today)}</Text>
      </div>

      {status.syntheticData && (
        <Alert color="yellow" icon={<IconAlertTriangle />} title="Test data">
          Every patient here is invented, for development and testing only.
        </Alert>
      )}

      <SimpleGrid cols={{ base: 2, md: 4 }}>
        <Stat label="Appointments today" value={status.counts.appointmentsToday} />
        <Stat label="Completed today" value={status.counts.completedToday} />
        <Stat label="Registered patients" value={status.counts.patients} />
        <Stat label="Active services" value={status.counts.activeServices} />
      </SimpleGrid>

      <Card withBorder padding="lg">
        <Group gap="sm">
          <IconShieldLock size={22} />
          <Text fw={600}>Clinic data</Text>
          {status.encrypted && <Badge color="emerald">Encrypted</Badge>}
          <Badge variant="light" color="gray">
            Schema {status.schemaVersion}
          </Badge>
          <Badge variant="light" color="gray">
            App {status.appVersion} · {status.mode}
          </Badge>
        </Group>
        <Text size="sm" c="dimmed" mt="xs">
          Backups, the backup status light and restore arrive in phase 1.
        </Text>
      </Card>
    </Stack>
  )
}
