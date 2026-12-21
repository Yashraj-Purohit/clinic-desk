import { createTheme, type MantineColorsTuple } from '@mantine/core'

/** Emerald, the clinic plan's accent colour. Index 6 is #00a86b. */
const emerald: MantineColorsTuple = [
  '#e6fbf2',
  '#c9f2df',
  '#97e5c3',
  '#5fd6a4',
  '#2fc98a',
  '#12bf7a',
  '#00a86b',
  '#00925d',
  '#007a4d',
  '#00613d'
]

export const theme = createTheme({
  primaryColor: 'emerald',
  primaryShade: { light: 7, dark: 5 },
  colors: { emerald },
  fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif',
  headings: { fontWeight: '700' },
  defaultRadius: 'md',
  fontSizes: { md: '16px' },
  components: {
    Button: { defaultProps: { size: 'md' } },
    TextInput: { defaultProps: { size: 'md' } }
  }
})
