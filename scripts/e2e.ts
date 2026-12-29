/**
 * Drives the real app window through Phase 1 flows and saves screenshots to out/e2e/.
 * Uses throwaway databases in dev-data/ with synthetic data only.
 *
 *   npm run e2e        # builds first
 */
import { _electron as electron, type ElectronApplication, type Page } from 'playwright-core'
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DEV_DB_KEY } from '../src/main/dev'
import { addDays, istDate } from '../src/shared/dates'

/** Optional: 'main' or 'backups', to run the two at the same time. Each has its own app profile. */
const part = process.argv[2]
const OUT = resolve('out/e2e', part ?? '')
mkdirSync(OUT, { recursive: true })
let step = 0
let failures = 0

async function launch(dbRelative: string): Promise<{ app: ElectronApplication; page: Page }> {
  const app = await electron.launch({
    args: ['.', `--user-data-dir=${resolve('out/e2e-profile', part ?? 'all')}`],
    env: { ...process.env, CLINIC_DEV_DB: dbRelative, CLINIC_BACKGROUND: '1', ELECTRON_RENDERER_URL: '' }
  })
  const page = await app.firstWindow()
  page.setDefaultTimeout(15000)
  await page.setViewportSize({ width: 1366, height: 820 })
  return { app, page }
}

async function shot(page: Page, name: string): Promise<void> {
  step++
  await page.waitForTimeout(250)
  await page.screenshot({ path: `${OUT}/${String(step).padStart(2, '0')}-${name}.png` })
}

async function check(label: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn()
    console.log(`  ✓ ${label}`)
  } catch (error) {
    failures++
    console.log(`  ✗ ${label}\n    ${String(error).split('\n')[0]}`)
  }
}

function freshDb(name: string): string {
  const rel = `dev-data/${name}`
  rmSync(rel.replace('.db', '-backups'), { recursive: true, force: true })
  for (const f of readdirSync('dev-data')) if (f.startsWith(`${name.replace('.db', '')}-before-restore-`)) rmSync(`dev-data/${f}`)
  for (const suffix of ['', '-wal', '-shm']) if (existsSync(rel + suffix)) rmSync(rel + suffix)
  return rel
}

