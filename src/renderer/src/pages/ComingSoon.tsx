import { Card, Stack, Text, Title } from '@mantine/core'

export function ComingSoon({ title, description }: { title: string; description: string }) {
  return (
    <Stack gap="md" maw={720}>
      <Title order={1}>{title}</Title>
      <Card withBorder padding="lg">
        <Text>{description}</Text>
        <Text size="sm" c="dimmed" mt="sm">
          Built in phase 1.
        </Text>
      </Card>
    </Stack>
  )
}
