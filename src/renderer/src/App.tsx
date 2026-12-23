import { useState, type ComponentType } from 'react'
import { AppShell, Avatar, Box, Divider, Group, Menu, Modal, NavLink, Text, UnstyledButton } from '@mantine/core'
import {
  IconCalendarEvent,
  IconCheck,
  IconChevronDown,
  IconKey,
  IconLayoutNavbar,
  IconLayoutSidebar,
  IconListDetails,
  IconLock,
  IconReceipt,
  IconReportMoney,
  IconSettings,
  IconStethoscope,
  IconSun,
  IconUserCog,
  IconUsers
} from '@tabler/icons-react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import type { Role } from '@shared/auth'
import { useAuth } from './auth'
import { PAGE_BG } from './theme'
import { Today } from './pages/Today'
import { ComingSoon } from './pages/ComingSoon'
import { Patients } from './pages/Patients'
import { PatientDetail } from './pages/PatientDetail'
import { Staff } from './pages/Staff'
import { Calendar } from './pages/Calendar'
import { BookAppointment } from './pages/BookAppointment'
import { AppointmentDetail } from './pages/AppointmentDetail'
import { Billing } from './pages/Billing'
import { InvoicePage } from './pages/InvoicePage'
import { Services } from './pages/Services'
import { ClinicSettingsPage } from './pages/ClinicSettingsPage'
import { ChangePassword } from './components/ChangePassword'
import { HeaderSearch } from './components/HeaderSearch'
import { initials } from './components/ui'

type Icon = ComponentType<{ size?: number; stroke?: number }>
interface Section {
  path: string
  label: string
  icon: Icon
  description?: string
}

const DESK: Section[] = [
  { path: '/', label: 'Today', icon: IconSun },
  { path: '/patients', label: 'Patients', icon: IconUsers },
  { path: '/calendar', label: 'Appointments', icon: IconCalendarEvent },
  { path: '/billing', label: 'Billing', icon: IconReceipt },
  { path: '/reports', label: 'Daily closing', icon: IconReportMoney, description: 'Visits, billing and collections for a date or range, with Excel, PDF and print.' }
]

const ADMIN: Section[] = [
  { path: '/services', label: 'Services & prices', icon: IconListDetails },
  { path: '/staff', label: 'Staff', icon: IconUserCog },
  { path: '/settings', label: 'Settings', icon: IconSettings }
]

const ROLE_LABEL: Record<Role, string> = { admin: 'Administrator', reception: 'Reception' }

type MenuPosition = 'left' | 'top'

/** Each person's choice of menu position, kept on this computer. Left is the default. */
function useMenuPosition(userId: number): [MenuPosition, (p: MenuPosition) => void] {
  const key = `clinicdesk.menuPosition.${userId}`
  const [position, setPosition] = useState<MenuPosition>(() => (localStorage.getItem(key) === 'top' ? 'top' : 'left'))
  return [
    position,
    (p) => {
      localStorage.setItem(key, p)
      setPosition(p)
    }
  ]
}

function TopTab({ label, active, onClick }: { label: string; active: boolean; onClick(): void }) {
  return (
    <UnstyledButton
      onClick={onClick}
      h="100%"
      px="md"
      fw={active ? 700 : 500}
      c={active ? 'emerald.8' : 'gray.7'}
      aria-current={active ? 'page' : undefined}
      style={{ borderBottom: `3px solid ${active ? 'var(--mantine-color-emerald-6)' : 'transparent'}`, paddingTop: 3 }}
    >
      {label}
    </UnstyledButton>
  )
}

