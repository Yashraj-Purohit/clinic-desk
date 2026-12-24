import type { InvoiceSummary } from '@shared/billing'
import type { ReactNode } from 'react'
import { Badge, Breadcrumbs, Button, Card, Group, Text, Title } from '@mantine/core'
import { IconArrowLeft } from '@tabler/icons-react'
import { useNavigate } from 'react-router-dom'
import { STATUS_LABEL } from '../format'

/** Title row of every page: a Back button when a crumb links to a parent page, otherwise the breadcrumb; title, a line under it, actions on the right. */
export function PageHeader({
  title,
  subtitle,
  crumbs,
  actions
}: {
  title: ReactNode
  subtitle?: ReactNode
  crumbs?: Array<{ label: string; to?: string }>
  actions?: ReactNode
}) {
  const navigate = useNavigate()
  const parent = crumbs?.find((c) => c.to)
  return (
    <div>
      {parent ? (
        <Button variant="default" size="sm" mb="sm" leftSection={<IconArrowLeft size={18} />} onClick={() => navigate(parent.to!)}>
          Back to {parent.label.toLowerCase()}
        </Button>
      ) : (
        crumbs && (
          <Breadcrumbs mb={6} fz="sm">
            {crumbs.map((c) => (
              <Text key={c.label} fz="sm" c="dimmed">
                {c.label}
              </Text>
            ))}
          </Breadcrumbs>
        )
      )}
      <Group justify="space-between" align="flex-end" wrap="nowrap">
        <div style={{ minWidth: 0 }}>
          <Title order={1} fz={28}>
            {title}
          </Title>
          {subtitle && <Text c="dimmed" mt={4}>{subtitle}</Text>}
        </div>
        {actions && (
          <Group gap="sm" wrap="nowrap" style={{ flexShrink: 0 }}>
            {actions}
          </Group>
        )}
      </Group>
    </div>
  )
}

export function StatusBadge({ status }: { status: string }) {
  const s = STATUS_LABEL[status] ?? { label: status, color: 'gray' }
  return (
    <Badge color={s.color} variant="light" size="md">
      {s.label}
    </Badge>
  )
}

/** Small figure card: a label and a big number (pattern from Ottehr's patient record). */
export function StatCard({ label, value, hint, color }: { label: string; value: ReactNode; hint?: ReactNode; color?: string }) {
  return (
    <Card padding="md">
      <Text size="sm" c="dimmed" fw={500}>
        {label}
      </Text>
      <Text fz="clamp(18px, 2.2vw, 30px)" fw={800} lh={1.15} c={color}>
        {value}
      </Text>
      {hint && (
        <Text size="xs" c="dimmed">
          {hint}
        </Text>
      )}
    </Card>
  )
}

export function initials(name: string): string {
  return name
    .replace(/^(dr|mr|mrs|ms|miss|smt|shri|sri)\.?\s+/i, '')
    .split(/\s+/)
    .map((w) => w.match(/\p{L}/u)?.[0].toUpperCase())
    .filter(Boolean)
    .slice(0, 2)
    .join('')
}

export function InvoiceBadge({ invoice: v }: { invoice: Pick<InvoiceSummary, 'status' | 'paidPaise' | 'totalPaise'> }) {
  const [label, color] =
    v.status === 'cancelled' ? ['Cancelled', 'gray'] : v.paidPaise >= v.totalPaise ? ['Paid', 'leaf'] : v.paidPaise > 0 ? ['Part paid', 'orange'] : ['Unpaid', 'red']
  return (
    <Badge variant="light" color={color} radius="sm">
      {label}
    </Badge>
  )
}
