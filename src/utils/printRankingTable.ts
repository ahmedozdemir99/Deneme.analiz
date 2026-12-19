interface RankingPrintOptions {
  title: string;
  detail: string;
  summary: boolean;
  fixedColumns: number;
  subjectCount: number;
  examCount: number;
}

const PAGE_STYLE = `
  @page { size: A4 landscape; margin: 9mm; }
  * { box-sizing: border-box; }
  html { color: #172435; background: white; }
  body { margin: 0; font: 8.5pt/1.25 Arial, sans-serif; }
  header { border-bottom: 1.5pt solid #335780; padding-bottom: 3mm; margin-bottom: 3mm; }
  h1 { margin: 0 0 1.5mm; font-size: 15pt; }
  p { margin: 0; }
  .report-detail { color: #37465a; overflow-wrap: anywhere; }
  .sheet + .sheet { break-before: page; }
  table { width: 100%; table-layout: fixed; border-collapse: separate; border-spacing: 0; font: inherit; font-variant-numeric: tabular-nums; }
  thead { display: table-header-group; }
  tfoot { display: table-row-group; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  th, td { position: static; border: 0; border-right: .65pt solid #a0adbb; border-bottom: .65pt solid #a0adbb; padding: .85mm .85mm; vertical-align: middle; text-align: right; overflow-wrap: anywhere; }
  thead tr:first-child th { border-top: .65pt solid #a0adbb; }
  thead tr:first-child > :first-child, tbody tr > :first-child, tfoot tr > :first-child { border-left: .65pt solid #a0adbb; }
  th { background: #eef1f4; color: #172435; font-weight: 700; }
  thead tr:last-child th { border-bottom: 1.2pt solid #63758b; }
  th.report-metric-lgs, th.report-metric-net { text-align: center; color: #152e49; }
  th.report-metric-lgs { background: #d7e7f8; }
  th.report-metric-net { background: #e4efe9; }
  td.report-metric-lgs, td.report-metric-net { white-space: nowrap; }
  tbody tr:nth-child(even) td.report-metric-lgs { background: #f0f5fb; }
  tbody tr:nth-child(even) td.report-metric-net { background: #f2f7f4; }
  .report-divider { border-left: 1.3pt solid #50637b; }
  .report-metric-split { border-left: 1.4pt solid #40536b; }
  tbody td { border-bottom: .8pt solid #8796a8; }
  .report-rank { white-space: nowrap; overflow-wrap: normal; }
  td:nth-child(2), thead tr:first-child th:nth-child(2) { text-align: left; }
  tr > :first-child { text-align: center; }
  tbody tr:nth-child(even) { background: #f5f8fb; }
  tfoot td { border-top: 1pt solid #748ba4; font-weight: 700; background: #e7eff9; }
  [class~="font-bold"], [class~="font-extrabold"] { font-weight: 700; }
  [class~="text-[10px]"] { font-size: 7.5pt; }
  [class~="text-emerald-700"] { color: #086447; }
  [class~="text-red-700"] { color: #9c2433; }
  .matrix { font-size: 8pt; }
  .matrix th, .matrix td { padding-inline: .65mm; }
  @media screen {
    body { padding: 20px 24px; min-width: 760px; max-width: 1180px; margin: auto; }
    .sheet + .sheet { margin-top: 24px; }
    .preview-actions { display: flex; align-items: center; gap: 10px; margin-bottom: 18px; }
    button { background: white; color: #172435; border: 1px solid #8095af; padding: 8px 12px; border-radius: 6px; cursor: pointer; }
    button:first-child { background: #173d72; color: white; }
  }
  @media print {
    .preview-actions { display: none; }
    body { print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  }
`;