export function App() {
  const location = useLocation()
  const navigate = useNavigate()
  const { user, signOut } = useAuth()
  const [changingPassword, setChangingPassword] = useState(false)
  const [menuPosition, setMenuPosition] = useMenuPosition(user.id)
  const isActive = (path: string) =>
    path === '/' ? location.pathname === '/' : location.pathname.startsWith(path) || (path === '/calendar' && location.pathname.startsWith('/appointments'))
  const isAdmin = user.role === 'admin'
  const left = menuPosition === 'left'

  const sideLink = ({ path, label, icon: I }: Section) => (
    <NavLink
      key={path}
      label={label}
      leftSection={<I size={20} stroke={1.6} />}
      active={isActive(path)}
      onClick={() => navigate(path)}
      py={10}
      fw={500}
      style={{ borderRadius: 8 }}
    />
  )

  return (
    <AppShell header={{ height: 60 }} navbar={left ? { width: 232, breakpoint: 0 } : undefined} padding="xl">
      <AppShell.Header px="lg" className="no-print">
        <Group h="100%" justify="space-between" wrap="nowrap">
          <Group h="100%" gap="lg" wrap="nowrap">
            <Group gap={8} wrap="nowrap" style={{ cursor: 'pointer' }} onClick={() => navigate('/')}>
              <Avatar color="emerald" variant="filled" radius="md" size={32}>
                <IconStethoscope size={20} />
              </Avatar>
              <Text fw={800} fz="lg" c="emerald.8">
                Clinic Desk
              </Text>
            </Group>
            {!left && (
              <Box component="nav" aria-label="Main" h="100%">
                <Group h="100%" gap={0} wrap="nowrap">
                  {DESK.map((t) => (
                    <TopTab key={t.path} label={t.label} active={isActive(t.path)} onClick={() => navigate(t.path)} />
                  ))}
                  {isAdmin && (
                    <Menu position="bottom-start" width={220}>
                      <Menu.Target>
                        <UnstyledButton
                          h="100%"
                          px="md"
                          fw={ADMIN.some((a) => isActive(a.path)) ? 700 : 500}
                          c={ADMIN.some((a) => isActive(a.path)) ? 'emerald.8' : 'gray.7'}
                          style={{
                            borderBottom: `3px solid ${ADMIN.some((a) => isActive(a.path)) ? 'var(--mantine-color-emerald-6)' : 'transparent'}`,
                            paddingTop: 3
                          }}
                        >
                          <Group gap={4} wrap="nowrap">
                            Admin <IconChevronDown size={14} />
                          </Group>
                        </UnstyledButton>
                      </Menu.Target>
                      <Menu.Dropdown>
                        {ADMIN.map(({ path, label, icon: I }) => (
                          <Menu.Item key={path} leftSection={<I size={16} />} onClick={() => navigate(path)}>
                            {label}
                          </Menu.Item>
                        ))}
                      </Menu.Dropdown>
                    </Menu>
                  )}
                </Group>
              </Box>
            )}
          </Group>

          <Group gap="md" wrap="nowrap">
            <HeaderSearch />
            <Menu position="bottom-end" width={240}>
              <Menu.Target>
                <UnstyledButton aria-label="Account menu">
                  <Group gap="xs" wrap="nowrap">
                    <Avatar size={34} color="emerald" radius="xl">
                      {initials(user.fullName)}
                    </Avatar>
                    <div>
                      <Text size="sm" fw={600} lh={1.2}>
                        {user.fullName}
                      </Text>
                      <Text size="xs" c="dimmed" lh={1.2}>
                        {ROLE_LABEL[user.role]}
                      </Text>
                    </div>
                    <IconChevronDown size={16} />
                  </Group>
                </UnstyledButton>
              </Menu.Target>
              <Menu.Dropdown>
                <Menu.Label>Menu position</Menu.Label>
                <Menu.Item
                  leftSection={<IconLayoutSidebar size={16} />}
                  rightSection={left ? <IconCheck size={14} /> : null}
                  onClick={() => setMenuPosition('left')}
                >
                  On the left
                </Menu.Item>
                <Menu.Item
                  leftSection={<IconLayoutNavbar size={16} />}
                  rightSection={!left ? <IconCheck size={14} /> : null}
                  onClick={() => setMenuPosition('top')}
                >
                  Across the top
                </Menu.Item>
                <Menu.Divider />
                <Menu.Item leftSection={<IconKey size={16} />} onClick={() => setChangingPassword(true)}>
                  Change my password
                </Menu.Item>
                <Menu.Item leftSection={<IconLock size={16} />} onClick={() => void signOut()}>
                  Sign out
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </Group>
        </Group>
      </AppShell.Header>

      {left && (
        <AppShell.Navbar p="sm" aria-label="Main" className="no-print">
          {DESK.map(sideLink)}
          {isAdmin && (
            <>
              <Divider my="sm" />
              <Text size="xs" fw={700} c="dimmed" tt="uppercase" px="sm" mb={4}>
                Admin
              </Text>
              {ADMIN.map(sideLink)}
            </>
          )}
        </AppShell.Navbar>
      )}

      <AppShell.Main bg={PAGE_BG} mih="100vh">
        <Box maw={1240} mx="auto">
          <Routes>
            <Route path="/" element={<Today />} />
            <Route path="/patients" element={<Patients />} />
            <Route path="/patients/:id" element={<PatientDetail />} />
            <Route path="/calendar" element={<Calendar />} />
            <Route path="/calendar/new" element={<BookAppointment key={location.search} />} />
            <Route path="/appointments/:id" element={<AppointmentDetail />} />
            <Route path="/billing" element={<Billing />} />
            <Route path="/billing/:id" element={<InvoicePage />} />
            {isAdmin && <Route path="/staff" element={<Staff />} />}
            {isAdmin && <Route path="/services" element={<Services />} />}
            {isAdmin && <Route path="/settings" element={<ClinicSettingsPage />} />}
            {[...DESK, ...(isAdmin ? ADMIN : [])]
              .filter((s) => s.description)
              .map((s) => (
                <Route key={s.path} path={s.path} element={<ComingSoon title={s.label} description={s.description!} />} />
              ))}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Box>
      </AppShell.Main>

      <Modal opened={changingPassword} onClose={() => setChangingPassword(false)} title={<Text fw={700}>Change my password</Text>}>
        <ChangePassword onDone={() => setChangingPassword(false)} />
      </Modal>
    </AppShell>
  )
}
