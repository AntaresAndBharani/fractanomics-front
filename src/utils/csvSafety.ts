// Shared spreadsheet formula-injection (CWE-1236) guard for every CSV exporter.
//
// Excel, LibreOffice Calc, and Google Sheets evaluate a cell as a formula when
// its text begins with `=`, `+`, `-`, or `@` (and tab / carriage return can be
// used to smuggle those triggers past naive checks). Exported cells can contain
// third-party strings (instrument names from upstream market-data search,
// backend-provided labels, or watchlist names synced via a shared portfolio
// key), so any such cell is neutralized by prefixing a single quote.
//
// Plain signed numeric literals such as "-12.5", "+3", "-1.2e-4", or "-4.25%"
// are left untouched so negative returns / PnL values stay numeric in
// spreadsheets; they cannot carry a formula payload.

const FORMULA_TRIGGER_RE = /^[=+\-@\t\r]/;
const PLAIN_SIGNED_NUMBER_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?%?$/;

export function neutralizeCsvFormula(text: string): string {
  if (!text || !FORMULA_TRIGGER_RE.test(text)) {
    return text;
  }
  if (PLAIN_SIGNED_NUMBER_RE.test(text)) {
    return text;
  }
  return `'${text}`;
}
