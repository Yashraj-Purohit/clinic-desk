import { useEffect, useState } from 'react'
import { Avatar, Card, CloseButton, Combobox, Group, Text, TextInput, useCombobox } from '@mantine/core'
import { useDebouncedValue } from '@mantine/hooks'
import { IconSearch } from '@tabler/icons-react'
import type { PatientSummary } from '@shared/patients'
import { call } from '../api'
import { GENDER_LABEL } from '../format'
import { initials } from './ui'

export interface PickedPatient {
  id: number
  patientCode: string
  fullName: string
  mobile: string
  detail: string
}

export function toPicked(p: { id: number; patientCode: string; fullName: string; mobile: string; age: number | null; gender: keyof typeof GENDER_LABEL }): PickedPatient {
  return { id: p.id, patientCode: p.patientCode, fullName: p.fullName, mobile: p.mobile, detail: [p.age !== null ? `${p.age} yrs` : null, GENDER_LABEL[p.gender]].filter(Boolean).join(' · ') }
}

/** Search by name, mobile or patient ID; shows the chosen patient as a card. */
export function PatientPicker({ value, onChange }: { value: PickedPatient | null; onChange(p: PickedPatient | null): void }) {
  const combobox = useCombobox()
  const [query, setQuery] = useState('')
  const [debounced] = useDebouncedValue(query, 200)
  const [results, setResults] = useState<PatientSummary[]>([])

  useEffect(() => {
    if (!debounced.trim()) return setResults([])
    let live = true
    call('patients:search', debounced).then((r) => live && setResults(r.slice(0, 8)), () => live && setResults([]))
    return () => {
      live = false
    }
  }, [debounced])

  if (value) {
    return (
      <Card padding="sm" radius="md" withBorder shadow="none" bg="gray.0">
        <Group justify="space-between" wrap="nowrap">
          <Group gap="sm" wrap="nowrap">
            <Avatar color="emerald" radius="xl">
              {initials(value.fullName)}
            </Avatar>
            <div>
              <Text fw={600}>{value.fullName}</Text>
              <Text size="sm" c="dimmed">
                {value.patientCode} · {value.detail} · {value.mobile}
              </Text>
            </div>
          </Group>
          <CloseButton aria-label="Choose a different patient" onClick={() => onChange(null)} />
        </Group>
      </Card>
    )
  }

  return (
    <Combobox
      store={combobox}
      onOptionSubmit={(id) => {
        const p = results.find((r) => String(r.id) === id)
        if (p) onChange(toPicked(p))
        setQuery('')
        combobox.closeDropdown()
      }}
    >
      <Combobox.Target>
        <TextInput
          label="Patient"
          withAsterisk
          leftSection={<IconSearch size={16} />}
          placeholder="Name, mobile number or patient ID"
          value={query}
          onChange={(e) => {
            setQuery(e.currentTarget.value)
            combobox.openDropdown()
            combobox.updateSelectedOptionIndex()
          }}
          onFocus={() => query && combobox.openDropdown()}
          onBlur={() => combobox.closeDropdown()}
        />
      </Combobox.Target>
      <Combobox.Dropdown hidden={!query.trim()}>
        <Combobox.Options>
          {results.map((p) => (
            <Combobox.Option value={String(p.id)} key={p.id}>
              <Text size="sm" fw={600}>
                {p.fullName}
              </Text>
              <Text size="xs" c="dimmed">
                {p.patientCode} · {p.mobile}
              </Text>
            </Combobox.Option>
          ))}
          {debounced.trim() && results.length === 0 && <Combobox.Empty>No patient found. Register them first.</Combobox.Empty>}
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  )
}
