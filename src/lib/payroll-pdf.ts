import type { PayrollSummary } from "@/lib/payroll";

type ReportRow = { username: string; name: string; role: string; summary: PayrollSummary };

const clean = (value: string) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[–—]/g, "-").replace(/·/g, "-").replace(/[^\x20-\x7E]/g, " ").replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
const money = (value: number) => `${value < 0 ? "-" : ""}Rp ${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(Math.abs(value || 0))}`;
const periodName = (month: string) => new Date(`${month}-01T12:00:00`).toLocaleDateString("id-ID", { month: "long", year: "numeric", timeZone: "Asia/Jakarta" });

type Page = { width: number; height: number; content: string[] };
const text = (page: Page, value: string | number, x: number, top: number, size = 10, bold = false, align: "left" | "right" = "left") => {
  const safe = clean(String(value));
  const approxWidth = safe.length * size * 0.51;
  const drawX = align === "right" ? x - approxWidth : x;
  page.content.push(`BT /${bold ? "F2" : "F1"} ${size} Tf 1 0 0 1 ${drawX.toFixed(2)} ${(page.height - top - size).toFixed(2)} Tm (${safe}) Tj ET`);
};
const line = (page: Page, x1: number, top1: number, x2: number, top2: number, gray = 0.82) => {
  page.content.push(`${gray} G 0.6 w ${x1} ${(page.height - top1).toFixed(2)} m ${x2} ${(page.height - top2).toFixed(2)} l S 0 G`);
};
const addBrand = (page: Page, title: string, subtitle: string) => {
  text(page, "GSI ABZEN", 34, 28, 11, true);
  text(page, title, 34, 54, 21, true);
  text(page, subtitle, 34, 82, 10);
  line(page, 34, 105, page.width - 34, 105, 0.65);
};

