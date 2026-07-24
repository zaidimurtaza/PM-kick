/**
 * Parses a single CSV row respecting quoted fields and escaped quotes.
 * @param {string} line - Raw CSV line
 * @returns {string[]} Cell values for the row
 */
function parseCsvRow(line: string): string[] {
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    const next = line[i + 1];

    if (char === '"') {
      if (inQuotes && next === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === "," && !inQuotes) {
      cells.push(current.trim());
      current = "";
      continue;
    }

    current += char;
  }

  cells.push(current.trim());
  return cells;
}

export interface CsvParseResult {
  headers: string[];
  rows: string[][];
  totalRows: number;
}

/**
 * Parses CSV text into headers and data rows for read-only table preview.
 * @param {string} text - Raw CSV file contents
 * @returns {CsvParseResult} Parsed table structure
 */
export function parseCsv(text: string): CsvParseResult {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(line => line.trim().length > 0);
  if (lines.length === 0) {
    return { headers: [], rows: [], totalRows: 0 };
  }

  const headers = parseCsvRow(lines[0]);
  const rows = lines.slice(1).map(parseCsvRow);
  return { headers, rows, totalRows: rows.length };
}
