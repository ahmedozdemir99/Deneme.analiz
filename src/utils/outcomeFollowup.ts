import type { ExamArchiveState, KazanimResult, SubjectKey } from '../types/exam';
import { getAttendedExams } from './analytics';
import type { BranchItems } from './branchAnalysis';
import { normalizeClassName, normalizeTurkish } from './examLabels';
import { officialMathOutcomes } from './officialMathOutcomes';

const codePattern = /\b(?:[A-ZÇĞİÖŞÜ]{1,5}\s*\.\s*){1,2}(\d)\s*\.\s*\d+(?:\s*\.\s*\d+){0,3}\b/i;
const getCode = (s: string) => s.match(codePattern)?.[0].replace(/\s/g, '').toLocaleUpperCase('tr');
export const outcomeKey = (s: string) => getCode(s) ?? normalizeTurkish(s);
export const isMeasuredOutcome = (k:KazanimResult) =>
  [k.soru,k.dogru,k.yanlis,k.bos].every(Number.isInteger) &&
  k.soru>0 && k.dogru>=0 && k.yanlis>=0 && k.bos>=0 && k.dogru+k.yanlis+k.bos===k.soru;

const participantPercent = new Intl.NumberFormat('tr-TR',{style:'percent',maximumFractionDigits:1});
export function formatOutcomeParticipantSuccess(correct:number,total:number) {
  return total>0 ? `${correct}/${total} (${participantPercent.format(correct/total)})` : '—';
}

export function summarizeMeasuredOutcomes(rows:Iterable<{id:string;outcomes:KazanimResult[]}>) {
  const items = new Map<string,{key:string;subject:SubjectKey;text:string;total:number;correct:number;wrong:number;blank:number;students:Map<string,boolean>}>();
  for (const row of rows) for (const k of row.outcomes) {
    if (!isMeasuredOutcome(k) || !k.text.trim()) continue;
    const key = k.subject+':'+outcomeKey(k.text);
    const t = items.get(key) ?? {key,subject:k.subject,text:k.text,total:0,correct:0,wrong:0,blank:0,students:new Map<string,boolean>()};
    t.total+=k.soru; t.correct+=k.dogru; t.wrong+=k.yanlis; t.blank+=k.bos;
    t.students.set(row.id,(t.students.get(row.id)??true) && k.dogru===k.soru);
    items.set(key,t);
  }
  return [...items.values()].map(({students,...t})=>({...t,studentCount:students.size,correctStudentCount:[...students.values()].filter(Boolean).length,pct:100*t.correct/t.total}))
    .sort((a,b)=>a.pct-b.pct||b.total-a.total);
}

export function summarizeSchoolOutcomes(state:ExamArchiveState, classroom:string, examId:string, subject:SubjectKey|'ALL') {
  const validIds = new Set(state.exams.map(e=>e.id));
  const rows = state.students.flatMap(student=>{
    if (classroom!=='ALL' && student.sinif!==classroom) return [];
    const attended = getAttendedExams(student, validIds);
    const record = examId==='ALL' ? attended.at(-1) : attended.find(e=>e.examId===examId);
    if (!record) return [];
    return [{id:student.id,outcomes:record.kazanimlar.filter(k=>subject==='ALL'||k.subject===subject)}];
  });
  return {participantCount:new Set(rows.map(r=>r.id)).size, outcomes:summarizeMeasuredOutcomes(rows).sort((a,b)=>a.correctStudentCount-b.correctStudentCount || a.pct-b.pct)};
}

