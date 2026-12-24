/**
 * Fills a throwaway copy of the synthetic database with awkward but believable data, visits every
 * screen at two window sizes, and reports text that is cut off and screens that jump.
 *
 *   npm run build && npx tsx --tsconfig tsconfig.node.json scripts/stress.ts   # pictures and report in out/stress/
 */
import { _electron as electron, type Page } from 'playwright-core'
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DEV_DB_KEY } from '../src/main/dev'
import { openDatabase } from '../src/main/db/open'
import { issueInvoice } from '../src/main/services/billing'
import { computeLine } from '../src/shared/gst'
import { addDays, istDate } from '../src/shared/dates'
import { normalizeName } from '../src/shared/patients'

const OUT = resolve('out/stress')
mkdirSync(OUT, { recursive: true })
const DB = 'dev-data/stress.db'
for (const s of ['', '-wal', '-shm']) {
  if (existsSync(DB + s)) rmSync(DB + s)
  if (existsSync(`dev-data/clinic-dev.db${s}`)) copyFileSync(`dev-data/clinic-dev.db${s}`, DB + s)
}

// Awkward data ------------------------------------------------------------------------------------
const today = istDate(new Date())
const LONG = 'Venkata Satya Naga Lakshmi Narasimha Subrahmanyeswara Rao Chakravarthula Venkateswarlu Garu'
const NAMES = [LONG, 'J', 'లక్ష్మీ నరసింహ శాస్త్రి', 'Mohammed Abdul Rahman Siddiqui-Khan', 'dana', '🌸 Priya', "Anne-Marie D'Souza O'Brien", 'Thiruvenkatanathapuramkrishnamurthy']
const LONG_SERVICE = 'Fractional CO2 laser resurfacing with platelet-rich plasma, full face and neck'
const REMARKS = 'Prefers evening slots after 6:30 pm. Bring previous reports from https://reports.example.com/patients/9f8e7d6c5b4a4c3d8e2f1a0b9c8d7e6f?tab=biopsy and call the daughter before any change of time, as the patient does not read messages.'

