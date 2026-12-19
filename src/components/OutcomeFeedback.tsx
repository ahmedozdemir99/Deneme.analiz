import { useMemo, useState } from 'react';
import type { KazanimResult, SubjectKey } from '../types/exam';
import { outcomeKey } from '../utils/outcomeFollowup';

export type FeedbackRow={id:string; name:string; classroom:string; outcomes:KazanimResult[]; date?:string; examName?:string};
export const outcomeField='mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const button='min-h-11 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-900 disabled:opacity-50';
const format = (n:number) => new Intl.NumberFormat('tr-TR',{maximumFractionDigits:1}).format(n);
const valid=(k:KazanimResult)=>k.soru>0 && k.dogru>=0 && k.yanlis>=0 && k.bos>=0 && k.dogru+k.yanlis+k.bos===k.soru;
const advice=(p:number,blank:number)=>p<50
  ? (blank>0 ? 'Örnek bir soruyu adım adım çöz, ardından boş bıraktığın soruya dön.' : 'Kuralı bir örnek üzerinden tekrar et, sonra iki benzer soru çöz.')
  : 'Yanlışını incele ve bir sonraki derste kısa bir tekrar testiyle kontrol et.';
export function OutcomeFeedback({rows, history=[], scope, examName, subjectLabel, singleStudentId}:{
  rows:FeedbackRow[]; history?:FeedbackRow[]; scope:string;examName:string;subjectLabel:(s:SubjectKey)=>string;singleStudentId?:string;
}) {
  const [student,setStudent]=useState('');
  const [limit,setLimit]=useState(70);
  const [note,setNote]=useState('');
  const [status,setStatus]=useState('');
  const [focus,setFocus]=useState('');
  const eligible=useMemo(()=>[...new Map(rows.filter(r=>r.outcomes.some(valid)).map(r=>[r.id,r])).values()].sort((a,b)=>a.name.localeCompare(b.name,'tr')),[rows]);
  const selected=eligible.find(r=>r.id===(singleStudentId??student));
  const measured=selected?rows.filter(r=>r.id===selected.id):rows;
  const through = (selected?history.filter(r=>r.id===selected.id):history);
  const topics=useMemo(()=>{
    const items=new Map<string,{key:string;subject:SubjectKey;text:string;total:number;correct:number;wrong:number;blank:number}>();
    for(const r of measured) for(const k of r.outcomes.filter(valid)){
      const key=k.subject+':'+outcomeKey(k.text);
      const t=items.get(key)??{key,subject:k.subject,text:k.text,total:0,correct:0,wrong:0,blank:0};
      t.total+=k.soru; t.correct+=k.dogru;t.wrong+=k.yanlis;t.blank+=k.bos;items.set(key,t);
    }
    return [...items.values()].map(t=>({...t,pct:100*t.correct/t.total})).sort((a,b)=>a.pct-b.pct||b.total-a.total);
  },[measured]);
  const gaps=topics.filter(t=>t.pct<limit);
  const recipient=selected?`${selected.name} · ${selected.classroom}`:scope;
  const report=[
    'Kazanım geri bildirimi', examName + ' · ' + recipient,
    `Öncelikli tekrar (%${limit} altı):`,
    ...(gaps.length?gaps.map(t=>`• ${subjectLabel(t.subject)} | ${t.text}: ${t.correct}/${t.total} doğru (%${format(t.pct)}), ${t.wrong} yanlış, ${t.blank} boş. ${advice(t.pct,t.blank)}`):['Ölçülen kazanımlarda bu eşiğin altında bir sonuç yok.']),
    ...(note.trim()?['', 'Öğretmen notu: '+note.trim()]:[]),
    'Ölçülmeyen kazanımlar bu rapora dahil değildir.',
  ].join('\n');
  const topic=topics.find(t=>t.key===focus)??topics[0];
  const timeline=new Map<string,{correct:number;total:number}>();
  if(topic) for(const row of through) {
    const label=(row.date??'')+' · '+(row.examName??'Deneme');
    for(const k of row.outcomes) if(valid(k)&&k.subject+':'+outcomeKey(k.text)===topic.key){
      const t=timeline.get(label)??{correct:0,total:0};t.correct+=k.dogru;t.total+=k.soru;timeline.set(label,t);
    }
  }
  function print(){
    const win=window.open('','_blank');
    if(!win){setStatus('Yazdırma penceresi açılmadı. Metni kopyalayabilir veya indirebilirsiniz.');return;}
    win.opener=null;
    win.document.title='Kazanım geri bildirimi';
    const content=win.document.createElement('main');
    content.style.cssText='font:14px/1.55 system-ui;white-space:pre-wrap;overflow-wrap:anywhere;max-width:48rem;margin:1.5rem auto;padding:0 1rem';
    content.textContent=report;
    win.document.body.append(content);win.focus();win.print();
  }
  function download(){
    const url=URL.createObjectURL(new Blob([report],{type:'text/plain;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='Kazanim_geri_bildirimi.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <section aria-label="Kazanım geri bildirimi" className="min-w-0 space-y-3 rounded-xl border border-blue-200 bg-white p-3 [overflow-wrap:anywhere]">
    <h3 className="font-bold text-slate-900">Kazanım Geri Bildirimi</h3>
    <div className="grid gap-2 sm:grid-cols-2">
      {!singleStudentId&&<label className="text-sm font-semibold">Kime?<select className={outcomeField} value={student} onChange={e=>{setStudent(e.target.value);setNote('');setStatus('');}}>
        <option value="">{scope} özeti</option>{eligible.map(r=><option key={r.id} value={r.id}>{r.name} · {r.classroom}</option>)}
      </select></label>}
      <label className="text-sm font-semibold">Tekrar eşiği<select className={outcomeField} value={limit} onChange={e=>setLimit(Number(e.target.value))}>{[50,60,70,80,90].map(x=><option key={x} value={x}>%{x} altı</option>)}</select></label>
    </div>
    {!topics.length?<p className="text-sm text-slate-600">Bu kapsamda soru bazında ölçülmüş kazanım bulunmuyor. Ölçülmeyen kazanımlar eksik sayılmaz.</p>:<>
      <p className="text-sm text-slate-700">{gaps.length} öncelikli kazanım · {topics.length} ölçülen kazanım. Şube özetinde öğrenci adı listelenmez.</p>
      <label className="block text-sm font-semibold">Öğretmen notu (isteğe bağlı)<textarea className={outcomeField} value={note} onChange={e=>setNote(e.target.value)} maxLength={1200} rows={2}/></label>
      <details className="rounded bg-slate-50 p-2"><summary className="cursor-pointer text-sm font-semibold">Geri bildirimi önizle</summary><p className="mt-2 whitespace-pre-wrap text-sm">{report}</p></details>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} onClick={async()=>{try{await navigator.clipboard.writeText(report);setStatus('Geri bildirim kopyalandı.');}catch{setStatus('Kopyalanamadı. Metni indirebilirsiniz.');}}}>Metni kopyala</button>
        <button type="button" className={button} onClick={download}>Metni indir</button><button type="button" className={button} onClick={print}>Yazdır / PDF</button>
      </div>
      {timeline.size>0&&<details className="rounded bg-slate-50 p-2"><summary className="cursor-pointer text-sm font-semibold">Denemelere göre gelişim</summary>
        <label className="block text-sm">Kazanım<select className={outcomeField} value={topic?.key??''} onChange={e=>setFocus(e.target.value)}>{topics.map(t=><option key={t.key} value={t.key}>{subjectLabel(t.subject)} · {t.text}</option>)}</select></label>
        <ul className="mt-2 text-sm">{[...timeline].sort(([a],[b])=>a.localeCompare(b,'tr')).map(([name,t])=><li key={name}>{name}: {t.correct}/{t.total} doğru (%{format(100*t.correct/t.total)})</li>)}</ul>
      </details>}
    </>}
    {status&&<p role="status" className="text-xs">{status}</p>}
  </section>;
}