// 1. First run on an empty database ----------------------------------------------------------
console.log('First-run setup')
if (part !== 'backups') {
  const { app, page } = await launch(freshDb('e2e-setup.db'))
  await check('setup screen appears', () => page.getByText('Welcome to Clinic Desk').waitFor())
  await page.getByLabel('Clinic name').fill('Sample Skin Clinic')
  await page.getByLabel('Your name').fill('Sample Admin')
  await page.getByLabel('User name').fill('admin')
  await page.getByLabel(/^Password(?! again)/).fill('admin-pass-1')
  await page.getByLabel('Password again').fill('admin-pass-1')
  await shot(page, 'setup-account')
  await page.getByRole('button', { name: 'Next' }).click()
  await check('recovery key is shown', () => page.getByText(DEV_DB_KEY.split('-').slice(0, 4).join(' ')).waitFor())
  await shot(page, 'setup-recovery-key')
  await page.getByLabel('Type the key from your paper copy').fill('wrong key')
  await page.getByRole('button', { name: 'Finish setup' }).click()
  await check('a wrong key is refused', () => page.getByText('doesn’t match the recovery key').waitFor())
  await page.getByLabel('Type the key from your paper copy').fill(DEV_DB_KEY.toLowerCase().replace(/-/g, ' '))
  await page.getByRole('button', { name: 'Finish setup' }).click()
  await check('Today board opens after setup', () => page.getByText(/Sample Skin Clinic/).waitFor())
  await shot(page, 'dashboard-after-setup')

  // Staff and roles
  await check('menu is on the left by default', () => page.getByRole('navigation').getByText('Daily closing').waitFor())
  await page.getByRole('navigation').getByText('Staff', { exact: true }).click()
  await page.getByRole('button', { name: 'Add staff' }).click()
  const staffDialog = page.getByRole('dialog')
  await staffDialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Sample Manager')
  await staffDialog.getByRole('textbox', { name: 'User name' }).fill('manager')
  await staffDialog.getByLabel(/First password/).fill('desk-pass-1')
  await staffDialog.getByRole('button', { name: 'Save' }).click()
  await check('reception user added', () => page.getByRole('cell', { name: 'manager', exact: true }).waitFor())
  await shot(page, 'staff')

  // Menu position: switch to the top, check the Admin menu there, switch back
  await page.getByLabel('Account menu').click()
  await page.getByRole('menuitem', { name: 'Across the top' }).click()
  await page.getByRole('navigation').getByText('Admin').click()
  await check('top menu has Admin pages in a dropdown', () => page.getByRole('menuitem', { name: 'Services & prices' }).waitFor())
  await page.keyboard.press('Escape')
  await shot(page, 'menu-on-top')
  await page.getByLabel('Account menu').click()
  await page.getByRole('menuitem', { name: 'On the left' }).click()
  await check('back to the left menu', () => page.getByRole('navigation').getByText('Services & prices').waitFor())

  // Services and prices on an empty clinic
  await page.getByRole('navigation').getByText('Services & prices').click()
  await page.getByRole('button', { name: 'Add service' }).click()
  const svc = page.getByRole('dialog')
  await svc.getByLabel(/^Name/).fill('Sample facial')
  await svc.getByLabel(/^HSN/).fill('999722')
  await svc.getByLabel(/^Price/).fill('1500')
  await svc.getByLabel(/^GST/).fill('5')
  await shot(page, 'service-form')
  await svc.getByRole('button', { name: 'Save' }).click()
  await check('service added with its HSN/SAC number', () => page.getByRole('row', { name: /Sample facial.*999722/ }).waitFor())
  await page.getByRole('row', { name: /Face PRP/ }).getByRole('button', { name: 'Edit' }).click()
  await svc.getByLabel(/^Price/).fill('5000')
  await svc.getByRole('button', { name: 'Save' }).click()
  await check('changing a service’s price', () => page.getByRole('row', { name: /Face PRP Procedure 999722 18% ₹5,000.00/ }).waitFor())
  const laser = page.getByRole('row', { name: /Laser hair reduction 9 prices Procedure 999722 18%/ })
  const lip = page.getByRole('row', { name: 'Upper lip 999722 18% ₹1,500.00' })
  await laser.click()
  await check('clicking a service shows its types and prices', () => lip.waitFor())
  await shot(page, 'services-open')
  await laser.getByRole('button', { name: /Laser hair/ }).press('Enter')
  await check('and hides them again, from the keyboard', () => lip.waitFor({ state: 'detached' }))
  const peel = page.getByRole('row', { name: /Chemical peeling 10 prices Procedure Varies Varies/ })
  await peel.click()
  await check('an exempt type shows its own code and no GST', () => page.getByRole('row', { name: 'Acne 999312 None ₹3,000.00' }).waitFor())
  await shot(page, 'services-peel')
  await page.getByRole('row', { name: /Dermatological surgical procedure 13 prices/ }).click()
  await check('milia is under surgical procedures, not on its own', async () => {
    await page.getByRole('row', { name: 'Removal of milia (less than 10) 999312 None ₹3,000.00' }).waitFor()
    if (await page.getByText('RFC for Milia').count()) throw new Error('RFC for Milia is still listed')
  })
  await page.getByRole('row', { name: /more than 10\) 999312/ }).scrollIntoViewIfNeeded()
  await shot(page, 'services-milia')
  await check('rows repeated under a service with types are gone', async () => {
    if (await page.getByText(/^(Skin Peel for|RFC for (Moles|Warts|Skin Tags)|Hair PRP)/).count()) throw new Error('A repeated row is still listed')
  })
  await page.getByRole('row', { name: /CO2 Laser 9 prices Procedure Varies Varies/ }).click()
  await check('CO2 laser is one service with types', async () => {
    await page.getByRole('row', { name: 'Burn scars (medium) 999312 None ₹4,000.00' }).waitFor()
    await page.getByRole('row', { name: 'Pigmentation 999722 18% ₹8,000.00' }).waitFor()
    if (await page.getByText(/^CO2 Laser for/).count()) throw new Error('A separate CO2 laser row is still listed')
  })
  await page.getByRole('row', { name: /^Rejuvenation/ }).scrollIntoViewIfNeeded()
  await shot(page, 'services-scars')
  await laser.getByRole('button', { name: 'Edit' }).click()
  await check('laser areas can be edited', async () => {
    if ((await svc.getByLabel('Type or area 2', { exact: true }).inputValue()) !== 'Upper lip') throw new Error('Type or area 2 is not Upper lip')
  })
  await shot(page, 'laser-form')
  await page.keyboard.press('Escape')
  await shot(page, 'services')

  // Register a patient, then trip the duplicate check
  await page.getByRole('navigation').getByText('Patients', { exact: true }).click()
  await page.getByRole('button', { name: 'New patient' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox', { name: 'Full name' }).fill('Mrs. Priya Sharma')
  await dialog.getByText('Female', { exact: true }).click()
  await dialog.getByRole('textbox', { name: 'Date of birth' }).fill('1990-05-14')
  await dialog.getByRole('textbox', { name: 'Mobile number' }).fill('55000 12345')
  await dialog.getByLabel(/agrees to appointment messages/).check()
  await shot(page, 'patient-form')
  await dialog.getByRole('button', { name: 'Register patient' }).click()
  await check('patient registered with ID DC-000001', () => page.getByText('DC-000001').first().waitFor())
  await shot(page, 'patient-detail-new')

  await page.getByRole('navigation').getByText('Patients', { exact: true }).click()
  await page.getByRole('button', { name: 'New patient' }).click()
  await dialog.getByRole('textbox', { name: 'Full name' }).fill('Anika Sharma')
  await dialog.getByText('Female', { exact: true }).click()
  await dialog.getByText('Age only').click()
  await dialog.getByLabel('Age in years').fill('8')
  await dialog.getByRole('textbox', { name: 'Mobile number' }).fill('5500012345')
  await dialog.getByRole('button', { name: 'Register patient' }).click()
  await check('shared mobile triggers the duplicate check', () => page.getByText('This patient may already be registered').waitFor())
  await shot(page, 'patient-duplicate')
  await page.getByRole('button', { name: /different person/ }).click()
  await check('confirmed as a different person', () => page.getByText('DC-000002').first().waitFor())

  // Sign out and back in as reception
  await page.getByText('Sample Admin').click()
  await page.getByText('Sign out').click()
  await page.getByLabel('User name').fill('manager')
  await page.getByLabel(/^Password/).fill('wrong-pass')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await check('wrong password refused', () => page.getByText('Wrong user name or password').waitFor())
  await page.getByLabel(/^Password/).fill('desk-pass-1')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await check('reception signs in', () => page.getByText('Reception', { exact: true }).waitFor())
  await check('reception does not see Admin pages', async () => {
    if ((await page.getByRole('navigation').getByText('Staff', { exact: true }).count()) > 0) throw new Error('Admin pages visible')
  })
  await shot(page, 'reception-dashboard')
  await app.close()
}

// 2. The seeded synthetic database --------------------------------------------------------------
console.log('Seeded data')
if (part !== 'backups') {
  // Work on a copy so the bookings made here don't end up in the everyday dev database.
  const copy = freshDb('e2e-seeded.db')
  for (const suffix of ['', '-wal', '-shm']) if (existsSync(`dev-data/clinic-dev.db${suffix}`)) copyFileSync(`dev-data/clinic-dev.db${suffix}`, copy + suffix)
  const { app, page } = await launch(copy)
  await page.getByRole('button', { name: 'Sign in' }).waitFor({ timeout: 20000 })
  await page.getByLabel('User name').fill('manager')
  await page.getByLabel(/^Password/).fill('manager-dev-1')
  await shot(page, 'login')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await check('manager signs in to the seeded data', () => page.getByText('Sample Manager').waitFor({ timeout: 20000 }))
  await check('Today board lists today’s appointments', () => page.getByRole('row').nth(3).waitFor())
  await shot(page, 'today-board')
  await page.getByRole('tab', { name: /Completed/ }).click()
  await check('status tabs filter the list', async () => {
    const pills = await page.getByRole('row').locator('td:nth-child(4)').allInnerTexts()
    if (pills.some((t) => !/Completed/i.test(t))) throw new Error(`unexpected statuses: ${pills.join(', ')}`)
  })
  await page.getByLabel('Find a patient').fill('DC-000005')
  await check('top-bar search finds a patient', () => page.getByRole('option').first().waitFor())
  await shot(page, 'header-search')
  await page.getByRole('option').first().click()
  await check('opens the patient page', () => page.getByText('DC-000005').first().waitFor())
  await shot(page, 'patient-from-search')
  await page.getByRole('navigation').getByText('Patients', { exact: true }).click()
  await check('patient list loads', () => page.getByRole('row').nth(5).waitFor())
  await page.getByLabel('Search patients').fill('DC-000003')
  await check('search by patient ID', () => page.getByRole('row').nth(1).getByText('DC-000003').waitFor())
  await shot(page, 'patient-search')
  await page.keyboard.press('Enter')
  await check('patient detail shows visits', () => page.getByRole('heading', { name: 'Visits' }).waitFor())
  await shot(page, 'patient-detail-seeded')

  // Appointments: book from the patient page, reschedule, change services, cancel
  await page.getByRole('button', { name: 'Book visit' }).click()
  await check('booking opens with the patient filled in', () => page.getByText(/DC-000003 ·/).waitFor())
  const tomorrow = addDays(istDate(new Date()), 1)
  await page.evaluate((d) => (location.hash = `#/calendar/new?patient=3&date=${d}`), tomorrow)
  await page.getByRole('option', { name: /11:00 am/ }).click()
  await page.getByRole('button', { name: 'Add another service' }).click()
  await page.getByLabel('Service', { exact: true }).nth(1).click()
  await page.getByRole('option', { name: /Chemical peeling · from ₹1,000/ }).click()
  await page.getByRole('combobox', { name: 'Type or area' }).click()
  await shot(page, 'peel-types')
  await page.getByRole('option', { name: 'Acne · ₹3,000.00' }).click()
  await page.getByLabel('Discount type').nth(1).getByText('%').click()
  await page.getByLabel('Discount', { exact: true }).fill('25')
  await check('reception discount over 10% is flagged', () => page.getByText('Reception can give up to 10% off').waitFor())
  await page.getByLabel('Discount', { exact: true }).fill('10')
  await page.getByRole('button', { name: 'Add another service' }).click()
  await page.getByLabel('Service', { exact: true }).nth(2).click()
  await page.getByRole('option', { name: 'Other procedure…' }).click()
  await page.getByLabel('Name of the service').fill('Mole removal')
  await page.getByLabel('HSN/SAC number').fill('999312')
  await page.getByLabel('Price incl. GST').fill('1180')
  await page.getByLabel('GST', { exact: true }).fill('18')
  await page.getByRole('button', { name: 'Add another service' }).click()
  await page.getByLabel('Service', { exact: true }).nth(3).click()
  await page.getByRole('option', { name: /Laser hair reduction · from ₹1,500/ }).click()
  await check('booking waits for the laser area', () => page.getByText('Choose the type or area', { exact: true }).waitFor())
  await page.getByRole('combobox', { name: 'Type or area' }).nth(1).click()
  await shot(page, 'laser-areas')
  await page.getByRole('option', { name: 'Upper lip · ₹1,500.00' }).click()
  await page.getByRole('button', { name: 'Add another service' }).click()
  await page.getByLabel('Service', { exact: true }).nth(4).click()
  await page.getByRole('option', { name: /Laser toning · from ₹4,000/ }).click()
  await page.getByRole('combobox', { name: 'Type or area' }).nth(2).click()
  await shot(page, 'toning-types')
  await page.getByRole('option', { name: 'Nevus of Ota · ₹4,000.00' }).click()
  await page.getByRole('button', { name: 'Add another service' }).click()
  await page.getByLabel('Service', { exact: true }).nth(5).click()
  await page.getByRole('option', { name: /PRP GFC therapy · from ₹8,000/ }).click()
  await page.getByRole('combobox', { name: 'Type or area' }).nth(3).click()
  await shot(page, 'prp-types')
  await page.getByRole('option', { name: 'PRP Exosomes · ₹15,000.00' }).click()
  await page.getByRole('button', { name: 'Add another service' }).click()
  await page.getByLabel('Service', { exact: true }).nth(6).click()
  await page.getByRole('option', { name: /Dermatological surgical procedure · from ₹3,000/ }).click()
  await page.getByRole('combobox', { name: 'Type or area' }).nth(4).click()
  await shot(page, 'surgical-types')
  await page.getByRole('option', { name: 'Removal of warts · ₹3,000.00 each' }).click()
  await page.getByLabel('Number of warts').fill('3')
  await check('the number of warts multiplies the price', () => page.getByText('₹9,000.00', { exact: true }).waitFor())
  await page.getByRole('button', { name: 'Add another service' }).click()
  await page.getByLabel('Service', { exact: true }).nth(7).click()
  await page.getByRole('option', { name: /^Excimer for Vitiligo.* · ₹1,000.00 each/ }).click()
  await page.getByLabel('Number of patches').fill('7')
  await check('the number of patches multiplies the price', () => page.getByText('₹7,000.00', { exact: true }).waitFor())
  await shot(page, 'patches')
  await page.getByLabel('Remarks').fill('Synthetic test booking')
  await check('booking form shows a listed service’s HSN/SAC number', () => page.getByText('HSN/SAC 999722').first().waitFor())
  await shot(page, 'book-appointment')
  await page.getByRole('button', { name: 'Book appointment' }).click()
  const outcome = await Promise.race([
    page.getByText('Already booked that day').waitFor().then(() => 'same-day'),
    page.getByText('Appointment booked.').waitFor().then(() => 'booked')
  ])
  if (outcome === 'same-day') {
    await page.getByRole('button', { name: 'Book a second visit' }).click()
  }
  await check('appointment booked', () => page.getByText('Appointment booked.').waitFor())
  await check('the visit lists the warts', () => page.getByRole('row', { name: /Removal of warts.* 3 ₹3,000.00 .*₹9,000.00/ }).waitFor())
  await check('the visit names the PRP type', () => page.getByText('PRP GFC therapy – PRP Exosomes').first().waitFor())
  await check('the visit names the toning type', () => page.getByText('Laser toning – Nevus of Ota').first().waitFor())
  await check('the visit names the laser area', () => page.getByText('Laser hair reduction – Upper lip').first().waitFor())
  await check('“Other” keeps its typed details', async () => {
    await page.getByText('Mole removal').waitFor()
    await page.getByRole('row', { name: /Mole removal HSN\/SAC 999312/ }).waitFor()
    await page.getByText('₹180.00 (18%)').waitFor()
  })
  await shot(page, 'appointment-detail')
  const visitUrl = page.url()
  await page.getByRole('button', { name: 'Back to appointments' }).click()
  await check('Back returns to that day’s appointments', () => page.waitForURL(/#\/calendar\?date=\d{4}-\d\d-\d\d$/))
  await page.goto(visitUrl)
  await page.getByRole('button', { name: 'Check in' }).click()
  await check('can’t check in a visit on a later day', () => page.getByText(/later day/).waitFor())

  await page.getByRole('button', { name: 'Reschedule' }).click()
  await page.getByRole('dialog').getByRole('option', { name: /12:30 pm/ }).click()
  await page.getByRole('button', { name: 'Move appointment' }).click()
  await check('rescheduled', () => page.getByText(/Moved to .*12:30 pm/).waitFor())

  await page.getByRole('button', { name: 'Change services' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove service' }).nth(1).click()
  await page.getByRole('button', { name: 'Save services' }).click()
  await check('services changed', () => page.getByText('Services updated.').waitFor())

  await page.getByRole('button', { name: 'Cancel appointment' }).click()
  await page.getByRole('dialog').getByLabel(/Reason/).click()
  await page.getByRole('option', { name: 'Patient asked to cancel' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel appointment' }).click()
  await check('cancelled with a reason', () => page.getByText(/Cancelled .*Patient asked to cancel/).waitFor())
  await shot(page, 'appointment-cancelled')

  // Calendar views
  await page.getByRole('navigation').getByText('Appointments', { exact: true }).click()
  await check('calendar day view lists appointments', () => page.getByRole('row').nth(3).waitFor())
  await shot(page, 'calendar-day')
  await page.getByLabel('View').getByText('Week').click()
  await check('week view shows seven days', () => page.getByRole('button', { name: /^Open .* 2026|^Open .* 2027/ }).nth(6).waitFor())
  await shot(page, 'calendar-week')

  // Today board quick actions
  await page.getByRole('navigation').getByText('Today', { exact: true }).click()
  const firstCheckIn = page.getByRole('button', { name: 'Check in' }).first()
  if (await firstCheckIn.waitFor({ timeout: 8000 }).then(() => true, () => false)) {
    await firstCheckIn.click()
    await page.getByRole('tab', { name: /In clinic/ }).click()
    await check('quick check-in from Today', () => page.getByRole('button', { name: 'Mark completed' }).first().waitFor())
    await page.getByRole('button', { name: 'Mark completed' }).first().click()
    await page.getByRole('tab', { name: /^Completed/ }).click()
    await check('quick complete from Today', () => page.getByRole('row').nth(1).getByText('Completed').waitFor())
    await check('a completed visit can be billed from Today', async () => {
      await page.getByRole('row').nth(1).getByRole('button', { name: 'Bill' }).click()
      await page.getByRole('dialog').getByText(/^Bill /).waitFor()
      await page.getByRole('dialog').getByRole('button', { name: 'Close' }).last().click()
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
    })
    await shot(page, 'today-after-quick-actions')
  }

  // Billing a patient who hasn't been checked in
  await page.getByRole('navigation').getByText('Today', { exact: true }).click()
  await page.getByRole('tab', { name: /Yet to arrive/ }).click()
  const waiting = page.getByRole('row').nth(1)
  if (await waiting.getByRole('button', { name: 'Bill' }).waitFor({ timeout: 5000 }).then(() => true, () => false)) {
    await waiting.getByRole('button', { name: 'Bill' }).click()
    await check('billing says it checks the patient in', () => page.getByText('This also checks the patient in.').waitFor())
    await page.getByRole('button', { name: 'Make invoice' }).click()
    await page.getByRole('button', { name: 'Open visit' }).click()
    await check('a billed patient is checked in', () => page.getByRole('main').getByText('Checked in', { exact: true }).waitFor())
    await check('a billed visit can’t be cancelled, only completed', async () => {
      await page.getByRole('button', { name: 'Mark completed' }).waitFor()
      if (await page.getByRole('button', { name: /Cancel appointment|Undo/ }).count()) throw new Error('cancel or undo is offered')
    })
    await shot(page, 'visit-billed-early')
    await page.getByRole('navigation').getByText('Today', { exact: true }).click()
    await page.getByRole('row').nth(1).waitFor()
    await shot(page, 'today-billed-early')
  }

  // Billing: part payment by reception, then refund and cancel by the administrator
  await page.getByRole('navigation').getByText('Billing', { exact: true }).click()
  await check('visits to bill show the price breakdown', async () => {
    for (const name of ['Base price', 'Discount', 'After discount', 'GST', 'Total']) await page.getByRole('columnheader', { name, exact: true }).waitFor()
  })
  await shot(page, 'billing')
  await page.getByRole('button', { name: 'Bill', exact: true }).first().click()
  await shot(page, 'bill-dialog')
  await page.getByRole('dialog').getByLabel('Amount received').fill('100')
  await page.getByRole('button', { name: 'Make invoice' }).click()
  await check('invoice made with a part payment', () => page.getByTestId('invoice').getByText('Balance :').waitFor())
  await check('reception can’t refund', async () => {
    if ((await page.getByRole('button', { name: 'Refund' }).count()) > 0) throw new Error('Refund button visible')
  })
  await page.getByRole('button', { name: 'Take payment' }).click()
  await page.getByRole('dialog').getByText('UPI', { exact: true }).click()
  await page.getByRole('button', { name: 'Save payment' }).click()
  await check('balance paid', () => page.getByText('Paid', { exact: true }).waitFor())
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await shot(page, 'invoice')
  const pdf = await app.evaluate(async ({ BrowserWindow }) =>
    (await BrowserWindow.getAllWindows()[0].webContents.printToPDF({ pageSize: 'A5', preferCSSPageSize: false, landscape: true, printBackground: true })).toString('base64')
  )
  writeFileSync(`${OUT}/invoice.pdf`, Buffer.from(pdf, 'base64'))
  await check('invoice prints on one A5 page', async () => {
    if (!/\/Count 1\b/.test(Buffer.from(pdf, 'base64').toString('latin1'))) throw new Error('More than one page')
  })
  const invoiceUrl = await page.evaluate(() => location.hash)

  // Daily closing: today, then a range, saved both ways (the save dialog is answered by the test)
  await page.getByRole('navigation').getByText('Daily closing').click()
  await check('today’s closing report opens', () => page.getByText('Money received this day').waitFor())
  await shot(page, 'closing-today')
  const today = istDate(new Date())
  await page.evaluate((h) => (location.hash = h), `#/reports?from=${addDays(today, -2)}&to=${today}`)
  await check('closing report covers a range', () => page.getByText('Money received on these dates').waitFor())
  await shot(page, 'closing-range')
  for (const [button, ext] of [['Save for Excel', 'csv'], ['Save PDF', 'pdf']] as const) {
    const file = `${OUT}/closing.${ext}`
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = (async () => ({ canceled: false, filePath })) as unknown as typeof dialog.showSaveDialog
    }, file)
    await page.getByRole('button', { name: button }).click()
    await check(`${button} writes the file`, async () => {
      await page.getByText('Saved. The file').waitFor()
      if (!existsSync(file)) throw new Error('No file')
    })
  }

  await page.getByLabel('Account menu').click()
  await page.getByRole('menuitem', { name: 'Sign out' }).click()
  await page.getByLabel('User name').fill('admin')
  await page.getByLabel(/^Password/).fill('admin-dev-1')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByText('Sample Admin').waitFor({ timeout: 20000 })
  await page.evaluate((h) => (location.hash = h), invoiceUrl)
  await page.getByRole('button', { name: 'Refund' }).click()
  await page.getByRole('dialog').getByLabel('Reason').fill('Test refund')
  await page.getByRole('button', { name: 'Record refund' }).click()
  await page.getByRole('button', { name: 'Cancel invoice' }).click()
  await page.getByRole('dialog').getByLabel('Reason').fill('Billed by mistake')
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel invoice' }).click()
  await check('refunded and cancelled by the administrator', () => page.getByText('CANCELLED: Billed by mistake').waitFor())

  await page.getByRole('navigation').getByText('Settings', { exact: true }).click()
  await page.getByLabel('GSTIN').fill('123')
  await page.getByRole('button', { name: 'Save' }).click()
  await check('a wrong GSTIN is refused', () => page.getByText(/Check the GSTIN/).waitFor())
  await page.getByLabel('GSTIN').fill('36AAAAA0000A1Z5')
  await page.getByRole('button', { name: 'Save' }).click()
  await check('clinic details saved', () => page.getByText('Saved.').waitFor())
  await shot(page, 'settings')
  await app.close()
}

// 4. Backups: a USB drive, a real restore, a new PC and damaged data ------------------------------
console.log('Backups')
if (part !== 'main') {
  const DB = freshDb('e2e-backup.db')
  const usb = resolve(OUT, 'usb')
  rmSync(usb, { recursive: true, force: true })
  mkdirSync(usb, { recursive: true })
  const pickPath = (app: ElectronApplication, path: string) =>
    app.evaluate(({ dialog }, p) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [p] })) as unknown as typeof dialog.showOpenDialog
    }, path)
  const signIn = async (page: Page) => {
    await page.getByLabel('User name').fill('admin')
    await page.getByLabel(/^Password/).fill('admin-pass-1')
    await page.getByRole('button', { name: 'Sign in' }).click()
  }
  const addPatient = async (page: Page, name: string, mobile: string) => {
    await page.evaluate(
      async ([fullName, mobile]) => {
        const r = await (window as unknown as { clinic: { invoke(...a: unknown[]): Promise<{ ok: boolean; message?: string }> } }).clinic.invoke('patients:create', { fullName, gender: 'female', dob: null, age: 30, mobile, email: null, whatsappConsent: false, smsConsent: false }, true)
        if (!r.ok) throw new Error(r.message)
      },
      [name, mobile]
    )
  }
  let { app, page } = await launch(DB)
  await page.getByLabel('Clinic name').fill('Backup Clinic')
  await page.getByLabel('Your name').fill('Sample Admin')
  await page.getByLabel('User name').fill('admin')
  await page.getByLabel(/^Password(?! again)/).fill('admin-pass-1')
  await page.getByLabel('Password again').fill('admin-pass-1')
  await page.getByRole('button', { name: 'Next' }).click()
  await page.getByLabel('Type the key from your paper copy').fill(DEV_DB_KEY)
  await page.getByRole('button', { name: 'Finish setup' }).click()
  await check('the desk is told backups are only on this PC', () => page.getByText('Backups are only on this PC.').waitFor())
  await shot(page, 'backup-warning')
  await addPatient(page, 'Before Backup', '5000000001')
  await page.getByRole('navigation').getByText('Backups', { exact: true }).click()
  await page.getByText('Not set up.').waitFor()
  await pickPath(app, usb)
  await page.getByRole('button', { name: 'Choose the drive' }).click()
  await check('choosing the drive copies a backup to it', async () => {
    await page.getByText('Connected:').waitFor()
    if (readdirSync(resolve(usb, 'Clinic Desk Backups')).length !== 1) throw new Error('No backup on the drive')
  })
  await check('the warning is gone', async () => {
    if (await page.getByText('Backups are only on this PC.').count()) throw new Error('Still shown')
  })
  await shot(page, 'backups')
  const onDrive = resolve(usb, 'Clinic Desk Backups', readdirSync(resolve(usb, 'Clinic Desk Backups'))[0])
  await addPatient(page, 'After Backup', '5000000002')
  const closed = app.waitForEvent('close')
  await page.getByRole('row', { name: /This PC and backup drive/ }).getByRole('button', { name: 'Restore' }).click()
  await shot(page, 'restore-confirm')
  await page.getByRole('button', { name: 'Restore this backup' }).click()
  await check('restoring says it worked, then closes the app', async () => {
    await page.getByText('will open again by itself').waitFor()
    await closed
  })
  ;({ app, page } = await launch(DB))
  await signIn(page)
  await page.getByRole('navigation').getByText('Patients', { exact: true }).click()
  await check('the restored data is the backup’s', async () => {
    await page.getByText('Before Backup').waitFor()
    if (await page.getByText('After Backup').count()) throw new Error('A patient from after the backup is still there')
  })
  await page.getByRole('navigation').getByText('Backups', { exact: true }).click()
  await check('the data from before the restore can still be restored', () => page.getByRole('button', { name: 'Restore', exact: true }).nth(1).waitFor())
  await addPatient(page, 'Closing Time', '5000000003')
  const had = readdirSync('dev-data/e2e-backup-backups').length
  await app.close()
  await check('closing the app takes a backup, on the drive too', async () => {
    if (readdirSync('dev-data/e2e-backup-backups').length !== had + 1) throw new Error('No new backup')
    const newest = readdirSync('dev-data/e2e-backup-backups').sort().at(-1)!
    if (!existsSync(resolve(usb, 'Clinic Desk Backups', newest))) throw new Error('Not on the drive')
  })

  // Damaged data: the app offers to restore instead of refusing to open
  writeFileSync(DB, Buffer.alloc(50000, 7))
  ;({ app, page } = await launch(DB))
  await check('damaged data offers a restore', () => page.getByText('can’t open the clinic’s data').waitFor())
  await shot(page, 'cannot-open')
  const closed2 = app.waitForEvent('close')
  await page.getByRole('button', { name: 'Restore', exact: true }).first().click()
  await page.getByRole('button', { name: 'Restore this backup' }).click()
  await closed2
  ;({ app, page } = await launch(DB))
  await signIn(page)
  await page.getByRole('navigation').getByText('Patients', { exact: true }).click()
  await check('and everything up to closing time is back', () => page.getByText('Closing Time').waitFor())
  await app.close()

  // A new PC: restore from the drive before any account exists
  const NEW = freshDb('e2e-newpc.db')
  ;({ app, page } = await launch(NEW))
  await page.getByRole('button', { name: /Moving from another PC/ }).click()
  await pickPath(app, onDrive)
  await page.getByRole('button', { name: 'Choose a backup file' }).click()
  await shot(page, 'restore-new-pc')
  const closed3 = app.waitForEvent('close')
  await page.getByRole('button', { name: 'Restore this backup' }).click()
  await closed3
  ;({ app, page } = await launch(NEW))
  await signIn(page)
  await page.getByRole('navigation').getByText('Patients', { exact: true }).click()
  await check('a new PC opens with the clinic’s data', () => page.getByText('Before Backup').waitFor())
  await app.close()
}

console.log(failures ? `\n${failures} check(s) failed. Screenshots in ${OUT}` : `\nAll checks passed. Screenshots in ${OUT}`)
process.exit(failures ? 1 : 0)
