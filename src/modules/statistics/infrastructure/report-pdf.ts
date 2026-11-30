import { PageSizes, PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import { brand } from "@/shared/config/brand";
import { formatBrl } from "@/shared/domain/money";
import { formatInteger, formatPercent } from "@/shared/ui/format";
import type { MonthlyReport, NpsRow, RankRow } from "../application/ports";
import { toWinAnsi } from "../domain/report-month";
import { growth, HOUR_BANDS, WEEKDAYS } from "../domain/statistics";

const MARGIN = 48;
const INK = rgb(0.05, 0.04, 0.15);
const MUTED = rgb(0.4, 0.42, 0.5);
const RULE = rgb(0.88, 0.9, 0.95);

/** The brand colour from the brand config (D34), as the 0..1 channels pdf-lib wants. */
function brandColor() {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => parseInt(brand.themeColor.slice(i, i + 2), 16) / 255);
  return rgb(r, g, b);
}

/** A cursor that writes top to bottom, opening a new A4 page when the next block does not fit. */
class Sheet {
  readonly doc: PDFDocument;
  readonly regular: PDFFont;
  readonly bold: PDFFont;
  page: PDFPage;
  y = 0;

  private constructor(doc: PDFDocument, regular: PDFFont, bold: PDFFont) {
    this.doc = doc;
    this.regular = regular;
    this.bold = bold;
    this.page = doc.addPage(PageSizes.A4);
    this.y = this.page.getHeight() - MARGIN;
  }

  static async create(): Promise<Sheet> {
    const doc = await PDFDocument.create();
    return new Sheet(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  }

  get width(): number {
    return this.page.getWidth() - MARGIN * 2;
  }

  /** Makes room for a block of `height`; a new page restarts at the top margin. */
  need(height: number): void {
    if (this.y - height >= MARGIN) return;
    this.page = this.doc.addPage(PageSizes.A4);
    this.y = this.page.getHeight() - MARGIN;
  }

  /** Text cut with an ellipsis so it never runs past `maxWidth`. */
  fit(text: string, size: number, maxWidth: number, font = this.regular): string {
    let line = toWinAnsi(text);
    if (font.widthOfTextAtSize(line, size) <= maxWidth) return line;
    while (line.length > 1 && font.widthOfTextAtSize(`${line}…`, size) > maxWidth) line = line.slice(0, -1);
    return `${line.trimEnd()}…`;
  }

  write(text: string, o: { x?: number; size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; maxWidth?: number } = {}): void {
    const size = o.size ?? 10;
    const font = o.bold ? this.bold : this.regular;
    const x = o.x ?? MARGIN;
    this.page.drawText(this.fit(text, size, o.maxWidth ?? this.width - (x - MARGIN), font), { x, y: this.y - size, size, font, color: o.color ?? INK });
  }

  /** A line of text, then the cursor moves down by its height plus `gap`. */
  line(text: string, o: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; gap?: number } = {}): void {
    const size = o.size ?? 10;
    this.need(size + (o.gap ?? 4));
    this.write(text, o);
    this.y -= size + (o.gap ?? 4);
  }

  heading(text: string): void {
    this.need(40);
    this.y -= 12;
    this.write(text, { size: 12, bold: true, color: brandColor() });
    this.y -= 18;
    this.page.drawLine({ start: { x: MARGIN, y: this.y + 6 }, end: { x: MARGIN + this.width, y: this.y + 6 }, thickness: 0.5, color: RULE });
  }

  /** "Label ........ value" on one row. */
  figure(label: string, value: string, note?: string): void {
    this.need(16);
    this.write(label, { size: 10, color: MUTED, maxWidth: this.width * 0.55 });
    this.write(value, { x: MARGIN + this.width * 0.58, size: 11, bold: true, maxWidth: this.width * 0.42 });
    this.y -= 15;
    if (note) this.line(note, { size: 8, color: MUTED, gap: 3 });
  }

  ranking(title: string, rows: readonly RankRow[]): void {
    this.heading(title);
    if (rows.length === 0) return this.line("Nenhum uso no período.", { color: MUTED });
    rows.forEach((r, i) => {
      this.need(15);
      this.write(`${i + 1}. ${r.name}${r.detail ? ` • ${r.detail}` : ""}`, { maxWidth: this.width * 0.8 });
      this.write(`${formatInteger(r.uses)} usos`, { x: MARGIN + this.width * 0.84, bold: true });
      this.y -= 15;
    });
  }

