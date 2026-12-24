/**
 * Development-only settings. The dev database holds synthetic patients only and is
 * encrypted with this fixed, public key so developers can open it. Also used by
 * the test copy sent out for trying (electron-builder.test.yml), never by the clinic's real app.
 */
export const DEV_DB_KEY = 'DEVK-EY00-0000-0000-0000-0000-0000-0000'
export const DEV_DB_RELATIVE_PATH = 'dev-data/clinic-dev.db'
