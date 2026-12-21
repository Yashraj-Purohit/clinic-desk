import { AppShell, Group, NavLink, Text, Title } from '@mantine/core'
import {
  IconCalendarEvent,
  IconLayoutDashboard,
  IconListDetails,
  IconReceipt,
  IconReportMoney,
  IconSettings,
  IconUserCog,
  IconUsers
} from '@tabler/icons-react'
import type { ComponentType } from 'react'
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Dashboard } from './pages/Dashboard'
import { ComingSoon } from './pages/ComingSoon'

interface Section {
  path: string
  label: string
  icon: ComponentType<{ size?: number; stroke?: number }>
  description: string
}

const SECTIONS: Section[] = [
  { path: '/', label: 'Dashboard', icon: IconLayoutDashboard, description: '' },
  { path: '/patients', label: 'Patients', icon: IconUsers, description: 'Register patients, search by name, mobile or ID, and see each patient’s visits and bills.' },
  { path: '/calendar', label: 'Appointments', icon: IconCalendarEvent, description: 'Book, check in, complete, reschedule and cancel appointments on a day or week calendar.' },
  { path: '/billing', label: 'Billing', icon: IconReceipt, description: 'Review visit lines, apply discounts, issue GST invoices and record payments.' },
  { path: '/reports', label: 'Daily closing', icon: IconReportMoney, description: 'Visits, billing and collections for a date or range, with Excel, PDF and print.' },
  { path: '/services', label: 'Services & prices', icon: IconListDetails, description: 'Consultations and procedures, prices, SAC codes and tax rates. Admin only.' },
  { path: '/staff', label: 'Staff', icon: IconUserCog, description: 'Logins, roles and discount limits. Admin only.' },
  { path: '/settings', label: 'Settings', icon: IconSettings, description: 'Clinic details, GSTIN, invoice numbering, message templates and backups. Admin only.' }
]

export function App() {
  const location = useLocation()
  const navigate = useNavigate()

  return (
    <AppShell header={{ height: 56 }} navbar={{ width: 232, breakpoint: 0 }} padding="lg">
      <AppShell.Header px="lg">
        <Group h="100%" justify="space-between">
          <Title order={3} c="emerald.8">
            Clinic Desk
          </Title>
          <Text size="sm" c="dimmed">
            Front desk
          </Text>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar p="sm">
        {SECTIONS.map(({ path, label, icon: Icon }) => (
          <NavLink
            key={path}
            label={label}
            leftSection={<Icon size={20} stroke={1.6} />}
            active={location.pathname === path}
            onClick={() => navigate(path)}
            py="sm"
            style={{ borderRadius: 8 }}
          />
        ))}
      </AppShell.Navbar>

      <AppShell.Main>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          {SECTIONS.slice(1).map((s) => (
            <Route key={s.path} path={s.path} element={<ComingSoon title={s.label} description={s.description} />} />
          ))}
        </Routes>
      </AppShell.Main>
    </AppShell>
  )
}