/** Copy just the rendered data table: values, filters and sorting cannot diverge from the screen. */
export function printRankingTable(source: HTMLTableElement, opts: RankingPrintOptions): boolean {
  const preview = window.open('', '_blank');
  if (!preview) return false;
  preview.opener = null;
  const doc = preview.document;
  doc.open();
  doc.write('<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body></body></html>');
  doc.close();
  doc.title = opts.title;
  const style = doc.createElement('style');
  style.textContent = PAGE_STYLE;
  doc.head.append(style);

  const actions = doc.createElement('div');
  actions.className = 'preview-actions';
  for (const [label, action] of [['Yazdır / PDF', () => preview.print()], ['Kapat', () => preview.close()]] as const) {
    const button = doc.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.onclick = action;
    actions.append(button);
  }
  doc.body.append(actions);

  // Wide views keep names and overall metrics on every sheet; exam groups never span a cut.
  const examsPerSheet = opts.summary ? 5 : 2;
  const sheetCount = Math.max(1, Math.ceil(opts.examCount / examsPerSheet));
  const examWidth = opts.summary ? 1 : opts.fixedColumns - 2;
  for (let index = 0; index < sheetCount; index++) {
    const start = index * examsPerSheet;
    const count = Math.max(0, Math.min(examsPerSheet, opts.examCount - start));
    const section = doc.createElement('section');
    section.className = 'sheet';
    const header = doc.createElement('header');
    const title = doc.createElement('h1');
    title.textContent = opts.title;
    const detail = doc.createElement('p');
    detail.className = 'report-detail';
    detail.textContent = opts.detail + (sheetCount > 1 ? ` · Sütun grubu ${index + 1}/${sheetCount}` : '');
    header.append(title, detail);
    section.append(header);
    const table = doc.createElement('table');
    if (!opts.summary) table.className = 'matrix';
    const colgroup = doc.createElement('colgroup');
    const nameWidth = opts.summary ? 21 : 15;
    const rankWidth = 4;
    const dataWidth = 100 - rankWidth - nameWidth;
    const subjectStart = opts.fixedColumns - opts.subjectCount;
    const scoreColumns = opts.summary ? 2 : 1 + count;
    const weights = opts.fixedColumns - 2 + count * examWidth * (opts.summary ? 1.45 : 1) + scoreColumns * .3;
    for (let i = 0; i < opts.fixedColumns + count * examWidth; i++) {
      const col = doc.createElement('col');
      const isExamColumn = i >= opts.fixedColumns;
      const isMatrixScore = !opts.summary && i >= 2 && (i - 1) % examWidth === 0;
      const isSummaryMetric = opts.summary && i >= subjectStart - 2 && i < subjectStart;
      const weight = opts.summary && isExamColumn ? 1.45 : isMatrixScore || isSummaryMetric ? 1.3 : 1;
      col.style.width = `${i === 0 ? rankWidth : i === 1 ? nameWidth : dataWidth * weight / weights}%`;
      colgroup.append(col);
    }
    table.append(colgroup);
    for (const part of [source.tHead, ...Array.from(source.tBodies), source.tFoot]) {
      if (!part) continue;
      const group = doc.createElement(part.tagName.toLowerCase());
      Array.from(part.rows).forEach((row, rowIndex) => {
        if (row.querySelector('table')) return; // Discard inline drawer, not the student's main row.
        const groupedHeader = !opts.summary && part === source.tHead && rowIndex === 0;
        const detailHeader = !opts.summary && part === source.tHead && rowIndex === 1;
        const fixed = groupedHeader ? 3 : detailHeader ? opts.fixedColumns - 2 : opts.fixedColumns;
        const width = groupedHeader ? 1 : examWidth;
        const cells = Array.from(row.cells);
        const tr = doc.createElement('tr');
        const visible = [...cells.slice(0, fixed), ...cells.slice(fixed + start * width, fixed + (start + count) * width)];
        for (const [column, cell] of visible.entries()) {
          const clone = doc.importNode(cell, true);
          clone.querySelectorAll('svg, button').forEach(node => node.remove());
          clone.querySelectorAll('[style]').forEach(node => node.removeAttribute('style'));
          clone.removeAttribute('style');
          if (rowIndex === 0 && part === source.tHead && column === 0) clone.classList.add('report-rank');
          if (opts.summary) {
            if (column === subjectStart - 2) clone.classList.add('report-metric-lgs', 'report-divider');
            if (column === subjectStart - 1) clone.classList.add('report-metric-net', 'report-metric-split');
            if (column === subjectStart) clone.classList.add('report-divider');
          } else if (!groupedHeader) {
            const firstMetric = opts.subjectCount + (detailHeader ? 0 : 2);
            if (column === firstMetric) clone.classList.add('report-metric-net', 'report-divider');
            if (column === firstMetric + 1) clone.classList.add('report-metric-lgs', 'report-metric-split');
            if (column === firstMetric + 2) clone.classList.add('report-divider');
          }
          tr.append(clone);
        }
        group.append(tr);
      });
      table.append(group);
    }
    section.append(table);
    doc.body.append(section);
  }

  preview.focus();
  preview.requestAnimationFrame(() => {
    if (!preview.closed) preview.print();
  });
  return true;
}
