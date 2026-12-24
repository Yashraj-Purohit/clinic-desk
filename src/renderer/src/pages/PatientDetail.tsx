import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Alert, Avatar, Badge, Button, Card, Group, Loader, Modal, SimpleGrid, Stack, Table, Text, Title } from '@mantine/core'
import { IconBrandWhatsapp, IconCake, IconCalendarPlus, IconGenderBigender, IconPencil, IconMail, IconPhone } from '@tabler/icons-react'
import { useNavigate, useParams } from 'react-router-dom'
import type { PatientDetail as Detail } from '@shared/patients'
import { call, errorMessage } from '../api'
import { formatDate, formatDateTime, formatRupees, GENDER_LABEL } from '../format'
import { PatientForm } from '../components/PatientForm'
import { initials, PageHeader, StatCard, StatusBadge } from '../components/ui'

/** One fact with a small icon in front (pattern from Medplum's patient summary). */
function Fact({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <Group gap={6} wrap="nowrap" c="gray.7" className="fact">
      {icon}
      <Text size="sm" c="dark" miw={0}>
        {children}
      </Text>
    </Group>
  )
}

export function PatientDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [patient, setPatient] = useState<Detail | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)

  const load = useCallback(() => {
    setError(null)
    call('patients:get', Number(id)).then(setPatient, (e) => setError(errorMessage(e)))
  }, [id])
  useEffect(load, [load])

  if (error) return <Alert color="red">{error}</Alert>
  if (!patient || patient.id !== Number(id)) return <Loader />

  const completed = patient.visits.filter((v) => v.status === 'completed')
  const missed = patient.visits.filter((v) => v.status === 'no_show').length
  const upcoming = patient.visits.filter((v) => v.status === 'booked' && new Date(v.startsAt) > new Date()).at(-1)
  const totalPaise = completed.reduce((sum, v) => sum + v.totalPaise, 0)

  return (
    <Stack gap="xl">
      <PageHeader title={null} crumbs={[{ label: 'Patients', to: '/patients' }, { label: patient.patientCode }]} />

      {/* Header card (Medplum's patient summary + Ottehr's patient record) */}
      <Card>
        <Group justify="space-between" align="flex-start" wrap="nowrap">
          <Group gap="lg" wrap="nowrap" align="flex-start">
            <Avatar color="leaf" radius="xl" size={72} fz={26}>
              {initials(patient.fullName)}
            </Avatar>
            <div style={{ minWidth: 0 }}>
              <Group gap="sm" align="center">
                <Title order={2}>{patient.fullName}</Title>
                <Badge variant="light" color="gray" size="lg">
                  {patient.patientCode}
                </Badge>
              </Group>
              <Text size="sm" c="dimmed" mb="sm">
                Patient since {formatDate(patient.registeredAt)}
              </Text>
              <Group gap="xs" style={{ columnGap: 32 }}>
                <Fact icon={<IconCake size={16} />}>
                  {patient.dob ? `${formatDate(patient.dob)} (${patient.age} yrs)` : `${patient.age ?? '—'} yrs (age only)`}
                </Fact>
                <Fact icon={<IconGenderBigender size={16} />}>{GENDER_LABEL[patient.gender]}</Fact>
                <Fact icon={<IconPhone size={16} />}>{patient.mobile}</Fact>
                {patient.email && <Fact icon={<IconMail size={16} />}>{patient.email}</Fact>}
                <Fact icon={<IconBrandWhatsapp size={16} />}>{patient.whatsappConsent ? 'Agreed to WhatsApp messages' : 'No WhatsApp consent'}</Fact>
              </Group>
            </div>
          </Group>
          <Group gap="sm" wrap="nowrap" style={{ flexShrink: 0 }}>
            <Button variant="default" leftSection={<IconPencil size={18} />} onClick={() => setEditing(true)}>
              Edit
            </Button>
            <Button leftSection={<IconCalendarPlus size={18} />} onClick={() => navigate(`/calendar/new?patient=${patient.id}`)}>
              Book visit
            </Button>
          </Group>
        </Group>
      </Card>

      <SimpleGrid cols={4}>
        <StatCard label="Visits completed" value={completed.length} />
        <StatCard label="Last visit" value={<Text span fz="clamp(16px, 1.6vw, 22px)" fw={800}>{formatDate(patient.lastVisit)}</Text>} />
        <StatCard label="Next appointment" value={<Text span fz="clamp(16px, 1.6vw, 22px)" fw={800}>{upcoming ? formatDate(upcoming.startsAt) : 'None'}</Text>} />
        <StatCard label="Visit charges (completed)" value={<Text span fz="clamp(16px, 1.6vw, 22px)" fw={800}>{formatRupees(totalPaise)}</Text>} hint={missed ? `${missed} missed appointment${missed > 1 ? 's' : ''}` : undefined} />
      </SimpleGrid>

      <Card padding={0}>
        <Group justify="space-between" p="md" style={{ borderBottom: '1px solid var(--mantine-color-gray-3)' }}>
          <Title order={4}>Visits</Title>
          <Text size="sm" c="dimmed">
            {patient.visits.length} in total
          </Text>
        </Group>
        {patient.visits.length === 0 ? (
          <Text c="dimmed" ta="center" py={40}>
            No appointments yet.
          </Text>
        ) : (
          <Table striped highlightOnHover>
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Date</Table.Th>
                <Table.Th>Services</Table.Th>
                <Table.Th>Status</Table.Th>
                <Table.Th ta="right">Amount</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {patient.visits.map((v) => (
                <Table.Tr key={v.id} style={{ cursor: 'pointer' }} onClick={() => navigate(`/appointments/${v.id}`)}>
                  <Table.Td>
                    <Text size="sm" fw={600}>
                      {formatDateTime(v.startsAt)}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {v.refNo}
                    </Text>
                  </Table.Td>
                  <Table.Td>{v.services || '—'}</Table.Td>
                  <Table.Td>
                    <StatusBadge status={v.status} />
                  </Table.Td>
                  <Table.Td ta="right">{formatRupees(v.totalPaise)}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}
      </Card>

      <Modal opened={editing} onClose={() => setEditing(false)} title={<Text fw={700}>Edit patient</Text>} size="lg" closeOnClickOutside={false}>
        <PatientForm
          patient={patient}
          onSaved={(p) => {
            setPatient(p)
            setEditing(false)
          }}
          onOpenExisting={(other) => {
            setEditing(false)
            navigate(`/patients/${other}`)
          }}
          onCancel={() => setEditing(false)}
        />
      </Modal>
    </Stack>
  )
}
