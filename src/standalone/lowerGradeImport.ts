import type { LowerGrade, ParsedExamBundle } from '../types/exam';

export type { LowerGrade } from '../types/exam';

/** An explicit conflicting grade is never silently rewritten. */
export function lowerGradeClass(raw: string, grade: LowerGrade): string {
  const value = raw.trim().toLocaleUpperCase('tr').replace(/\s+/g, '');
  const sectionOnly = /^([A-ZÇĞİÖŞÜ]{1,3})$/.exec(value);
  if (sectionOnly) return `${grade}-${sectionOnly[1]}`;
  const explicit = /^(\d{1,2})(?:[./\-_]|\.?(?:SINIF|SINIFI|ŞUBE))?([A-ZÇĞİÖŞÜ]{1,3}|\d{1,2})$/u.exec(value);
  if (explicit && Number(explicit[1]) === grade) return `${grade}-${explicit[2]}`;
  return '';
}

export function requireLowerGradeBundle(bundle: ParsedExamBundle, grade: LowerGrade): void {
  if (!bundle.records.length || bundle.records.some(row => !lowerGradeClass(row.sinif, grade))) {
    throw new Error(`Dosyadaki sınıf bilgileri ${grade}. sınıfla uyuşmuyor veya eksik. Yalnızca seçili sınıfın sonuçlarını ve ${grade}-A gibi açık şube bilgisi içeren bir dosyayı yükleyin. Arşive hiçbir kayıt eklenmedi.`);
  }
}
