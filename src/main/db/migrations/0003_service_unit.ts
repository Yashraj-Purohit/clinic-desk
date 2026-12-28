/** What the desk counts for a service priced per piece, e.g. "lesions". The count is the line's quantity. */
export const sql = /* sql */ `
ALTER TABLE services ADD COLUMN unit TEXT;
`
