import ExcelJS from "exceljs";
import { AppError } from "../../../middleware/app-error";

export async function readContactWorkbook(
  buffer: Buffer,
): Promise<{ header: string[]; rows: string[][] }> {
  if (buffer.length > 1024 * 1024)
    throw new AppError("Maximum file size is 1 MB", 422);
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(
      buffer as Parameters<typeof workbook.xlsx.load>[0],
    );
  } catch {
    throw new AppError("Invalid XLSX workbook", 422);
  }
  const sheet = workbook.worksheets[0];
  if (
    !sheet ||
    sheet.rowCount < 2 ||
    sheet.rowCount > 2001 ||
    sheet.columnCount > 50
  )
    throw new AppError("Expected 1–2000 data rows and at most 50 columns", 422);
  const rows: string[][] = [];
  for (let n = 1; n <= sheet.rowCount; n++) {
    const row = sheet.getRow(n);
    const values = Array.from({ length: sheet.columnCount }, (_, i) => {
      const cell = row.getCell(i + 1);
      if (cell.type === ExcelJS.ValueType.Formula)
        throw new AppError("Formula cells are not supported", 422);
      const value = cell.text.trim();
      if (value.length > 500)
        throw new AppError("Cell exceeds 500 characters", 422);
      return value;
    });
    rows.push(values);
  }
  const header = rows.shift()!;
  if (!header.some(Boolean) || !rows.some((r) => r.some(Boolean)))
    throw new AppError("Empty workbook", 422);
  return { header, rows };
}