  bars(title: string, labels: readonly string[], values: readonly number[]): void {
    this.heading(title);
    const max = Math.max(1, ...values);
    const track = this.width * 0.55;
    labels.forEach((label, i) => {
      this.need(15);
      this.write(label, { color: MUTED, maxWidth: 80 });
      this.page.drawRectangle({ x: MARGIN + 90, y: this.y - 9, width: (values[i] ?? 0) > 0 ? Math.max(2, ((values[i] ?? 0) / max) * track) : 0, height: 8, color: brandColor() });
      this.write(formatInteger(values[i] ?? 0), { x: MARGIN + 90 + track + 8, bold: true });
      this.y -= 15;
    });
  }
}

function change(current: number, previous: number): string | undefined {
  const g = growth(current, previous);
  if (g === null) return "Sem mês anterior para comparar.";
  if (g === 0) return "Igual ao mês anterior.";
  return `${g > 0 ? "+" : "-"}${formatPercent(Math.abs(g))} contra o mês anterior.`;
}

function npsBlock(sheet: Sheet, rows: readonly NpsRow[], own: boolean): void {
  sheet.heading(own ? "NPS da loja" : "NPS por loja");
  if (rows.length === 0) return sheet.line("Poucas respostas ainda.", { color: MUTED });
  for (const r of rows) sheet.figure(own ? "NPS (de -100 a 100)" : r.name, String(r.score), `${formatInteger(r.answers)} respostas, sem identificar quem respondeu.`);
}

/**
 * D153: the month's own numbers as a one or two page A4 PDF in the standard Helvetica (WinAnsi, so pt-BR accents work;
 * any other character is dropped). Only summed numbers and names of institutions, stores and offers: never a person.
 */
export async function renderReportPdf(report: MonthlyReport): Promise<Uint8Array> {
  const { data, kind } = report;
  const sheet = await Sheet.create();
  const top = sheet.page.getHeight() - MARGIN;
  sheet.page.drawRectangle({ x: 0, y: top - 8, width: sheet.page.getWidth(), height: 56, color: brandColor() });
  sheet.page.drawText(toWinAnsi(brand.name), { x: MARGIN, y: top + 14, size: 20, font: sheet.bold, color: rgb(1, 1, 1) });
  sheet.page.drawText("Relatório mensal", { x: sheet.page.getWidth() - MARGIN - sheet.bold.widthOfTextAtSize("Relatório mensal", 12), y: top + 17, size: 12, font: sheet.bold, color: rgb(1, 1, 1) });
  sheet.y = top - 30;
  sheet.line(data.scopeName, { size: 18, bold: true, gap: 6 });
  sheet.line(report.label, { size: 12, gap: 2 });
  sheet.line(`Gerado em ${report.generatedOn}. Só números somados, sem dados pessoais de ninguém.`, { size: 8, color: MUTED });

  sheet.heading("Uso e economia no mês");
  sheet.figure("Usos que valeram", formatInteger(data.usage.uses.current), change(data.usage.uses.current, data.usage.uses.previous));
  sheet.figure("Economia somada", formatBrl(data.usage.savedCents.current), change(data.usage.savedCents.current, data.usage.savedCents.previous));

  if (kind === "escola" && data.cards) {
    sheet.heading("Carteirinhas");
    sheet.figure("Carteirinhas ativas", formatInteger(data.cards.active), `Posição em ${report.generatedOn}.`);
    sheet.figure("Ativadas por uma conta", formatInteger(data.cards.activated));
    sheet.figure("Com foto aprovada", formatInteger(data.cards.withPhoto));
    sheet.ranking("Lojas com mais usos", data.ranking.stores);
  }
  if (kind === "loja") {
    sheet.figure("Clientes únicos", formatInteger(data.customers ?? 0), "Carteirinhas diferentes com ao menos um uso no mês.");
    sheet.ranking("Instituições com mais usos", data.ranking.schools);
  }
  sheet.ranking("Ofertas com mais usos", data.ranking.offers);
  if (kind === "loja" && data.rhythm) {
    sheet.bars("Usos por dia da semana", WEEKDAYS, data.rhythm.byWeekday);
    sheet.bars("Usos por horário", HOUR_BANDS, data.rhythm.byBand);
  }
  if (kind === "loja") npsBlock(sheet, data.nps, true);
  else if (data.nps.length > 0) npsBlock(sheet, data.nps, false);

  sheet.doc.setTitle(toWinAnsi(`${brand.name} - relatório de ${report.label}`));
  sheet.doc.setProducer(toWinAnsi(brand.name));
  sheet.doc.setCreator(toWinAnsi(brand.name));
  sheet.doc.setLanguage("pt-BR");
  return sheet.doc.save();
}