const db = openDatabase(resolve(DB), DEV_DB_KEY)
db.prepare("UPDATE users SET full_name = ? WHERE username = 'manager'").run('Lakshmi Prasanna Venkateswarlu Chakravarthula')
db.prepare("UPDATE users SET full_name = ? WHERE username = 'admin'").run('J')
db.prepare("UPDATE settings SET value = ? WHERE key = 'clinic_name'").run("Nirmala's Skin and Heart Clinic and Advanced Cosmetic Laser Centre, Hyderabad")
const patients = db.prepare('SELECT id FROM patients ORDER BY id LIMIT 8').all() as Array<{ id: number }>
patients.forEach((p, i) => db.prepare('UPDATE patients SET full_name = ?, name_norm = ? WHERE id = ?').run(NAMES[i], normalizeName(NAMES[i]) || 'x', p.id))
db.prepare('UPDATE patients SET dob = ?, age_at_registration = NULL, email = ? WHERE id = ?').run(today, 'venkata.subrahmanyeswara.chakravarthula@northwind-industries-holdings.example.com', patients[0].id)
const service = db.prepare("SELECT id FROM services WHERE category = 'procedure' AND is_other = 1").get() as { id: number }
const STATUSES = ['completed', 'booked', 'checked_in', 'completed', 'cancelled', 'no_show', 'booked', 'completed']
const visits = STATUSES.map((status, i) => {
  const at = new Date(`${today}T${String(10 + i).padStart(2, '0')}:07:00+05:30`).toISOString()
  const id = db
    .prepare(
      `INSERT INTO appointments (ref_no, patient_id, doctor_id, starts_at, duration_min, status, remarks, checked_in_at, completed_at, cancelled_at, cancel_reason, created_by)
       VALUES (?, ?, 1, ?, 15, ?, ?, ?, ?, ?, ?, 2)`
    )
    .run(`STRESS-${i}`, patients[i].id, at, status, i === 0 ? REMARKS : null, at, status === 'completed' ? at : null, status === 'cancelled' ? at : null, status === 'cancelled' ? REMARKS.slice(0, 200) : null)
    .lastInsertRowid as number
  for (let k = 0; k < (i === 0 ? 7 : 1); k++) {
    const a = computeLine({ unitPricePaise: i === 0 ? 123456789 : i === 1 ? 0 : 50000, qty: 1, discount: i === 0 ? { type: 'pct', bp: 1000 } : null, taxRateBp: 1800 })
    db.prepare(
      `INSERT INTO appointment_items (appointment_id, service_id, name_snapshot, category, purpose, sac_snapshot, qty, unit_price_paise,
         gross_paise, discount_type, discount_value, discount_paise, taxable_paise, tax_rate_bp, cgst_paise, sgst_paise, total_paise, performed, created_by)
       VALUES (?, ?, ?, 'procedure', 'cosmetic', '999722', 1, ?, ?, ?, ?, ?, ?, 1800, ?, ?, ?, 1, 2)`
    ).run(id, service.id, i === 0 ? LONG_SERVICE : 'Peel', a.grossPaise, a.grossPaise, i === 0 ? 'pct' : null, i === 0 ? 1000 : null, a.discountPaise, a.taxablePaise, a.cgstPaise, a.sgstPaise, a.totalPaise)
  }
  return id
})
const manager = { id: 2, username: 'manager', fullName: 'Sample Manager', role: 'reception' as const }
// The same awkward visit twice: one stays to be billed, one has an invoice.
const billed = issueInvoice(db, manager, visits[3], { amountPaise: 10000, method: 'cash' })
db.prepare('UPDATE appointments SET patient_id = ? WHERE id = ?').run(patients[0].id, visits[7])
db.prepare('UPDATE appointment_items SET name_snapshot = ? WHERE appointment_id = ?').run(LONG_SERVICE, visits[7])
const longBill = issueInvoice(db, manager, visits[7], null)
db.close()

// Checks that run in the page ----------------------------------------------------------------------
/** Text that leaves the window, is hidden by a box around it, or is shortened with no way to read it. */
const cutOff = () => {
  const found: string[] = []
  const name = (e: Element) => `${e.tagName.toLowerCase()} "${(e.textContent ?? '').trim().slice(0, 45)}"`
  for (const e of Array.from(document.querySelectorAll('body *'))) {
    if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) || ['STYLE', 'SCRIPT'].includes(e.tagName)) continue
    const r = e.getBoundingClientRect()
    if (!r.width || !r.height || getComputedStyle(e).visibility === 'hidden') continue
    const range = document.createRange()
    range.selectNodeContents(e)
    const t = range.getBoundingClientRect()
    const scrolls = e.closest('.mantine-ScrollArea-root, .mantine-TableScrollContainer-scrollContainer')
    if (t.right > innerWidth + 1 && !scrolls && !e.closest('[title]')) found.push(`off the window: ${name(e)}`)
    for (let p: Element | null = e; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p)
      if (s.overflowX === 'visible') continue
      if (s.overflowX === 'auto') break // can be scrolled to
      if (t.right > p.getBoundingClientRect().right + 1) {
        if (!e.closest('[title]')) found.push(`cut off: ${name(e)}`)
        break
      }
    }
    const lines = new Set([...range.getClientRects()].map((q) => Math.round(q.top))).size
    if (e.closest('button, .mantine-Badge-root') && !e.closest('td') && lines > 1 && e.children.length === 0) found.push(`wraps in a button or badge: ${name(e)}`)
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) found.push('the page scrolls sideways')
  return [...new Set(found)]
}

const findings: string[] = []
const note = (s: string) => {
  findings.push(s)
  console.log(s)
}

const app = await electron.launch({ args: ['.'], env: { ...process.env, CLINIC_DEV_DB: DB, CLINIC_BACKGROUND: '1', ELECTRON_RENDERER_URL: '' } })
const page: Page = await app.firstWindow()
page.setDefaultTimeout(8000)
page.on('pageerror', (e) => note(`PAGE ERROR ${e.message}`))

