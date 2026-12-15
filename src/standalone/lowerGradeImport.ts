import type { LowerGrade, ParsedExamBundle } from '../types/exam';

export type { LowerGrade } from '../types/exam';

/** Preserve an explicit source grade until validation or an approved correction. */
export function sourceLowerGradeClass(raw: string, grade: LowerGrade): string {
  const value = raw.trim().toLocaleUpperCase('tr').replace(/\s+/g, '');
  const sectionOnly = /^([A-ZÇĞİÖŞÜ]{1,3})$/.exec(value);
  if (sectionOnly) return grade + '-' + sectionOnly[1];
  const explicit = /^(\d{1,2})(?:[./\-_]|\.?(?:SINIF|SINIFI|ŞUBE))?([A-ZÇĞİÖŞÜ]{1,3}|\d{1,2})$/u.exec(value);
  return explicit ? Number(explicit[1]) + '-' + explicit[2] : '';
}

export function lowerGradeClass(raw: string, grade: LowerGrade): string {
  const section = sourceLowerGradeClass(raw, grade);
  return section.startsWith(grade + '-') ? section : '';
}

export type LowerPdfSectionCorrection = { from: string; to: string };

export class LowerPdfSectionConflict extends Error {
  constructor(public readonly correction: LowerPdfSectionCorrection) {
    super(!correction.from
      ? 'PDF’de bir öğrencinin şubesi boş. İsterseniz bu kaydı şubesi belirsiz (' + correction.to + ') olarak ekleyebilirsiniz. Arşive henüz kayıt eklenmedi.'
      : 'PDF’de ' + correction.from + ' görünen bir öğrenci var. Okulda doğru şubesi ' + correction.to + ' ise yalnızca bu kaydı düzelterek yükleyebilirsiniz. Arşive henüz kayıt eklenmedi.');
  }
}

/** A whole wrong-grade file, ambiguous/missing classes and duplicate identities must still be blocked. */
export function reviewLowerPdfSections(
  records: ParsedExamBundle['records'],
  grade: LowerGrade,
  approval?: LowerPdfSectionCorrection,
  confirmedReportGrade?: number,
): void {
  const conflicts = records.filter(row => !lowerGradeClass(row.sinif, grade));
  if (conflicts.length !== 1 || records.length < 2) return;
  const row = conflicts[0];
  const from = sourceLowerGradeClass(row.sinif, grade);
  // XX marks an unknown branch, never a guessed classroom. Allow it only when
  // the report itself declares this grade and the other results corroborate it.
  const missing = !row.sinif.trim() && confirmedReportGrade === grade;
  const to = missing ? grade + '-XX' : from.replace(/^\d+/, String(grade));
  const number = (row.numara || '').replace(/\D/g, '').replace(/^0+/, '');
  if (!number || (!from && !missing) || from.endsWith('-XX') || !lowerGradeClass(to, grade) ||
      records.some(other => other !== row && (other.numara || '').replace(/\D/g, '').replace(/^0+/, '') === number)) return;
  if (!approval || approval.from !== from || approval.to !== to) throw new LowerPdfSectionConflict({ from, to });
  row.sinif = to;
  // The PDF's old branch rank and averages are not valid for the corrected branch.
  delete row.record.dereceler.sinif;
  if (row.record.katilimlar) delete row.record.katilimlar.sinif;
  delete row.record.toplam.sinifOrt;
  for (const subject of Object.values(row.record.subjects)) delete subject.sinifOrt;
}

export function requireLowerGradeBundle(bundle: ParsedExamBundle, grade: LowerGrade): void {
  if (!bundle.records.length || bundle.records.some(row => !lowerGradeClass(row.sinif, grade))) {
    throw new Error(`Dosyadaki sınıf bilgileri ${grade}. sınıfla uyuşmuyor veya eksik. Yalnızca seçili sınıfın sonuçlarını ve ${grade}-A gibi açık şube bilgisi içeren bir dosyayı yükleyin. Arşive hiçbir kayıt eklenmedi.`);
  }
}
