import assert from 'node:assert/strict';
import { makeArchiveJson, readArchiveJson } from '../src/utils/branchArchive';
import { applyLocalGrades, gradeChunks, gradesFromChunks, readLowerGrades, scopedGrade, validateLowerGrades, writeScopedArchives } from '../src/standalone/lowerGradeArchives';
import { loadArchiveState } from '../src/utils/storage';
import { BRANCH_ARCHIVE_KEY, LGS_ARCHIVE_KEY, LOWER_ARCHIVES_KEY } from '../src/utils/deviceArchiveStorage';
import type { ExamArchiveState } from '../src/types/exam';
const map = new Map<string,string>();
let failKey: string | undefined;
let quota = Number.POSITIVE_INFINITY;
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: (key:string) => map.get(key) ?? null,
  setItem: (key:string, value:string) => {
    const next = new Map(map).set(key, value);
    if (key === failKey || [...next].reduce((sum, [k,v]) => sum + k.length + v.length, 0) > quota) {
      throw new DOMException('Full', 'QuotaExceededError');
    }
    map.set(key,value);
  },
  removeItem: (key:string) => {map.delete(key);}
}});
const state = (id: string): ExamArchiveState => ({exams: [{ id,name:id,fileName:'test',schoolName:'test',location:'',examDate:'2026-12-01',uploadedAt:'2026-12-01',examOrder:1,studentCount:0 }], students:[]});
const lgs=state('sekizinci');
const grade5=state('besinci');
const grade6=state('altinci');
const grade7=state('yedinci');
const all: ExamArchiveState={...lgs,lowerGrades:{5:grade5,6:grade6,7:grade7}};
const parsed=readArchiveJson(makeArchiveJson(all,[])).state;
assert.deepEqual(parsed,all);
assert.deepEqual(scopedGrade(parsed,7),grade7);
assert.deepEqual(scopedGrade(parsed,5),grade5);
const legacy = readArchiveJson(makeArchiveJson(lgs,[])).state;
assert.equal(legacy.lowerGrades, undefined);
// Existing plaintext archive must still open.
localStorage.setItem(LGS_ARCHIVE_KEY, JSON.stringify(lgs));
assert.deepEqual(loadArchiveState(), lgs);
writeScopedArchives(parsed);
assert.deepEqual(loadArchiveState(), lgs);
assert.deepEqual(applyLocalGrades(legacy).lowerGrades, all.lowerGrades);

// Reproduces both restore entry points: file and cloud share this writer.
const big = state('Türkçe şube – 😀 '.repeat(100000));
const largeArchive = applyLocalGrades({ ...big, lowerGrades: { 5: big, 6: big, 7: big } });
quota = 2_500_000;
assert.throws(() => localStorage.setItem(LOWER_ARCHIVES_KEY, JSON.stringify(largeArchive.lowerGrades)), /Full/);
writeScopedArchives(largeArchive);
assert.deepEqual(loadArchiveState(), big);
assert.deepEqual(readLowerGrades(), largeArchive.lowerGrades);
assert.ok((map.get(LOWER_ARCHIVES_KEY)?.length ?? 0) < JSON.stringify(largeArchive.lowerGrades).length / 10);
const beforeFailure = [...map];
failKey = BRANCH_ARCHIVE_KEY;
Object.defineProperty(globalThis, 'window', { value: new EventTarget() });
assert.throws(() => writeScopedArchives(applyLocalGrades(legacy), []), /Full/);
assert.deepEqual([...map], beforeFailure);
failKey = undefined;
writeScopedArchives(applyLocalGrades({ ...lgs, lowerGrades: { 6: { exams: [], students: [] } } }), []);
assert.deepEqual(readLowerGrades()[6], { exams: [], students: [] });
assert.deepEqual(readLowerGrades()[7], big);
const long=state('😀'.repeat(49979));
const docs=gradeChunks({5:long,6:grade6,7:grade7}).map(chunk=>({id:chunk.id,data:chunk}));
assert.deepEqual(gradesFromChunks(docs.reverse()),{5:long,6:grade6,7:grade7});
assert.throws(()=>gradesFromChunks(docs.filter(x=>x.id!=='5-0')));
assert.throws(()=>validateLowerGrades({8:lgs}));
assert.throws(()=>validateLowerGrades({5:{...grade5,students:[{id:'1',name:'x',sinif:'6-A',exams:[]}]}}));
console.log('Ara sınıf dosya yedeği, eski yedek uyumu, grade izolasyonu, yerel hata geri alma ve bulut parçaları doğrulandı.');
