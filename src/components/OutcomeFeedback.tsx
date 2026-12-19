import { useMemo, useState } from 'react';
import type { KazanimResult, SubjectKey } from '../types/exam';
import { outcomeKey } from '../utils/outcomeFollowup';

export type FeedbackRow={id:string; name:string; classroom:string; outcomes:KazanimResult[]; date?:string; examName?:string};
export const outcomeField='mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const button='inline-flex min-h-11 min-w-0 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 px-1.5 py-2 text-center text-xs leading-tight font-semibold text-blue-900 wrap-break-word hover:bg-blue-100 focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-50 sm:px-3 sm:text-sm';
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
    const doc=win.document;
    doc.open();
    doc.write('<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body></body></html>');
    doc.close();
    doc.title='Kazanım geri bildirimi';
    const style=doc.createElement('style');
    style.textContent=`
      @page { size: A4 portrait; margin: 10mm; }
      * { box-sizing: border-box; }
      body { color: #172435; font: 9pt/1.28 Arial, sans-serif; margin: 0; }
      header { border-bottom: 1pt solid #455a73; padding-bottom: 2mm; margin-bottom: 3mm; }
      h1 { font-size: 16pt; margin: 0 0 1mm; }
      p { margin: 0 0 1mm; overflow-wrap: anywhere; }
      table { table-layout: fixed; border-collapse: collapse; width: 100%; }
      table + table { margin-top: 2mm; }
      thead { display: table-header-group; break-inside: avoid; page-break-inside: avoid; }
      tr { break-inside: avoid; page-break-inside: avoid; }
      th, td { padding: 1.2mm 1.35mm; border: .5pt solid #aeb8c5; }
      thead th { background: #e3ecf6; text-align: center; }
      thead th:first-child, .subject th { text-align: left; }
      .subject, .subject th { break-after: avoid; page-break-after: avoid; }
      .subject th { border-top: 1.2pt solid #455a73; background: #f0f3f6; }
      td:first-child { overflow-wrap: anywhere; }
      td:not(:first-child) { white-space: nowrap; text-align: right; font-variant-numeric: tabular-nums; }
      td:last-child { font-weight: 700; }
      footer { margin-top: 3mm; break-inside: avoid; }
      .teacher-note { white-space: pre-wrap; }
      @media screen {
        body { padding: 12px; max-width: 850px; margin: auto; }
        .table-frame { overflow-x: auto; }
        table { min-width: 480px; }
      }
      @media print { body { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
    `;
    doc.head.append(style);
    const header=doc.createElement('header');
    const heading=doc.createElement('h1');
    heading.textContent='Kazanım geri bildirimi';
    const scopeLine=doc.createElement('p');
    scopeLine.textContent=examName + ' · ' + recipient;
    const summary=doc.createElement('p');
    summary.textContent=`%${limit} altı · ${gaps.length} öncelikli / ${topics.length} ölçülen kazanım`;
    header.append(heading,scopeLine,summary);
    doc.body.append(header);

    if(gaps.length){
      const groups=new Map<SubjectKey,typeof gaps>();
      for(const topic of gaps){
        const group=groups.get(topic.subject);
        if(group) group.push(topic); else groups.set(topic.subject,[topic]);
      }
      const frame=doc.createElement('div');
      frame.className='table-frame';
      for(const [subject,group] of groups){
        const table=doc.createElement('table');
        const widths=doc.createElement('colgroup');
        for(const width of [57,13,10,8,12]){
          const col=doc.createElement('col');
          col.style.width=width+'%'; widths.append(col);
        }
        table.append(widths);
        const heading=table.createTHead();
        const titleRow=heading.insertRow();
        titleRow.className='subject';
        const title=doc.createElement('th');
        title.colSpan=5;
        title.textContent=subjectLabel(subject) + ' · ' + group.length + ' kazanım';
        titleRow.append(title);
        const head=heading.insertRow();
        for(const label of ['Kazanım','Doğru / Toplam','Yanlış','Boş','Başarı']){
          const th=doc.createElement('th');
          th.scope='col'; th.textContent=label; head.append(th);
        }
        const body=table.createTBody();
        for(const topic of group){
          const row=body.insertRow();
          for(const text of [topic.text, topic.correct+'/'+topic.total, String(topic.wrong), String(topic.blank), '%'+format(topic.pct)]){
            row.insertCell().textContent=text;
          }
        }
        frame.append(table);
      }
      doc.body.append(frame);
    }else{
      const empty=doc.createElement('p');
      empty.textContent='Ölçülen kazanımlarda bu eşiğin altında bir sonuç yok.';
      doc.body.append(empty);
    }
    const footer=doc.createElement('footer');
    if(note.trim()){
      const teacherNote=doc.createElement('p');
      teacherNote.className='teacher-note';
      teacherNote.textContent='Öğretmen notu: '+note.trim();
      footer.append(teacherNote);
    }
    const explanation=doc.createElement('p');
    explanation.textContent='Ölçülmeyen kazanımlar bu rapora dahil değildir.';
    footer.append(explanation);
    doc.body.append(footer);
    win.focus();
    win.requestAnimationFrame(()=>{if(!win.closed)win.print();});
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
      <div className="grid grid-cols-3 items-stretch gap-2" role="group" aria-label="Geri bildirim işlemleri">
        <button type="button" className={button} onClick={async()=>{try{await navigator.clipboard.writeText(report);setStatus('Geri bildirim kopyalandı.');}catch{setStatus('Kopyalanamadı. Metni indirebilirsiniz.');}}}>Metni kopyala</button>
        <button type="button" className={button} onClick={download}>Metni indir</button>
        <button type="button" className={button} onClick={print}>Yazdır / PDF</button>
      </div>
      {timeline.size>0&&<details className="rounded bg-slate-50 p-2"><summary className="cursor-pointer text-sm font-semibold">Denemelere göre gelişim</summary>
        <label className="block text-sm">Kazanım<select className={outcomeField} value={topic?.key??''} onChange={e=>setFocus(e.target.value)}>{topics.map(t=><option key={t.key} value={t.key}>{subjectLabel(t.subject)} · {t.text}</option>)}</select></label>
        <ul className="mt-2 text-sm">{[...timeline].sort(([a],[b])=>a.localeCompare(b,'tr')).map(([name,t])=><li key={name}>{name}: {t.correct}/{t.total} doğru (%{format(100*t.correct/t.total)})</li>)}</ul>
      </details>}
    </>}
    {status&&<p role="status" className="text-xs">{status}</p>}
  </section>;
}
