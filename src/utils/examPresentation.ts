import { SUBJECT_LIST, SUBJECT_MAP, type LowerGrade, type StudentProfile, type SubjectScore } from '../types/exam';

const lowerSubjects = SUBJECT_LIST.map(subject => subject.key === 'tarih'
  ? { ...subject, label: 'Sosyal Bilgiler', shortLabel: 'SOS' } : subject);
const lowerSubjectMap = { ...SUBJECT_MAP, tarih: lowerSubjects.find(subject => subject.key === 'tarih')! };

const lgs = { subjects: SUBJECT_LIST, subjectMap: SUBJECT_MAP, point: 'LGS Puanı', pointShort: 'LGS', pointMean: 'LGS Ort.' };
const lower = { subjects: lowerSubjects, subjectMap: lowerSubjectMap, point: 'Deneme Puanı', pointShort: 'Puan', pointMean: 'Puan Ort.' };

export function examPresentation(lowerGrade?: LowerGrade) {
  return lowerGrade ? lower : lgs;
}

export function lowerGradeOf(student: Pick<StudentProfile, 'sinif'>): LowerGrade | undefined {
  const match = /^([567])(?:[-/.\s]|$)/.exec(student.sinif.trim());
  return match ? Number(match[1]) as LowerGrade : undefined;
}

export function reportedCount(score: SubjectScore, field: 'dogru' | 'yanlis' | 'bos'): number | undefined {
  if (score.reported === false || (score.missingCounts ? score.missingCounts.includes(field) : score.countsReported === false)) return undefined;
  return score[field];
}

/** For published files their reported net takes precedence over the fallback rule. */
export function computeDenemeNet(correct: number, incorrect: number, wrongPenalty = 3): number {
  return Math.round((correct - (wrongPenalty > 0 ? incorrect / wrongPenalty : 0)) * 100) / 100;
}