export function scopedOutcomeCatalog(grade: number, subject: SubjectKey, known: string[]) {
  const items = new Map<string, string>();
  if (subject === 'matematik') {
    for (const [key, title] of officialMathOutcomes[grade] ?? []) items.set(key, title ? `${key} · ${title}` : key);
  }
  for (const raw of known) {
    const text = raw.trim();
    if (!text) continue;
    const match = text.match(codePattern);
    if (match && Number(match[1]) !== grade) continue;
    if (subject === 'matematik' && match && !/^(M|MAT)\./i.test(getCode(text)!)) continue;
    const key = outcomeKey(text);
    if (!items.has(key)) items.set(key, text);
  }
  return [...items.values()];
}
export function canonicalOutcome(text: string, grade: number, catalog: string[]) {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (!clean || clean.length > 400) throw new Error('Kazanım açıklaması 1–400 karakter olmalı.');
  const match = clean.match(codePattern);
  if (match && Number(match[1]) !== grade) throw new Error(`${clean}: ${grade}. sınıfa ait bir kazanım girin.`);
  const key = outcomeKey(clean);
  if (match) return catalog.find(t=>outcomeKey(t) === key) ?? clean;
  const aliases = catalog.filter(t => normalizeTurkish(t) === key ||
    normalizeTurkish(t.replace(codePattern, '').replace(/^[\s·:–—.-]+/, '')) === key);
  return aliases.length === 1 ? aliases[0] : clean;
}
export function parseOutcomeMap(text: string, max: number, grade: number, catalog: string[]) {
  const map = new Map<number, string>();
  for (const line of text.split(/\r?\n/).filter(s=>s.trim())) {
    const m = line.match(/^\s*(\d+)\s*[:;=\t]\s*(.+?)\s*$/);
    if (!m) throw new Error('Her satır 1: Kazanım adı veya kodu biçiminde olmalı.');
    const q = Number(m[1]);
    if (q < 1 || q > max || map.has(q)) throw new Error('Soru numarası sınır dışında veya tekrarlanmış: ' + q);
    map.set(q, canonicalOutcome(m[2], grade, catalog));
  }
  if (!map.size) throw new Error('En az bir soru eşleştirin.');
  return map;
}
export function outcomeCounts(items: BranchItems, map: Map<number,string>, subject: SubjectKey) {
  const grouped = new Map<string,KazanimResult>();
  for (const [q,text] of map) {
    const mark = items[q];
    if (!mark) continue;
    const key = outcomeKey(text);
    const t = grouped.get(key) ?? { subject,text,soru:0,dogru:0,yanlis:0,bos:0,basariYuzdesi:0 };
    t.soru++; if (mark === 'D') t.dogru++; else if (mark === 'Y') t.yanlis++; else t.bos++;
    t.basariYuzdesi = Math.round(t.dogru/t.soru*100);
    grouped.set(key,t);
  }
  return [...grouped.values()];
}
export type GeneralOutcomeRows = Array<{ number: string; classroom?: string; marks: string }>;
export function parseGeneralOutcomeRows(input: string): GeneralOutcomeRows {
  const rows: GeneralOutcomeRows = [];
  for (const [i,line] of input.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const parts = line.split(/[;\t]/).map(s=>s.trim());
    if (rows.length === 0 && /^(OKUL NO|NUMARA|OGRENCI NO|NO)$/.test(normalizeTurkish(parts[0]))) continue;
    if (parts.length < 2 || !/^\d+$/.test(parts[0])) throw new Error(`${i+1}. satır: Okul No; Şube; D Y B dizisi girin.`);
    const hasClass = /^\d{1,2}\s*[-/. ]?\s*[A-ZÇĞİÖŞÜ]$/i.test(parts[1]);
    const marks = parts.slice(hasClass ? 2 : 1).join('').replace(/\s/g,'').toLocaleUpperCase('tr');
    if (!/^[DYB-]+$/.test(marks)) throw new Error(`${i+1}. satır: Yalnızca D, Y, B veya bilinmeyen için - kullanın.`);
    rows.push({number:parts[0].replace(/^0+(?=\d)/,''),classroom:hasClass?normalizeClassName(parts[1]):undefined,marks});
  }
  if (!rows.length) throw new Error('En az bir öğrencinin soru sonuçlarını girin.');
  return rows;
}
export function applyGeneralOutcomeRows(state: ExamArchiveState, examId: string, subject: SubjectKey, rows: GeneralOutcomeRows, map: Map<number,string>) {
  if (!state.exams.some(e=>e.id===examId)) throw new Error('Deneme artık arşivde değil.');
  const roster = new Map<string,typeof state.students>();
  for (const s of state.students) {
    if (!s.exams.some(e=>e.examId===examId) || !s.numara) continue;
    const n=s.numara.replace(/^0+(?=\d)/,'');
    const list=roster.get(n)??[]; list.push(s); roster.set(n,list);
  }
  const updates = new Map<string,KazanimResult[]>();
  let preserved=0;
  for (const row of rows) {
    const matches=(roster.get(row.number)??[]).filter(s=>!row.classroom||normalizeClassName(s.sinif)===row.classroom);
    if (matches.length!==1) throw new Error(`${row.number}: Seçili denemede tek bir öğrenci bulunamadı. Şubeyi ve numarayı kontrol edin.`);
    const [s]=matches;
    if(updates.has(s.id)) throw new Error(`${row.number}: Öğrenci birden çok kez girilmiş.`);
    const record=s.exams.find(e=>e.examId===examId)!;
    const expected=record.subjects[subject];
    if (!expected || expected.reported===false || expected.soru<1) throw new Error(`${row.number}: Bu derse ait sınav kaydı yok.`);
    if (row.marks.length!==expected.soru || [...map.keys()].some(q=>q>expected.soru)) throw new Error(`${row.number}: Bu derste ${expected.soru} soru bekleniyor.`);
    if (record.kazanimlar?.some(k=>k.subject===subject)) {preserved++; updates.set(s.id,[]); continue;}
    const items:BranchItems={};
    [...row.marks].forEach((mark,i)=>{if(mark==='D'||mark==='Y'||mark==='B') items[i+1]=mark;});
    if (expected.countsReported!==false) {
      const marks = Object.values(items);
      for (const [symbol,field] of [['D','dogru'],['Y','yanlis'],['B','bos']] as const) {
        const actual=marks.filter(m=>m===symbol).length;
        if(!expected.missingCounts?.includes(field) && (actual>expected[field] || (marks.length===expected.soru && actual!==expected[field])))
          throw new Error(`${row.number}: Soru işaretleri denemedeki doğru, yanlış veya boş toplamıyla uyuşmuyor.`);
      }
    }
    const outcomes=outcomeCounts(items,map,subject);
    if(!outcomes.length) throw new Error(`${row.number}: Ölçülen ve eşleştirilmiş soru yok.`);
    updates.set(s.id,outcomes);
  }
  const changed=updates.size-preserved;
  return { changed, preserved, next:{...state,students:state.students.map(s=>{
    const outcomes=updates.get(s.id);
    return !outcomes?.length?s:{...s,exams:s.exams.map(e=>e.examId===examId?{...e,kazanimlar:[...(e.kazanimlar??[]),...outcomes]}:e)};
  })}};
}
