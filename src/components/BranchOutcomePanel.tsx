import { OutcomeFeedback } from './OutcomeFeedback';
import { OutcomeMapEditor } from './OutcomeMapEditor';
import { canonicalOutcome, outcomeCounts, parseOutcomeMap, scopedOutcomeCatalog } from '../utils/outcomeFollowup';
import { type LowerGrade } from '../types/exam';
import { examPresentation } from '../utils/examPresentation';
import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import type { BranchExam } from '../utils/branchHistory';
import { branchStudentId } from '../utils/branchHistory';
import type { BranchResult } from '../utils/branchAnalysis';
import { summarizeBranchOutcomes } from '../utils/branchStatistics';
import { normalizeTurkish } from '../utils/examLabels';

const pct = (n: number) => Math.round(n * 1000) / 10;
const field = 'min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const action = 'branch-action border-slate-300 bg-white text-blue-800';
const label = (rate: number) => rate < .5 ? 'Öncelikli eksik' : rate < .7 ? 'Geliştirilmeli' : 'Yeterli';
const recommendation = (rate: number) => rate < .5 ? 'Konu anlatımı ve rehberli örnekler; ardından kısa kontrol testi.' : rate < .7 ? 'Hedefli soru çözümü ve yanlış analizi.' : 'Aralıklı tekrar ve pekiştirme.';
const studentLabel = (row: BranchResult) => [row.name, row.number, row.classroom].filter(Boolean).join(' · ');

