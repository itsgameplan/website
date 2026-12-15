/**
 * CSV for the finance export. Text cells are quoted and guarded against spreadsheet formula injection: a cell that
 * would start a formula (= + - @, or a tab / carriage return, also after leading spaces) gets a leading apostrophe,
 * so Excel and Sheets show it as text instead of running it. Amounts are exact integers in minor units (no
 * formatting, no float), written bare so a spreadsheet reads them as numbers; they are only ever digits with an
 * optional minus sign, anything else goes through the text path.
 */
export function csvCell(value: unknown) {
  const text = String(value ?? "");
  const safe = /^[\s]*[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}

/** An amount in minor units: bare when it is a plain integer (so "-5" stays a number), else quoted and guarded like text. */
export function csvAmount(value: unknown) {
  const text = String(value ?? "");
  return /^-?\d+$/.test(text) ? text : csvCell(text);
}

export const FINANCE_CSV_TEXT = ["project_id", "title", "client_name", "status", "currency"] as const;
export const FINANCE_CSV_AMOUNTS = ["contract_minor", "collected_minor", "outstanding_minor", "due_minor", "overdue_minor", "mrr_minor"] as const;
export const FINANCE_CSV_COLUMNS = [...FINANCE_CSV_TEXT, ...FINANCE_CSV_AMOUNTS];
export const FINANCE_CSV_HEADER = FINANCE_CSV_COLUMNS.join(",");

/** One report row as a CSV line (no line break). */
export function financeCsvLine(row: Record<string, unknown>) {
  return [...FINANCE_CSV_TEXT.map((k) => (k === "project_id" ? csvAmount(row[k]) : csvCell(row[k]))), ...FINANCE_CSV_AMOUNTS.map((k) => csvAmount(row[k]))].join(",");
}
