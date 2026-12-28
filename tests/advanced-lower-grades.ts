import assert from 'node:assert/strict';
import { buildAnalysisState, buildClassComparison, buildStudentSubjectDiagnostics, examParticipation, participationLabel } from '../src/utils/analytics';
import { computeDenemeNet, examPresentation, reportedCount } from '../src/utils/examPresentation';
import { gradeChunks, gradesFromChunks, mergeGradeScopes, validateLowerGrades } from '../src/standalone/lowerGradeArchives';
import { readArchiveJson, makeArchiveJson } from '../src/utils/branchArchive';
import { SUBJECT_LIST, type ExamMeta, type StudentExamRecord, type SubjectScore } from '../src/types/exam';

const empty: SubjectScore = { soru: 0, dogru: 0, yanlis: 0, bos: 0, net: 0, basariYuzdesi: 0, reported: false, countsReported: false };
const score: SubjectScore = { soru: 10, dogru: 4, yanlis: 3, bos: 3, net: 3, basariYuzdesi: 30 };
const date = '2026-12-15';
const meta: ExamMeta = { id: 'example', name: 'Örnek', examOrder: 1, examDate: date, uploadedAt: date, location: '', schoolName: '', studentCount: 2, fileName: 'test.csv' };
const result: StudentExamRecord = {
  examId: meta.id, examName: meta.name, examOrder: 1, examDate: date, uploadedAt: date, lgsPuan: 0, dereceler: {}, kazanimlar: [],
  subjects: { ...Object.fromEntries(SUBJECT_LIST.map(s => [s.key, empty])) as StudentExamRecord['subjects'], turkce: score }, toplam: score,
};
const a = { id: 'a', name: 'Örnek A', numara: '1', sinif: '5-A', exams: [result] };
const b = { id: 'b', name: 'Örnek B', numara: '2', sinif: '5-A', exams: [{ ...result, toplam: { ...result.toplam, net: 2 }, lgsPuan: 280, subjects: { ...result.subjects, turkce: { ...score, net: 2 } } }] };
const grade = { exams: [meta], students: [a, b] };
const projected = buildAnalysisState(grade, 5);
assert.equal(projected.students.length, 2);
assert.equal(projected.exams[0].schoolAvgLgs, 280);
assert.equal(projected.exams[0].schoolSubjectNets?.tarih, undefined);
assert.equal(projected.students[0].exams[0].dereceler.okul, 1, 'ranks by net, not missing or reported publisher score');
assert.equal(projected.students[0].exams[0].lgsPuan, 0);
assert.equal(buildClassComparison(projected)[0].avgLgs, 280);
assert.equal(buildClassComparison(projected)[0].students[0].studentId, 'a');
assert.deepEqual(buildStudentSubjectDiagnostics(projected.students[0]).map(s => s.subject), ['turkce']);
assert.deepEqual(a.exams[0].dereceler, {});
assert.equal(examParticipation(result), 'verbal');
assert.equal(participationLabel(result, 5), 'Sonuç var');
assert.equal(buildAnalysisState({ exams: [meta], students: [{ ...a, sinif: '8-A' }] }).students.length, 0);
assert.equal(examPresentation(5).subjectMap.tarih.label, 'Sosyal Bilgiler');
assert.equal(examPresentation().subjectMap.tarih.label, 'İnkılap Tarihi');
assert.equal(computeDenemeNet(4, 10, 3), 0.67);
assert.equal(computeDenemeNet(4, 8, 4), 2);
assert.equal(computeDenemeNet(4, 8, 0), 4);
assert.equal(reportedCount({ ...score, countsReported: false, missingCounts: ['bos'] }, 'dogru'), 4);
assert.equal(reportedCount({ ...score, countsReported: false, missingCounts: ['bos'] }, 'bos'), undefined);
const branch = { id: 'branch', name: 'Branş', subject: 'matematik' as const, date, results: [
  { name: 'Örnek A', number: '1', classroom: '5-A', questionCount: 10, correct: 4, incorrect: 3, blank: 3, net: 3 },
] };
const scopes = { 5: { ...grade, branchExams: [branch] } };
const parts = gradeChunks(scopes);
assert.doesNotThrow(() => validateLowerGrades({5: {...grade, branchExams: undefined}}));
assert.equal(mergeGradeScopes(scopes, {5: grade})[5]?.branchExams?.length, 1);
assert.equal(mergeGradeScopes(scopes, {5: {...grade, branchExams: []}})[5]?.branchExams?.length, 0);
assert.deepEqual(gradesFromChunks(parts.map(chunk => ({ id: chunk.id, data: chunk }))), scopes);
assert.deepEqual(readArchiveJson(makeArchiveJson({ exams: [], students: [], lowerGrades: scopes }, [])).state.lowerGrades, scopes);
assert.throws(() => validateLowerGrades({5: {...grade, branchExams: [{...branch, results:[{...branch.results[0], classroom:'8-A'}]}]}}), /geçersiz/);
console.log('Separate grades, publisher scores, rules, course gaps, and branch backup verified.');

// Publisher averages stay visible in analysis, from the exam or its result sheets.
const withGeneral = buildAnalysisState({ exams: [meta], students: [{ ...a, exams: [{ ...result, genelOrtPuan: 300,
  subjects: { ...result.subjects, turkce: { ...score, genelOrt: 4.5 } } }] }] }, 5);
assert.equal(withGeneral.exams[0].generalAvgLgs, 300);
assert.equal(withGeneral.exams[0].generalSubjectNets?.turkce, 4.5);
assert.equal(withGeneral.students[0].exams[0].subjects.turkce.genelOrt, 4.5);
assert.equal(projected.exams[0].generalSubjectNets, undefined);
