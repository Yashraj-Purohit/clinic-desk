import { createTheme, type MantineColorsTuple } from '@mantine/core'

// Colours of the clinic's logo and card: green lettering, orange name, lime background.
const leaf: MantineColorsTuple = ['#eff6ea', '#dcebd3', '#bcd9ae', '#9ac687', '#79b063', '#5e994c', '#47803d', '#356b33', '#29572a', '#1d4320']
/** Also the colour of warnings; index 4 is the logo's orange. */
const orange: MantineColorsTuple = ['#fff2ea', '#ffe2d1', '#fcc8a9', '#f9a87a', '#f6884c', '#ee7836', '#dc6525', '#b54e18', '#974012', '#78320d']

export const LIME = '#cfe886'
export const LIME_SOFT = '#edf6d3'
/** Page behind the white cards. */
export const PAGE_BG = '#f8fbee'

export const theme = createTheme({
  primaryColor: 'leaf',
  primaryShade: { light: 7, dark: 5 },
  colors: { leaf, orange },
  fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif',
  headings: { fontWeight: '700' },
  defaultRadius: 'md',
  fontSizes: { md: '16px' },
  components: {
    Button: { defaultProps: { size: 'md' } },
    TextInput: { defaultProps: { size: 'md' } },
    Card: { defaultProps: { withBorder: true, padding: 'lg', radius: 'lg', shadow: 'xs' } },
    // A badge never shrinks: "CO…" says nothing.
    Badge: { defaultProps: { radius: 'sm' }, styles: { root: { minWidth: 'max-content', flexShrink: 0 } } },
    Avatar: { styles: { root: { flexShrink: 0 } } },
    NumberInput: { defaultProps: { thousandsGroupStyle: 'lakh' } },
    // styles.css always keeps room for the scrollbar, so a dialog must not shift the page to make up for it.
    Modal: { defaultProps: { removeScrollProps: { removeScrollBar: false } } },
    Table: { defaultProps: { verticalSpacing: 'md', horizontalSpacing: 'lg' } }
  }
})
