import assert from 'node:assert/strict';
import { makeArchiveJson, readArchiveJson } from '../src/utils/branchArchive';
import { applyLocalGrades, gradeChunks, gradesFromChunks, readLowerGrades, scopedGrade, validateLowerGrades, writeScopedArchives } from '../src/standalone/lowerGradeArchives';
import type { ExamArchiveState } from '../src/types/exam';
const map = new Map<string,string>();
Object.defineProperty(globalThis, 'localStorage', { value: {
  getItem: (key:string) => map.get(key) ?? null,
  setItem: (key:string, value:string) => {map.set(key,value);},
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
let lastLgs: ExamArchiveState | undefined;
assert.equal(writeScopedArchives(parsed, incoming=>{lastLgs=incoming;return {ok:true};}).ok,true);
assert.deepEqual(lastLgs,lgs);
assert.deepEqual(applyLocalGrades(legacy).lowerGrades, all.lowerGrades);
assert.equal(writeScopedArchives({...lgs,lowerGrades:{5:{exams:[],students:[]}}},()=>({ok:false})).ok,false);
assert.deepEqual(readLowerGrades()[5],grade5);
assert.equal(writeScopedArchives({...lgs,lowerGrades:{6:{exams:[],students:[]}}},()=>({ok:true})).ok,true);
assert.deepEqual(readLowerGrades()[6],{exams:[],students:[]});
assert.deepEqual(readLowerGrades()[7],grade7);
const long=state('😀'.repeat(49979));
const docs=gradeChunks({5:long,6:grade6,7:grade7}).map(chunk=>({id:chunk.id,data:chunk}));
assert.deepEqual(gradesFromChunks(docs.reverse()),{5:long,6:grade6,7:grade7});
assert.throws(()=>gradesFromChunks(docs.filter(x=>x.id!=='5-0')));
assert.throws(()=>validateLowerGrades({8:lgs}));
assert.throws(()=>validateLowerGrades({5:{...grade5,students:[{id:'1',name:'x',sinif:'6-A',exams:[]}]}}));
console.log('Ara sınıf dosya yedeği, eski yedek uyumu, grade izolasyonu, yerel hata geri alma ve bulut parçaları doğrulandı.');
