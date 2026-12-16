// Las descripciones de los campos que un cliente sin pantalla tiene que entender sin adivinar: salen
// en el OpenAPI y en el schema de cada tool de `/mcp` (SPEC-701 R6, O4 y O5). Van en inglés, como el
// OpenAPI.

export const MINOR_UNITS =
  "Integer amount in minor units (cents): USD 1,200.00 is 120000, USD 120,000.00 is 12000000.";

export const CURRENCY = "ISO 4217 currency code, e.g. USD or ARS.";

export const INSTANTE = "ISO 8601 instant in UTC, e.g. 2027-03-31T00:00:00Z.";

export const UNIDADES_DECLARADAS =
  "Number of units the building will have, as declared here. It is not a count of the units created later: without it, the project shows 0.";

export const FECHA_O_INSTANTE =
  "ISO 8601 calendar date (2027-03-31) or instant in UTC (2027-03-31T00:00:00Z). Free text is rejected.";
