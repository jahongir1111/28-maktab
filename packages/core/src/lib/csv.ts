/**
 * One CSV cell for a spreadsheet (";"-separated, as Excel opens it in Uzbek and Russian locales). A cell that
 * starts like a formula (=, +, -, @, tab, CR) is written as text, never run by Excel or LibreOffice — names and
 * class labels come from files and forms other people filled in (CSV injection: «=HYPERLINK(…)» would otherwise
 * send the neighbouring cells, passwords included, wherever it points).
 */
export function csvCell(v: string | number | null | undefined): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
