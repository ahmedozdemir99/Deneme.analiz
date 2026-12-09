import test from 'node:test';
import assert from 'node:assert/strict';
import { SUBJECT_MAP } from '../types/exam';
import { validateLgsBackup } from './lgsBackupValidation';

const score = { soru:20, dogru:12, yanlis:4, bos:4, net:10.666, basariYuzdesi:60 };
const exam = { id:'exam', name:'Deneme 🧪' };
const result = { examId:'exam', subjects:Object.fromEntries(Object.keys(SUBJECT_MAP).map(x=>[x,score])), toplam:score, kazanimlar:[] };
const student = { id:'student', name:'Test Öğrencisi', exams:[result] };
const backup = { exams:[exam], students:[student] };
const parse = (data: {exams:unknown[];students:unknown[]}) => validateLgsBackup(JSON.parse(JSON.stringify(data)));

test('keeps valid legacy LGS rows and an empty LGS part for branch-only backups', () => {
  assert.deepEqual(parse(backup),backup);
  assert.deepEqual(parse({exams:[],students:[]}),{exams:[],students:[]});
});
test('rejects damaged rows and conflicting scoring records before restore', () => {
  for (const broken of [
    { exams:[null], students:[null] },
    {...backup,exams:[exam,exam]},
    {...backup,students:[student,student]},
    ...[[null],[result,result],[{...result,examId:'missing'}],[{...result,subjects:{}}]].map(exams=>({...backup,students:[{...student,exams}]}))
  ]) assert.throws(()=>parse(broken),/Arşiv değiştirilmedi/);
});
