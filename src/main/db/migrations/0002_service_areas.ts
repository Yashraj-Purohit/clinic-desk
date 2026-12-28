/** A service can be priced by body area: areas is JSON [{ name, pricePaise }], empty for a single price. */
export const sql = /* sql */ `
ALTER TABLE services ADD COLUMN areas TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(areas));
ALTER TABLE appointment_items ADD COLUMN area TEXT;
`
