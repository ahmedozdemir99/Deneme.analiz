import assert from 'node:assert/strict';
import { examParticipation, formatLgsScore, getStudentSummaryForExam, participationLabel } from '../src/utils/analytics';
import { mergeExamBundle } from '../src/utils/storage';
import { SUBJECT_LIST, type ParsedExamBundle, type StudentExamRecord } from '../src/types/exam';

const blank = { soru: 10, dogru: 0, yanlis: 0, bos: 10, net: 0, basariYuzdesi: 0 };
const subjects = Object.fromEntries(SUBJECT_LIST.map(({ key }) => [key, { ...blank }])) as StudentExamRecord['subjects'];
const result = { ...blank, dogru: 1, bos: 9, net: 1, basariYuzdesi: 10 };
const date = '2026-01-01';
const base = { examId: 'one', examName: 'Synthetic exam', examOrder: 1, examDate: date,
  uploadedAt: date, lgsPuan: 320.35, dereceler: {}, subjects: { ...subjects, turkce: result, fen: result },
  toplam: { ...blank, dogru: 2, net: 2 }, kazanimlar: [] } satisfies StudentExamRecord;
const verbal = { ...base, subjects: { ...subjects, turkce: result }};
assert.equal(examParticipation(base), 'complete');
assert.equal(participationLabel(verbal), 'Sözel sonucu var');
assert.equal(participationLabel({ ...base, subjects }), 'Katılım doğrulanmadı');
assert.equal(participationLabel(undefined), 'Sonuç kaydı yok');
assert.equal(formatLgsScore(0), '—');
const bundle: ParsedExamBundle = {
  examMeta: { id: 'one', name: base.examName, fileName: 'test.pdf', schoolName: '', location: '', examDate: date, uploadedAt: date, examOrder: 1, studentCount: 1 },
  records: [{ studentKey: 'one', numara: '1', name: 'Deneme Öğrenci', sinif: '8-A', record: base }],
};
const initial = mergeExamBundle({ exams: [], students: [] }, bundle).nextState;
const missing = { ...base, lgsPuan: 0 };
const merged = mergeExamBundle(initial, { ...bundle, records: [{ ...bundle.records[0], record: missing }] }, 'one').nextState;
assert.equal(merged.exams.length, 1);
assert.equal(merged.students[0].exams[0].lgsPuan, 320.35);
const history = getStudentSummaryForExam({ ...merged.students[0], exams: [base, { ...missing, examId: 'two', examOrder: 2 }] });
assert.equal(history?.avgLgs, 320.35);
assert.equal(history?.lgsDeltaPrev, undefined);
console.log('Attendance states, missing scores, and non-destructive same-exam import verified');
