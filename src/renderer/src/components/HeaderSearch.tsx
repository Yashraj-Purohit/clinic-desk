import { useEffect, useRef, useState } from 'react'
import { Combobox, Group, Kbd, Text, TextInput, useCombobox } from '@mantine/core'
import { useDebouncedValue, useHotkeys } from '@mantine/hooks'
import { IconSearch } from '@tabler/icons-react'
import { useNavigate } from 'react-router-dom'
import type { PatientSummary } from '@shared/patients'
import { call } from '../api'

/** Find a patient from any screen (pattern from Medplum's header search). Ctrl+K focuses it. */
export function HeaderSearch() {
  const navigate = useNavigate()
  const combobox = useCombobox({ onDropdownClose: () => combobox.resetSelectedOption() })
  const [query, setQuery] = useState('')
  const [debounced] = useDebouncedValue(query, 200)
  const [results, setResults] = useState<PatientSummary[]>([])
  const input = useRef<HTMLInputElement>(null)
  useHotkeys([['mod+K', () => input.current?.focus()]])

  useEffect(() => {
    if (!debounced.trim()) {
      setResults([])
      return
    }
    let live = true
    call('patients:search', debounced).then(
      (rows) => live && setResults(rows.slice(0, 8)),
      () => live && setResults([])
    )
    return () => {
      live = false
    }
  }, [debounced])

  function open(id: string) {
    navigate(`/patients/${id}`)
    setQuery('')
    combobox.closeDropdown()
    input.current?.blur()
  }

  return (
    <Combobox store={combobox} onOptionSubmit={open} width={420} position="bottom-start">
      <Combobox.Target>
        <TextInput
          ref={input}
          size="sm"
          w={320}
          miw={0}
          radius="xl"
          leftSection={<IconSearch size={16} />}
          rightSection={
            <Kbd size="xs" mr={6}>
              Ctrl K
            </Kbd>
          }
          rightSectionWidth={64}
          placeholder="Find a patient"
          aria-label="Find a patient"
          value={query}
          onChange={(e) => {
            setQuery(e.currentTarget.value)
            combobox.openDropdown()
            combobox.updateSelectedOptionIndex()
          }}
          onFocus={() => query && combobox.openDropdown()}
          onBlur={() => combobox.closeDropdown()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && combobox.getSelectedOptionIndex() < 0 && query.trim()) {
              navigate(`/patients?q=${encodeURIComponent(query.trim())}`)
              setQuery('')
              combobox.closeDropdown()
            }
          }}
        />
      </Combobox.Target>
      <Combobox.Dropdown hidden={!query.trim()}>
        <Combobox.Options>
          {results.map((p) => (
            <Combobox.Option value={String(p.id)} key={p.id}>
              <Group justify="space-between" wrap="nowrap">
                <div>
                  <Text fw={600} size="sm">
                    {p.fullName}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {p.patientCode} · {p.age ?? '—'} yrs · {p.mobile}
                  </Text>
                </div>
              </Group>
            </Combobox.Option>
          ))}
          {results.length === 0 && <Combobox.Empty>No patient found. Press Enter to search all.</Combobox.Empty>}
        </Combobox.Options>
      </Combobox.Dropdown>
    </Combobox>
  )
}
