import { Card, Stack, Text, ThemeIcon } from '@mantine/core'
import { IconTools } from '@tabler/icons-react'
import { PageHeader } from '../components/ui'

export function ComingSoon({ title, description }: { title: string; description: string }) {
  return (
    <Stack gap="lg">
      <PageHeader title={title} />
      <Card>
        <Stack align="center" gap="sm" py={48} maw={520} mx="auto" ta="center">
          <ThemeIcon size={56} radius="xl" variant="light" color="gray">
            <IconTools size={28} />
          </ThemeIcon>
          <Text fw={600} size="lg">
            Coming in phase 1
          </Text>
          <Text c="dimmed">{description}</Text>
        </Stack>
      </Card>
    </Stack>
  )
}
