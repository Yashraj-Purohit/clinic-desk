import { useState, type ComponentType } from 'react'
import { AppShell, Avatar, Box, Divider, Group, Menu, Modal, NavLink, Text, UnstyledButton } from '@mantine/core'
import {
  IconCalendarEvent,
  IconCheck,
  IconDatabaseExport,
  IconChevronDown,
  IconKey,
  IconLayoutNavbar,
  IconLayoutSidebar,
  IconListDetails,
  IconLock,
  IconReceipt,
  IconReportMoney,
  IconSettings,
  IconSun,
  IconUserCog,
  IconUsers
} from '@tabler/icons-react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import type { Role } from '@shared/auth'
import { useAuth } from './auth'
import logo from './assets/logo.png'
import { LIME, LIME_SOFT, PAGE_BG } from './theme'
import { Today } from './pages/Today'
import { Patients } from './pages/Patients'
import { PatientDetail } from './pages/PatientDetail'
import { Staff } from './pages/Staff'
import { Calendar } from './pages/Calendar'
import { BookAppointment } from './pages/BookAppointment'
import { AppointmentDetail } from './pages/AppointmentDetail'
import { Billing } from './pages/Billing'
import { InvoicePage } from './pages/InvoicePage'
import { ClosingReportPage } from './pages/ClosingReportPage'
import { Services } from './pages/Services'
import { ClinicSettingsPage } from './pages/ClinicSettingsPage'
import { BackupsPage } from './pages/BackupsPage'
import { BackupWarning } from './components/BackupWarning'
import { ChangePassword } from './components/ChangePassword'
import { HeaderSearch } from './components/HeaderSearch'
import { initials } from './components/ui'

type Icon = ComponentType<{ size?: number; stroke?: number }>
interface Section {
  path: string
  label: string
  icon: Icon
}

const DESK: Section[] = [
  { path: '/', label: 'Today', icon: IconSun },
  { path: '/patients', label: 'Patients', icon: IconUsers },
  { path: '/calendar', label: 'Appointments', icon: IconCalendarEvent },
  { path: '/billing', label: 'Billing', icon: IconReceipt },
  { path: '/reports', label: 'Daily closing', icon: IconReportMoney }
]

const ADMIN: Section[] = [
  { path: '/services', label: 'Services & prices', icon: IconListDetails },
  { path: '/staff', label: 'Staff', icon: IconUserCog },
  { path: '/backups', label: 'Backups', icon: IconDatabaseExport },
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
      px={{ base: 'xs', lg: 'md' }}
      className="nowrap"
      fw={active ? 700 : 500}
      c={active ? 'leaf.8' : 'gray.8'}
      aria-current={active ? 'page' : undefined}
      style={{ borderBottom: `3px solid ${active ? 'var(--mantine-color-orange-6)' : 'transparent'}`, paddingTop: 3 }}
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
      variant="filled"
      onClick={() => navigate(path)}
      py={12}
      mb={6}
      fw={500}
      style={{ borderRadius: 8 }}
    />
  )

  return (
    <AppShell header={{ height: 66 }} navbar={left ? { width: { base: 190, lg: 232 }, breakpoint: 0 } : undefined} padding={{ base: 'md', lg: 'xl' }}>
      <AppShell.Header px="lg" className="no-print" bg={LIME}>
        <Group h="100%" justify="space-between" wrap="nowrap">
          <Group h="100%" gap="lg" wrap="nowrap">
            <UnstyledButton onClick={() => navigate('/')} bg="white" px={10} py={4} style={{ flexShrink: 0, borderRadius: 8 }}>
              <img src={logo} alt="Nirmala’s Skin & Heart Clinic" height={46} style={{ display: 'block' }} />
            </UnstyledButton>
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
                          px={{ base: 'xs', lg: 'md' }}
                          fw={ADMIN.some((a) => isActive(a.path)) ? 700 : 500}
                          c={ADMIN.some((a) => isActive(a.path)) ? 'leaf.8' : 'gray.8'}
                          style={{
                            borderBottom: `3px solid ${ADMIN.some((a) => isActive(a.path)) ? 'var(--mantine-color-orange-6)' : 'transparent'}`,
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

          <Group gap="md" wrap="nowrap" justify="flex-end" style={{ flex: 1, minWidth: 0 }}>
            <HeaderSearch />
            <Menu position="bottom-end" width={240}>
              <Menu.Target>
                <UnstyledButton aria-label="Account menu" title={user.fullName} style={{ flexShrink: 0 }}>
                  <Group gap="xs" wrap="nowrap">
                    <Avatar size={34} color="leaf" variant="filled" radius="xl">
                      {initials(user.fullName)}
                    </Avatar>
                    <Box maw={180} visibleFrom={left ? undefined : 'lg'}>
                      <Text size="sm" fw={600} lh={1.2} truncate>
                        {user.fullName}
                      </Text>
                      <Text size="xs" c="gray.8" lh={1.2}>
                        {ROLE_LABEL[user.role]}
                      </Text>
                    </Box>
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
        <AppShell.Navbar p="sm" aria-label="Main" className="no-print" bg={LIME_SOFT}>
          {DESK.map(sideLink)}
          {isAdmin && (
            <>
              <Divider my="sm" />
              <Text size="xs" fw={700} c="gray.7" tt="uppercase" px="sm" mb={4}>
                Admin
              </Text>
              {ADMIN.map(sideLink)}
            </>
          )}
        </AppShell.Navbar>
      )}

      <AppShell.Main bg={PAGE_BG} mih="100vh">
        <Box maw={1240} mx="auto">
          <BackupWarning />
          <Routes>
            <Route path="/" element={<Today />} />
            <Route path="/patients" element={<Patients />} />
            <Route path="/patients/:id" element={<PatientDetail />} />
            <Route path="/calendar" element={<Calendar />} />
            <Route path="/calendar/new" element={<BookAppointment key={location.search} />} />
            <Route path="/appointments/:id" element={<AppointmentDetail />} />
            <Route path="/billing" element={<Billing />} />
            <Route path="/billing/:id" element={<InvoicePage />} />
            <Route path="/reports" element={<ClosingReportPage />} />
            {isAdmin && <Route path="/staff" element={<Staff />} />}
            {isAdmin && <Route path="/services" element={<Services />} />}
            {isAdmin && <Route path="/settings" element={<ClinicSettingsPage />} />}
            {isAdmin && <Route path="/backups" element={<BackupsPage />} />}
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