export function BranchOutcomePanel({ exam, exams, rows: originalRows, onSave, lowerGrade }: {
  exam: BranchExam; exams: BranchExam[]; rows: BranchResult[]; lowerGrade?:LowerGrade;
  onSave: (results: BranchResult[]) => void;
}) {
  const [studentId, setStudentId] = useState('');
  const [threshold, setThreshold] = useState(70);
  const [topic, setTopic] = useState('');
  const [mapping, setMapping] = useState('');
  const [message, setMessage] = useState('');
  const grade=lowerGrade??8;
  const catalog=useMemo(()=>scopedOutcomeCatalog(grade,exam.subject,exams.filter(e=>e.subject===exam.subject)
    .flatMap(e=>e.results.flatMap(r=>(r.outcomes??[]).map(k=>k.text)))),[grade,exam.subject,exams]);
  function canonicalRow(r:BranchResult) {
    return {...r,outcomes:r.outcomes?.map(k=>{try{return {...k,text:canonicalOutcome(k.text,grade,catalog)};}catch{return k;}})};
  }
  const rows=originalRows.map(canonicalRow);
  const classes=new Set(originalRows.map(r=>r.classroom));
  const scopeLabel=originalRows===exam.results || classes.size!==1 ? `${grade}. sınıf (seçili grup)` : `${[...classes][0]} şubesi`;
  const toFeedback=(r:BranchResult, e:BranchExam)=>({id:branchStudentId(r),name:r.name,classroom:r.classroom,outcomes:r.outcomes??[],date:e.date,examName:e.name});
  const summary = useMemo(() => summarizeBranchOutcomes(rows), [rows]);
  const student = rows.find(row => branchStudentId(row) === studentId);
  const active = student ? [student] : rows;
  const topics = summarizeBranchOutcomes(active);
  const gaps = active.flatMap(row => summarizeBranchOutcomes([row]).filter(t => pct(t.rate) < threshold).map(t => ({ row, ...t })));
  const focus = summary.find(t => normalizeTurkish(t.title) === topic) ?? summary[0];
  const group = focus ? rows.flatMap(row => summarizeBranchOutcomes([row]).filter(t => normalizeTurkish(t.title) === normalizeTurkish(focus.title) && pct(t.rate) < threshold).map(t => ({ row, ...t }))) : [];
  const history = focus ? exams.filter(e => e.subject === exam.subject).slice().sort((a,b) => a.date.localeCompare(b.date)).flatMap(e => {
    const scope = e.results.filter(row => student ? branchStudentId(row) === studentId : originalRows === exam.results || classes.has(row.classroom)).map(canonicalRow);
    const value = summarizeBranchOutcomes(scope).find(t => normalizeTurkish(t.title) === normalizeTurkish(focus.title));
    return value ? [{ exam: e, value }] : [];
  }) : [];
  const missing = exam.results.filter(r => !r.outcomes?.length && Object.keys(r.items ?? {}).length);
  const maxQuestions = exam.results.reduce((n,r) => Math.max(n,r.questionCount),0);
  function saveMapping() {
    try {
      const map = parseOutcomeMap(mapping,maxQuestions,grade,catalog);
      const required = [...new Set(missing.flatMap(row => Object.keys(row.items ?? {}).map(Number)))].sort((a,b)=>a-b);
      const unmapped = required.filter(q=>!map.has(q));
      if (unmapped.length) throw new Error('Eşleştirme bekleyen ölçülmüş sorular: '+unmapped.join(', ')+'.');
      let count=0;
      const results=exam.results.map(row=>{
        if(row.outcomes?.length)return row;
        const outcomes=outcomeCounts(row.items??{},map,exam.subject);
        if(!outcomes.length)return row;
        count++;return {...row,outcomes};
      });
      if (!count) throw new Error('Eşleştirilen sorular için eksik kazanım kaydı bulunmadı.');
      onSave(results); setMessage(count + ' öğrenciye kazanım bilgisi eklendi. Ortak bulut için manuel yedekleyin.'); setMapping('');
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Eşleştirme kaydedilemedi.'); }
  }
  const headers = ['Öğrenci','Numara','Sınıf','Kazanım','Soru','Doğru','Yanlış','Boş','Başarı (%)','Telafi önerisi'];
  const report = gaps.map(t => [t.row.name,t.row.number,t.row.classroom,t.title,t.total,t.correct,t.incorrect,t.blank,pct(t.rate),recommendation(t.rate)]);
  function excel() {
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([headers,...report]),'Kazanım eksikleri');
    XLSX.utils.book_append_sheet(book,XLSX.utils.aoa_to_sheet([['Kazanım','Öğrenci','Soru','Başarı (%)'],...topics.map(t=>[t.title,t.students,t.total,pct(t.rate)])]),'Özet');
    XLSX.writeFile(book,'Kazanim_Eksikleri.xlsx');
  }
  function print() {
    const win = window.open('','_blank');
    if (!win) {setMessage('Yazdırma penceresi engellendi. Açılır pencerelere izin verin.');return;}
    const doc = win.document;
    doc.title = 'Kazanım eksikleri';
    const style = doc.createElement('style');
    style.textContent = 'body{font:12px system-ui;padding:20px}table{border-collapse:collapse;width:100%}td,th{border:1px solid #aaa;padding:6px;text-align:left}tr{break-inside:avoid}@page{size:landscape}';
    doc.head.append(style);
    const h = doc.createElement('h1'); h.textContent = exam.name + ' — Kazanım eksikleri'; doc.body.append(h);
    const p = doc.createElement('p'); p.textContent = exam.date + ' · Başarı eşiği: %' + threshold; doc.body.append(p);
    const table = doc.createElement('table');
    [headers,...report].forEach((r,i) => {const tr = doc.createElement('tr');r.forEach(v=>{const td=doc.createElement(i?'td':'th');td.textContent=String(v);tr.append(td);});table.append(tr);});
    doc.body.append(table);win.focus();win.print();
  }
  return <section className="space-y-4 rounded-lg border border-slate-200 p-3">
    <h3 className="font-bold">Kazanım ve telafi planı</h3>
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="text-sm">Öğrenci / sınıf kapsamı<select className={field} value={studentId} onChange={e=>setStudentId(e.target.value)}><option value="">Seçili grubun tamamı</option>{rows.map(r=><option key={branchStudentId(r)} value={branchStudentId(r)}>{studentLabel(r)}</option>)}</select></label>
      <label className="text-sm">Eksik başarı eşiği<select className={field} value={threshold} onChange={e=>setThreshold(Number(e.target.value))}>{[50,60,70,80,90].map(n=><option key={n} value={n}>%{n} altında</option>)}</select></label>
    </div>
    <p className="text-xs text-slate-600">Yalnızca ölçülmüş kazanımlar gösterilir. Ölçülmeyen kazanımlar eksik kabul edilmez. Oranlar doğru / ölçülen soru sayısıdır. Renkler: %50 altı öncelikli, %50–70 arası geliştirilmeli, %70 ve üzeri yeterli. Seçilen eşik destek listesi ve raporu belirler.</p>
    {topics.map(t=><div key={t.title} className="space-y-1"><div className="flex flex-wrap justify-between gap-1 text-sm"><b>{t.title}</b><span>%{pct(t.rate)} · {label(t.rate)}</span></div><div className="h-2 overflow-hidden rounded bg-slate-200"><div className={'h-full '+(t.rate<.5?'bg-rose-600':t.rate<.7?'bg-amber-500':'bg-emerald-600')} style={{width:pct(t.rate)+'%'}}/></div><p className="text-xs text-slate-600">{t.students} öğrenci · {t.total} ölçülen cevap · {recommendation(t.rate)}</p></div>)}
    {!topics.length && <p className="text-sm">Bu kapsamda ölçülmüş kazanım yok.</p>}
    {summary.length>0 && <div className="space-y-2 border-t pt-3"><label className="text-sm font-semibold">Kazanıma göre destek grubu ve gelişim<select className={field} value={focus ? normalizeTurkish(focus.title):''} onChange={e=>setTopic(e.target.value)}>{summary.map(t=><option key={t.title} value={normalizeTurkish(t.title)}>{t.title}</option>)}</select></label><p className="text-sm">{group.length} öğrenci seçilen eşiğin altında.</p><ul className="space-y-1 text-sm">{group.map(t=><li key={branchStudentId(t.row)}>{studentLabel(t.row)} — %{pct(t.rate)}</li>)}</ul><h4 className="font-semibold text-sm">Denemelere göre kazanım gelişimi</h4><p className="text-xs text-slate-600">Yalnızca aynı ders ve aynı kazanım adı karşılaştırılır; ölçülen soru sayıları değişebilir.</p>{history.map(h=><p key={h.exam.id} className="text-sm">{h.exam.date} · {h.exam.name} · %{pct(h.value.rate)} ({h.value.total} cevap)</p>)}{history.length<2 && <p className="text-sm">Karşılaştırma için en az iki ölçüm gerekir.</p>}</div>}
    <div className="flex flex-wrap gap-2"><button type="button" className={action} disabled={!gaps.length} onClick={excel}>Eksikleri Excel indir</button><button type="button" className={action} disabled={!gaps.length} onClick={print}>Yazdır / PDF kaydet</button></div>
    {missing.length>0 && <details className="border-t pt-3"><summary className="cursor-pointer font-semibold">Soru–kazanım eşleştir ({missing.length} öğrenci)</summary>
      <p className="my-2 text-sm">{grade}. sınıf · {examPresentation(lowerGrade).subjectMap[exam.subject].label}. Dosyada bulunan kazanımlar otomatik kullanılır. Eksik kayıtlar için ölçülen soruları eşleştir. Farklı kitapçıkların soru sırası farklıysa, eşleştirmeden önce aynı sıraya getir.</p>
      <OutcomeMapEditor catalog={catalog} value={mapping} onChange={setMapping} max={maxQuestions}/>
      <button type="button" className={action+' mt-2'} onClick={saveMapping}>Eşleştirmeyi kaydet</button>
    </details>}
    {!missing.length && !summary.length && <p className="text-sm text-slate-600">Bu dosyada yalnızca toplam sonuç bulunuyorsa kazanım çıkarılamaz. Soru bazlı D/Y/B içeren Excel, optik form veya kazanım tablosu içeren PDF yükleyin.</p>}
    <OutcomeFeedback rows={rows.map(r=>toFeedback(r,exam))}
      history={exams.filter(e=>e.subject===exam.subject).flatMap(e=>e.results.filter(r=>originalRows===exam.results||classes.has(r.classroom)).map(r=>toFeedback(canonicalRow(r),e)))}
      scope={scopeLabel} examName={exam.name} subjectLabel={s=>examPresentation(lowerGrade).subjectMap[s].label}/>
    {message && <p role="status" className="text-sm">{message}</p>}
  </section>;
}
