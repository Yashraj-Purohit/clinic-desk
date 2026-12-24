import { useEffect, useRef, useState } from 'react'
import { Alert, Avatar, Button, Card, Group, Modal, Stack, Table, Text, TextInput } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { IconSearch, IconUserPlus } from '@tabler/icons-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { PatientSummary } from '@shared/patients'
import { call, errorMessage } from '../api'
import { formatDate, GENDER_LABEL } from '../format'
import { PatientForm } from '../components/PatientForm'
import { initials, PageHeader } from '../components/ui'

export function Patients() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState(params.get('q') ?? '')
  const [debounced] = useDebouncedValue(query, 200)
  const [results, setResults] = useState<PatientSummary[]>([])
  const [error, setError] = useState<string | null>(null)
  const [registering, setRegistering] = useState(params.get('new') === '1')
  const latest = useRef(0)

  // The top-bar search and the Today page link here with ?q= or ?new=1.
  useEffect(() => {
    const q = params.get('q')
    if (q !== null) setQuery(q)
    if (params.get('new') === '1') setRegistering(true)
    if (q !== null || params.get('new')) setParams({}, { replace: true })
  }, [params, setParams])

  useEffect(() => {
    const ticket = ++latest.current
    call('patients:search', debounced).then(
      (rows) => {
        if (ticket === latest.current) {
          setResults(rows)
          setError(null)
        }
      },
      (e) => setError(errorMessage(e))
    )
  }, [debounced])

  const looksLikeName = /[a-z]/i.test(query) && !/\d/.test(query)

  return (
    <Stack gap="xl">
      <PageHeader
        title="Patients"
        subtitle="Search by name, mobile number or patient ID"
        actions={
          <Button leftSection={<IconUserPlus size={18} />} onClick={() => setRegistering(true)}>
            New patient
          </Button>
        }
      />

      <Card padding={0}>
        <div style={{ padding: 'var(--mantine-spacing-md)', borderBottom: '1px solid var(--mantine-color-gray-3)' }}>
          <TextInput
            size="lg"
            leftSection={<IconSearch size={20} />}
            placeholder="e.g. Priya Sharma, 98480 12345 or DC-000123"
            aria-label="Search patients"
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter' && results.length === 1) navigate(`/patients/${results[0].id}`)
            }}
          />
        </div>
        {error && (
          <Alert color="red" m="md">
            {error}
          </Alert>
        )}

        {results.length > 0 && (
          <Table highlightOnHover fz="md" layout="fixed">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>Patient</Table.Th>
                <Table.Th w={150}>Age</Table.Th>
                <Table.Th w={150}>Mobile</Table.Th>
                <Table.Th w={150}>Last visit</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {results.map((p) => (
                <Table.Tr key={p.id} style={{ cursor: 'pointer' }} onClick={() => navigate(`/patients/${p.id}`)}>
                  <Table.Td>
                    <Group gap="sm" wrap="nowrap">
                      <Avatar color="leaf" radius="xl" size={36}>
                        {initials(p.fullName)}
                      </Avatar>
                      <div>
                        <Text fw={600}>{p.fullName}</Text>
                        <Text size="sm" c="dimmed">
                          {p.patientCode}
                        </Text>
                      </div>
                    </Group>
                  </Table.Td>
                  <Table.Td>
                    {p.age ?? '—'} · {GENDER_LABEL[p.gender]}
                  </Table.Td>
                  <Table.Td>{p.mobile}</Table.Td>
                  <Table.Td>{formatDate(p.lastVisit)}</Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        )}
        {results.length === 0 && query && (
          <Stack align="center" gap="xs" py={48}>
            <Text c="dimmed">No patient matches “{query}”.</Text>
            <Button variant="light" onClick={() => setRegistering(true)}>
              Register a new patient
            </Button>
          </Stack>
        )}
        {results.length === 50 && (
          <Text size="sm" c="dimmed" p="md">
            Showing the first 50. Type more of the name or number to narrow it down.
          </Text>
        )}
      </Card>

      <Modal opened={registering} onClose={() => setRegistering(false)} title={<Text fw={700}>New patient</Text>} size="lg" closeOnClickOutside={false}>
        <PatientForm
          initialName={looksLikeName ? query : undefined}
          onSaved={(p) => navigate(`/patients/${p.id}`)}
          onOpenExisting={(id) => navigate(`/patients/${id}`)}
          onCancel={() => setRegistering(false)}
        />
      </Modal>
    </Stack>
  )
}