async function signIn(username: string): Promise<void> {
  await page.getByLabel('User name').fill(username)
  await page.getByLabel(/^Password/).fill(`${username}-dev-1`)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByLabel('Account menu').waitFor({ timeout: 20000 })
}
const go = async (hash: string) => {
  await page.evaluate((h) => void (location.hash = h), hash)
  await page.waitForTimeout(350)
}
async function look(label: string): Promise<void> {
  const problems = await page.evaluate(cutOff)
  await page.screenshot({ path: `${OUT}/${label}.png`, fullPage: true })
  for (const p of problems) note(`[${label}] ${p}`)
}
async function step(label: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn()
  } catch (e) {
    note(`[${label}] COULD NOT RUN: ${String(e).split('\n')[0]}`)
  }
}

// tsx names functions with a helper that the page doesn't have.
await page.addInitScript('globalThis.__name = (f) => f')
await page.evaluate('globalThis.__name = (f) => f')
// Windows scrollbars take up room; a Mac's don't.
await page.addStyleTag({ content: '::-webkit-scrollbar { width: 17px; height: 17px } ::-webkit-scrollbar-thumb { background: #aaa }' })

// 1366×768 at 100%, and the same screen with Windows text scaling at 125% (the app's narrowest is 1024).
const SIZES = [
  ['wide', 1366, 768],
  ['narrow', 1024, 640]
] as const
const farDay = addDays(today, 300)
const screens: Array<[string, string]> = [
  ['today', '#/'],
  ['patients', '#/patients?q=a'],
  ['patients-none', '#/patients?q=zzzz'],
  ['patient', `#/patients/${patients[0].id}`],
  ['patient-short', `#/patients/${patients[5].id}`],
  ['calendar-day', `#/calendar?date=${today}`],
  ['calendar-week', `#/calendar?date=${today}&view=week`],
  ['calendar-empty', `#/calendar?date=${farDay}`],
  ['book', `#/calendar/new?patient=${patients[0].id}`],
  ['visit', `#/appointments/${visits[0]}`],
  ['visit-cancelled', `#/appointments/${visits[4]}`],
  ['billing', '#/billing'],
  ['invoice', `#/billing/${longBill.id}`],
  ['invoice-part-paid', `#/billing/${billed.id}`],
  ['closing', '#/reports']
]
for (const who of ['manager', 'admin']) {
  await signIn(who)
  for (const [size, width, height] of SIZES) {
    await page.setViewportSize({ width, height })
    if (who === 'admin') screens.splice(0, screens.length, ['services', '#/services'], ['staff', '#/staff'], ['settings', '#/settings'])
    for (const [label, hash] of screens) await step(`${size}-${label}`, async () => (await go(hash), look(`${size}-${label}`)))
    if (who === 'admin') continue
    await step(`${size}-bill`, async () => {
      await go('#/')
      await page.getByRole('row', { name: /Venkata/ }).getByRole('button', { name: 'Bill' }).click()
      await page.waitForTimeout(300)
      await look(`${size}-bill`)
      await page.keyboard.press('Escape')
    })
    await step(`${size}-invoices`, async () => {
      await go('#/billing')
      await page.getByRole('tab', { name: 'Invoices' }).click()
      await look(`${size}-invoices`)
    })
    await step(`${size}-search`, async () => {
      await page.getByRole('textbox', { name: 'Find a patient' }).fill('venkata')
      await page.waitForTimeout(500)
      await look(`${size}-search`)
      await page.getByRole('textbox', { name: 'Find a patient' }).fill('')
    })
    await step(`${size}-top-menu`, async () => {
      await page.getByLabel('Account menu').click()
      await page.getByText('Across the top').click()
      await go('#/')
      await look(`${size}-top-menu`)
      await page.getByLabel('Account menu').click()
      await page.getByText('On the left').click()
    })
  }

  if (who === 'manager') {
    // Jumps: every answer takes 400 ms, as on a slow PC, and positions are watched on every frame.
    await page.setViewportSize({ width: 1366, height: 768 })
    await app.evaluate(({ ipcMain }) => {
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, (...a: unknown[]) => unknown> })._invokeHandlers
      for (const [k, h] of handlers) handlers.set(k, async (...a) => (await new Promise((r) => setTimeout(r, 400)), h(...a)))
    })
    const jumps = async (label: string, start: string, act: () => Promise<unknown>) =>
      step(label, async () => {
        await go('#/patients')
        await go(start)
        await page.waitForTimeout(1300)
        await page.evaluate(() => {
          const w = window as unknown as { __seen: Record<string, Set<string>>; __on: boolean; __blank: number; __t: number }
          Object.assign(w, { __seen: {}, __on: true, __blank: 0, __t: performance.now() })
          const tick = () => {
            if (!w.__on) return
            const main = document.querySelector('main')!
            const bits = [...main.querySelectorAll('h1, h2, th, [role=tab], button, input')].filter((e) => !e.closest('td'))
            const now = performance.now()
            if (!bits.length) w.__blank += now - w.__t
            w.__t = now
            for (const e of bits) {
              const key = `${e.tagName.toLowerCase()} ${(e.getAttribute('aria-label') ?? e.textContent ?? '').replace(/\d+/g, '#').slice(0, 30)}`
              const r = e.getBoundingClientRect()
              if (r.width) (w.__seen[key] ??= new Set()).add(`${Math.round(r.x)},${Math.round(r.y + scrollY)}`)
            }
            requestAnimationFrame(tick)
          }
          tick()
        })
        await act()
        await page.waitForTimeout(1500)
        const r = await page.evaluate(() => {
          const w = window as unknown as { __seen: Record<string, Set<string>>; __on: boolean; __blank: number }
          w.__on = false
          return { blank: Math.round(w.__blank), moved: Object.entries(w.__seen).filter(([, s]) => s.size > 1).map(([k, s]) => `${k}: ${[...s].slice(0, 4).join(' → ')}`) }
        })
        note(`[jump: ${label}] blank for ${r.blank} ms; ${r.moved.length} moved${r.moved.length ? `\n    ${r.moved.slice(0, 8).join('\n    ')}` : ''}`)
      })
    await jumps('today: switch tab', '#/', () => page.getByRole('tab', { name: /^Completed/ }).click())
    await jumps('today: check in', '#/', () => page.getByRole('row', { name: /D'Souza/ }).getByRole('button', { name: 'Check in' }).click())
    await jumps('appointments: next day', `#/calendar?date=${today}`, () => page.getByLabel('Next day').click())
    await jumps('appointments: next week', `#/calendar?date=${today}&view=week`, () => page.getByLabel('Next week').click())
    await jumps('billing: switch tab', '#/billing', () => page.getByRole('tab', { name: 'Invoices' }).click())
    await jumps('patients: search', '#/patients', () => page.getByLabel('Search patients').fill('sharma'))
    await jumps('closing report: yesterday', '#/reports', () => page.evaluate((d) => void (location.hash = `#/reports?from=${d}`), addDays(today, -1)))
    await jumps('today: open a dialog', '#/', () => page.getByRole('row', { name: /Venkata/ }).getByRole('button', { name: 'Bill' }).click())
    await page.keyboard.press('Escape')
    await jumps('open Today', '#/billing', () => go('#/'))
    await jumps('open Billing', '#/', () => go('#/billing'))
    await jumps('open Appointments', '#/', () => go('#/calendar'))
    await jumps('open a visit', '#/', () => go(`#/appointments/${visits[1]}`))
    await page.getByLabel('Account menu').click()
    await page.getByText('Sign out').click()
    await page.getByLabel('User name').waitFor()
  }
}
await app.close()
writeFileSync(`${OUT}/report.txt`, findings.join('\n') + '\n')
