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

const { combineNumberedPdfSessions, findSessionNumberCorrections, applySessionNumberCorrection } = await import('../src/utils/splitSessions');
const numeric = { ...base, subjects: { ...subjects, fen: result } };
const inputPair = [
  { ...bundle.records[0], numara:'0117', record:verbal },
  { ...bundle.records[0], numara:'117', name:'Deneme Öğrencı', record:numeric },
];
const paired = combineNumberedPdfSessions(inputPair);
assert.equal(paired.length, 1);
assert.equal(paired[0].record.toplam.dogru, 2);
assert.equal(paired[0].record.lgsPuan, 0);
assert.equal(combineNumberedPdfSessions([inputPair[0],{...inputPair[1],numara:'1'}]).length,2);
assert.equal(combineNumberedPdfSessions([...inputPair,inputPair[1]]).length,3);
const [a,b] = [
  { id:'verified', numara:'117', name:'Deneme Öğrenci', sinif:'8-A', exams:[{...base,examId:'old'}, verbal] },
  { id:'duplicate', numara:'1', name:'Deneme Öğrenci', sinif:'8-A', exams:[numeric] },
];
const archive = { exams: bundle.examMeta ? [bundle.examMeta] : [], students:[a,b] };
assert.equal(findSessionNumberCorrections(archive).length,1);
const corrected=applySessionNumberCorrection(archive,'one','verified','duplicate');
assert.equal(corrected.students.length,1);
assert.deepEqual(corrected.students[0].exams[0],a.exams[0]);
assert.equal(corrected.students[0].exams[1].toplam.dogru,2);
console.log('Automatic same-number pairing and reviewed different-number correction verified');

const { findDuplicateStudentCards, mergeDuplicateStudentCards } = await import('../src/utils/storage');
const beforeProfile = { id:'old-card', numara:'571', name:'Deneme Kağan Örnek', sinif:'8-A', exams:[{...base,examId:'old',examOrder:1}] };
const oldExamMeta = {...bundle.examMeta,id:'old'};
const newerRecord = {...base,examOrder:2};
const newProfile = { id:'new-card', numara:'571', name:'Deneme Kağan', sinif:'8-A', exams:[newerRecord] };
const duplicateArchive={exams:[oldExamMeta,bundle.examMeta],students:[beforeProfile,newProfile]};
assert.equal(findDuplicateStudentCards(duplicateArchive).length,1);
const collapsed=mergeDuplicateStudentCards(duplicateArchive,'old-card','new-card');
assert.equal(collapsed.students.length,1);
assert.deepEqual(collapsed.students[0].exams,[beforeProfile.exams[0],newerRecord]);
assert.equal(collapsed.students[0].name,'Deneme Kağan Örnek');
const onImport=mergeExamBundle({exams:[oldExamMeta],students:[beforeProfile]},{...bundle,records:[{...bundle.records[0],numara:'0571',name:'Deneme Kağan'}]});
assert.equal(onImport.nextState.students.length,1);
assert.equal(onImport.nextState.students[0].name,'Deneme Kağan Örnek');
assert.equal(onImport.nextState.students[0].id,'old-card');
assert.equal(onImport.nextState.students[0].exams.length,2);
assert.equal(findDuplicateStudentCards({...duplicateArchive,students:[beforeProfile,{...newProfile,sinif:'8-B'}]}).length,0);
console.log('Unique school number matches imports; disjoint history merges without score changes');
const unknownClass=mergeExamBundle({exams:[oldExamMeta],students:[beforeProfile]},{...bundle,records:[{...bundle.records[0],numara:'571',name:'Eksik Ad',sinif:'8-XX'}]});
assert.equal(unknownClass.nextState.students.length,1);
assert.equal(unknownClass.nextState.students[0].name,'Deneme Kağan Örnek');
assert.equal(unknownClass.nextState.students[0].sinif,'8-A');
assert.equal(unknownClass.nextState.students[0].exams.length,2);
