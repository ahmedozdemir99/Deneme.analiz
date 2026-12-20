import { PageSizes, PDFDocument } from 'pdf-lib';

import { outcomeColumns, type OutcomeReport } from './outcomeReport';

// Render locally with the same A4 margins, column geometry and palette as the print view.
// Canvas uses the device font so all Turkish characters work without a font download.
export async function createOutcomeReportPdf(report: OutcomeReport): Promise<Blob> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(report.title);
  const [width, height] = PageSizes.A4;
  const margin = 28.35, right = width - margin, area = right - margin, bottom = height - margin - 10;
  const scale = 2.5;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('PDF çizim alanı açılamadı.');
  const ctx = context;
  ctx.scale(scale, scale);
  ctx.textBaseline = 'top';
  const ink = '#172435', divider = '#455a73', border = '#aeb8c5';
  let y = margin;
  const font = (size: number, bold = false) => {
    ctx.font = (bold ? 'bold ' : '') + size + 'px Arial, sans-serif';
  };
  const write = (text: string, x: number, top: number, size = 9, bold = false, color = ink, center = false) => {
    font(size, bold);
    ctx.fillStyle = color;
    ctx.textAlign = center ? 'center' : 'left';
    ctx.fillText(text, x, top);
  };
  function wrap(text: string, maxWidth: number, size = 9, bold = false) {
    font(size, bold);
    return text.split(/\r?\n/).flatMap(paragraph => {
      const output: string[] = [];
      let line = '';
      for (const word of paragraph.split(/\s+/).filter(Boolean)) {
        const joined = line ? line + ' ' + word : word;
        if (ctx.measureText(joined).width <= maxWidth) { line = joined; continue; }
        if (line) output.push(line);
        line = '';
        for (const character of word) {
          if (line && ctx.measureText(line + character).width > maxWidth) { output.push(line); line = ''; }
          line += character;
        }
      }
      output.push(line);
      return output;
    });
  }
  function rect(x: number, top: number, w: number, h: number, fill: string, edge = border, radius = 0) {
    ctx.beginPath();
    if (radius) ctx.roundRect(x, top, w, h, radius); else ctx.rect(x, top, w, h);
    ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = edge; ctx.lineWidth = .5; ctx.stroke();
  }
  function startPage() {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width + 1, height + 1);
    y = margin;
    write(report.title, margin, y, 16, true); y += 22;
    for (const line of wrap(report.scopeLine, area)) { write(line, margin, y); y += 12; }
    write(report.summary, margin, y); y += 17;
    ctx.fillStyle = divider; ctx.fillRect(margin, y, area, 1); y += 10;
  }
  async function finishPage() {
    write(String(pdf.getPageCount() + 1), width / 2, height - 25, 8, false, divider, true);
    const image = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PDF sayfası kaydedilemedi.')), 'image/png'));
    const png = await pdf.embedPng(await image.arrayBuffer());
    pdf.addPage(PageSizes.A4).drawImage(png, { x: 0, y: 0, width, height });
  }
  const { labels, widths } = outcomeColumns(report.participantRatio);
  const sizes = widths.map(w => area * w / 100);
  const offsets = sizes.map((_, i) => margin + sizes.slice(0, i).reduce((sum, size) => sum + size, 0));
  const headers = report.participantRatio ? 43 : 33;
  function groupHeader(title: string) {
    rect(margin, y, area, 16, '#f0f3f6', divider);
    write(title, margin + 4, y + 4, 9, true); y += 16;
    labels.forEach((label, i) => {
      const center = i !== 0, x = offsets[i] + (center ? sizes[i] / 2 : 4);
      rect(offsets[i], y, sizes[i], headers - 16, '#e3ecf6');
      write(label, x, y + 5, 9, true, ink, center);
      if (report.participantRatio && i === 1) write('Doğru yapan / Katılan', x, y + 16, 8, false, '#35465a', true);
    });
    y += headers - 16;
  }
  function drawRow(lines: string[], cells: string[], rowHeight: number) {
    sizes.forEach((size, i) => rect(offsets[i], y, size, rowHeight, '#fff'));
    lines.forEach((line, i) => write(line, margin + 4, y + 4 + i * 11.5));
    if (report.participantRatio && cells.length) {
      const w = 36.85, gap = 2.83, h = 13;
      const left = offsets[1] + (sizes[1] - 2 * w - gap) / 2;
      const top = y + (rowHeight - h) / 2;
      rect(left, top, w, h, '#edf4fb', '#a8bdd4', 4.25);
      rect(left + w + gap, top, w, h, '#f4effb', '#c7b5df', 4.25);
      write(cells[0], left + w / 2, top + 3, 8, true, '#193957', true);
      write(cells[1], left + w + gap + w / 2, top + 3, 8, true, '#4c2677', true);
    } else {
      cells.forEach((cell, i) => write(cell, offsets[i + 1] + sizes[i + 1] / 2,
        y + (rowHeight - 9) / 2, 9, i === cells.length - 1, ink, true));
    }
    y += rowHeight;
  }
  startPage();
  for (const group of report.groups) {
    if (y + headers + 27 > bottom) { await finishPage(); startPage(); }
    groupHeader(group.title);
    for (const row of group.rows) {
      const lines = wrap(row.text, sizes[0] - 8);
      const completeHeight = Math.max(19, lines.length * 11.5 + 8);
      if (y + completeHeight > bottom) { await finishPage(); startPage(); groupHeader(group.title); }
      let offset = 0;
      while (offset < lines.length) {
        const limit = Math.max(1, Math.floor((bottom - y - 8) / 11.5));
        const chunk = lines.slice(offset, offset + limit);
        drawRow(chunk, offset === 0 ? row.cells : [], Math.max(19, chunk.length * 11.5 + 8));
        offset += chunk.length;
        if (offset < lines.length) { await finishPage(); startPage(); groupHeader(group.title); }
      }
    }
    y += 6;
  }
  for (const paragraph of [...(report.groups.length ? [] : [report.empty]), ...report.footer]) {
    for (const line of wrap(paragraph, area)) {
      if (y + 12 > bottom) { await finishPage(); startPage(); }
      write(line, margin, y); y += 12;
    }
    y += 3;
  }
  await finishPage();
  canvas.width = canvas.height = 0;
  return new Blob([new Uint8Array(await pdf.save())], { type: 'application/pdf' });
}