function pdfBlob(pages: Page[]): Blob {
  const objects: string[] = [];
  const addObject = (value: string) => { objects.push(value); return objects.length; };
  const catalogId = addObject("");
  const pagesId = addObject("");
  const regularFontId = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const boldFontId = addObject("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const pageIds: number[] = [];
  for (const page of pages) {
    const stream = page.content.join("\n") + "\n";
    const contentId = addObject(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
    const pageId = addObject(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${page.width} ${page.height}] /Resources << /Font << /F1 ${regularFontId} 0 R /F2 ${boldFontId} 0 R >> >> /Contents ${contentId} 0 R >>`);
    pageIds.push(pageId);
  }
  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(" ")}] /Count ${pageIds.length} >>`;
  let document = "%PDF-1.4\n%PDFGEN\n";
  const offsets = [0];
  objects.forEach((object, index) => { offsets.push(document.length); document += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xrefOffset = document.length;
  document += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) document += `${String(offset).padStart(10, "0")} 00000 n \n`;
  document += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return new Blob([new TextEncoder().encode(document)], { type: "application/pdf" });
}

export function createPayrollReportPdf(month: string, rows: ReportRow[]): Blob {
  const summary = rows.reduce((total, row) => ({
    days: total.days + row.summary.attendanceDays,
    base: total.base + row.summary.basePay,
    overtime: total.overtime + row.summary.overtimePay,
    incentive: total.incentive + row.summary.holidayIncentive,
    bonus: total.bonus + row.summary.bonus,
    adjustment: total.adjustment + row.summary.adjustment,
    total: total.total + row.summary.total,
  }), { days: 0, base: 0, overtime: 0, incentive: 0, bonus: 0, adjustment: 0, total: 0 });
  const columns = [34, 184, 226, 316, 406, 516, 586, 686, 808];
  const headers = ["Karyawan", "Hari", "Upah harian", "Lembur", "Insentif libur", "Bonus", "Adjustment", "Total gaji"];
  const chunks: ReportRow[][] = [];
  for (let i = 0; i < rows.length; i += 22) chunks.push(rows.slice(i, i + 22));
  if (!chunks.length) chunks.push([]);
  const pages = chunks.map((chunk, pageIndex) => {
    const page: Page = { width: 842, height: 595, content: [] };
    addBrand(page, "Rekapitulasi Gaji Bulanan", `Periode ${periodName(month)}  |  Dibuat ${new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta", dateStyle: "long", timeStyle: "short" })} WIB`);
    text(page, `Karyawan ${rows.length}`, 34, 121, 9, true);
    text(page, `Hari hadir ${summary.days}`, 175, 121, 9, true);
    text(page, `Total payroll ${money(summary.total)}`, 810, 121, 12, true, "right");
    const headerY = 155;
    line(page, 34, headerY - 5, 808, headerY - 5, 0.35);
    headers.forEach((header, i) => text(page, header, columns[i] + 3, headerY, 7.5, true));
    line(page, 34, headerY + 14, 808, headerY + 14, 0.55);
    chunk.forEach((row, index) => {
      const y = headerY + 21 + index * 16;
      const values = [`${row.name} (@${row.username})`, String(row.summary.attendanceDays), money(row.summary.basePay), money(row.summary.overtimePay), money(row.summary.holidayIncentive), money(row.summary.bonus), money(row.summary.adjustment), money(row.summary.total)];
      values.forEach((value, i) => text(page, value, i === 0 ? columns[0] + 3 : columns[i + 1] - 4, y, 7.4, i === 7, i === 0 ? "left" : "right"));
      if (index % 2 === 1) line(page, 34, y + 13, 808, y + 13, 0.92);
    });
    const totalsY = headerY + 25 + chunk.length * 16;
    line(page, 34, totalsY - 2, 808, totalsY - 2, 0.4);
    const totals = ["TOTAL", String(summary.days), money(summary.base), money(summary.overtime), money(summary.incentive), money(summary.bonus), money(summary.adjustment), money(summary.total)];
    totals.forEach((value, i) => text(page, value, i === 0 ? columns[0] + 3 : columns[i + 1] - 4, totalsY + 3, 7.4, true, i === 0 ? "left" : "right"));
    text(page, "Dokumen internal - angka merupakan rekap dari absensi dan komponen payroll yang tersimpan.", 34, 566, 8);
    text(page, `Halaman ${pageIndex + 1} / ${chunks.length}`, 808, 566, 8, false, "right");
    return page;
  });
  return pdfBlob(pages);
}

export function createPayrollSlipPdf(input: {
  month: string;
  name: string;
  username: string;
  role: string;
  summary: PayrollSummary;
  adjustmentNote?: string;
}): Blob {
  const page: Page = { width: 595, height: 842, content: [] };
  addBrand(page, "Slip Gaji", `Periode ${periodName(input.month)}`);
  text(page, input.name, 36, 128, 17, true);
  text(page, `${input.role}  |  @${input.username}`, 36, 154, 10);
  const summary = input.summary;
  text(page, `Kehadiran selesai: ${summary.attendanceDays} hari`, 36, 180, 10);
  text(page, `Tarif harian ${money(summary.dailyRate)} (gaji pokok / 26)   |   Tarif lembur ${money(summary.hourlyRate)}/jam (gaji pokok / 173)`, 36, 198, 8.5);
  line(page, 36, 214, 559, 214, 0.65);
  text(page, "KOMPONEN PENGHASILAN", 36, 232, 9, true);
  // Each row is printed at the rate a reader can multiply out by hand, and the
  // residual against the precise calculation is disclosed as its own line, so the
  // column adds up exactly to TOTAL GAJI while a full month still pays gaji pokok.
  const components: [string, number][] = [
    [`Upah harian (${summary.attendanceDays} x ${money(summary.dailyRate)})`, summary.basePayAtShownRate],
    [`Lembur (${summary.overtimeHours.toFixed(1)} jam x ${money(summary.hourlyRate)})`, summary.overtimePayAtShownRate],
    ["Insentif Minggu / hari libur", summary.holidayIncentive],
    ["Bonus", summary.bonus],
    ["Adjustment", summary.adjustment],
  ];
  if (summary.roundingAdjustment) {
    components.push([
      `Pembulatan tarif (${summary.roundingAdjustment > 0 ? "+" : ""}${summary.roundingAdjustment})`,
      summary.roundingAdjustment,
    ]);
  }
  let cursorY = 262;
  components.forEach(([label, amount], i) => {
    text(page, label, 38, cursorY, 10, i === 0);
    text(page, money(amount), 557, cursorY, 10, true, "right");
    line(page, 36, cursorY + 21, 559, cursorY + 21, 0.9);
    cursorY += 31;
  });
  if (input.adjustmentNote) {
    text(page, "Catatan adjustment:", 38, cursorY + 10, 9, true);
    const note = clean(input.adjustmentNote).slice(0, 344);
    for (let i = 0; i < note.length; i += 86) text(page, note.slice(i, i + 86), 38, cursorY + 27 + Math.floor(i / 86) * 14, 9);
  }
  // Highlight band sitting behind the total row.
  page.content.push("0.91 0.97 0.95 rg 36 268 523 36 re f 0 0 0 rg");
  line(page, 36, 535, 559, 535, 0.55);
  text(page, "TOTAL GAJI", 38, 557, 11, true);
  text(page, money(summary.total), 557, 553, 18, true, "right");
  text(page, "Total adalah jumlah seluruh baris di atas. Pembulatan tarif adalah selisih antara tarif yang dibulatkan dengan perhitungan presisi, dan sudah termasuk dalam total.", 36, 590, 8);
  text(page, "Dokumen ini dibuat otomatis berdasarkan data absensi dan pengaturan payroll.", 36, 790, 8);
  text(page, "GSI ABZEN  |  Dokumen internal karyawan", 36, 808, 8);
  return pdfBlob([page]);
}
