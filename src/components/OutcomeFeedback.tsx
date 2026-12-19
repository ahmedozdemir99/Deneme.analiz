import { useId, useMemo, useRef, useState } from 'react';
import type { KazanimResult, SubjectKey } from '../types/exam';
import { formatOutcomeParticipantSuccess, isMeasuredOutcome, outcomeKey, summarizeMeasuredOutcomes } from '../utils/outcomeFollowup';

export type FeedbackRow={id:string; name:string; classroom:string; outcomes:KazanimResult[]; date?:string; examName?:string};
export const outcomeField='mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const recipientRow='grid min-w-0 grid-cols-[minmax(0,1fr)_min(43%,9rem)] items-center gap-2 p-2';
const button='inline-flex min-h-11 min-w-0 items-center justify-center rounded-lg border border-blue-200 bg-blue-50 px-1.5 py-2 text-center text-xs leading-tight font-semibold text-blue-900 wrap-break-word hover:bg-blue-100 focus-visible:ring-2 focus-visible:ring-blue-600 disabled:opacity-50 sm:px-3 sm:text-sm';
const recipientReportButton=button+' w-full';
const format = (n:number) => new Intl.NumberFormat('tr-TR',{maximumFractionDigits:1}).format(n);
const advice=(p:number,blank:number)=>p<50
  ? (blank>0 ? 'Örnek bir soruyu adım adım çöz, ardından boş bıraktığın soruya dön.' : 'Kuralı bir örnek üzerinden tekrar et, sonra iki benzer soru çöz.')
  : 'Yanlışını incele ve bir sonraki derste kısa bir tekrar testiyle kontrol et.';
const emptyHistory:FeedbackRow[]=[];
export function OutcomeFeedback({rows, history=emptyHistory, scope, examName, subjectLabel, singleStudentId, initialSection, groupRows, groupExamName, onGroupScopeChange, repeatLimit, onRepeatLimitChange}:{
  rows:FeedbackRow[]; history?:FeedbackRow[]; scope:string;examName:string;subjectLabel:(s:SubjectKey)=>string;singleStudentId?:string;initialSection?:string;groupRows?:FeedbackRow[];groupExamName?:string;
  onGroupScopeChange?:(section:string)=>void;repeatLimit?:number;onRepeatLimitChange?:(limit:number)=>void;
}) {
  const [choice,setChoice]=useState(()=>initialSection?'section:'+initialSection:'');
  const [pickerOpen,setPickerOpen]=useState(false);
  const [expandedSection,setExpandedSection]=useState<string|null>(null);
  const pickerId=useId();
  const pickerButton=useRef<HTMLButtonElement>(null);
  const [localLimit,setLocalLimit]=useState(70);
  const limit=repeatLimit??localLimit;
  const setLimit=onRepeatLimitChange??setLocalLimit;
  const [draft,setDraft]=useState({recipientKey:'',text:''});
  const [status,setStatus]=useState('');
  const [focus,setFocus]=useState('');
  const eligible=useMemo(()=>{
    const students=new Map<string,FeedbackRow>();
    for(const row of history) students.set(row.id,row);
    for(const row of rows) students.set(row.id,row);
    return [...students.values()].sort((a,b)=>a.name.localeCompare(b.name,'tr'));
  },[rows,history]);
  const sections=useMemo(()=>{
    const names=new Set(eligible.map(row=>row.classroom || ''));
    if(initialSection)names.add(initialSection);
    return [...names].sort((a,b)=>a.localeCompare(b,'tr',{numeric:true}));
  },[eligible,initialSection]);
  const gradeLabels=new Set(sections.map(name=>/^([5-8])(?!\d)/.exec(name)?.[1]).filter(Boolean));
  const gradeLabel=gradeLabels.size===1?`${[...gradeLabels][0]}. sınıf`:scope;
  const studentId=singleStudentId ?? (choice.startsWith('student:') ? choice.slice(8) : undefined);
  const selected=eligible.find(row=>row.id===studentId);
  const section=studentId===undefined && choice.startsWith('section:')
    ? sections.find(name=>name===choice.slice(8)) : undefined;
  const selectedId=singleStudentId ?? selected?.id;
  const effectiveChoice=section ? 'section:'+section : selected ? 'student:'+selected.id : '';
  const recipientKey=JSON.stringify([scope,effectiveChoice,selectedId??null]);
  const note=draft.recipientKey===recipientKey?draft.text:'';
  const useParticipantRatio=selectedId===undefined && groupRows!==undefined;
  const source=useParticipantRatio?groupRows:rows;
  const measured=useMemo(()=>selectedId!==undefined?source.filter(row=>row.id===selectedId)
    :section?source.filter(row=>row.classroom===section):source,[source,section,selectedId]);
  const through=useMemo(()=>selectedId!==undefined?history.filter(row=>row.id===selectedId)
    :section?history.filter(row=>row.classroom===section):history,[history,section,selectedId]);
  const participantCount=useMemo(()=>new Set(measured.map(row=>row.id)).size,[measured]);
  const topics=useMemo(()=>{
    const totals=summarizeMeasuredOutcomes(measured);
    if(!useParticipantRatio || !participantCount)return totals;
    return totals.map(t=>({...t,pct:100*t.correctStudentCount/participantCount}))
      .sort((a,b)=>a.correctStudentCount-b.correctStudentCount || b.total-a.total);
  },[measured,participantCount,useParticipantRatio]);
  const gaps=topics.filter(t=>t.pct<limit);
  const recipient=selected?`${selected.name} · ${selected.classroom}`:section?`${section} şubesi`:scope;
  // Gaps are already sorted from lowest success; keep the first priority for each lesson.
  const seenSubjects=new Set<SubjectKey>();
  const isGroupReport=selectedId===undefined;
  const participationLine=useParticipantRatio ? participantCount+' katılımcı' : '';
  const reportExamName=useParticipantRatio ? groupExamName??examName : examName;
  const studentRatio=(correct:number)=>formatOutcomeParticipantSuccess(correct,participantCount);
  const groupLabel=section?'Şube':'Sınıf düzeyi';
  const lessonPriorities=isGroupReport?gaps.filter(item=>{
    if(seenSubjects.has(item.subject))return false;
    seenSubjects.add(item.subject);
    return true;
  }):[];
  const classInstruction='Öncelikli kazanımı bir örnek üzerinden yeniden anlatın, ardından kısa bir kontrol sorusuyla pekiştirin.';
  const report=[
    'Kazanım geri bildirimi', reportExamName + ' · ' + recipient,
    ...(participationLine?[participationLine]:[]),
    `Öncelikli tekrar (%${limit} altı):`,
    ...(gaps.length?gaps.map(t=>`• ${subjectLabel(t.subject)} | ${t.text}: ${useParticipantRatio ? studentRatio(t.correctStudentCount)+' öğrenci doğru yaptı.' : t.correct+'/'+t.total+' doğru (%'+format(t.pct)+'), '+t.wrong+' yanlış, '+t.blank+' boş.'+(isGroupReport?'':' '+advice(t.pct,t.blank))}`):['Ölçülen kazanımlarda bu eşiğin altında bir sonuç yok.']),
    ...(lessonPriorities.length?['',groupLabel+' için tekrar önerisi: '+classInstruction]:[]),
    ...(note.trim()?['', 'Öğretmen notu: '+note.trim()]:[]),
    'Ölçülmeyen kazanımlar bu rapora dahil değildir.',
  ].join('\n');
  const topic=topics.find(t=>t.key===focus)??topics[0];
  const timeline=new Map<string,{correct:number;total:number}>();
  if(topic) for(const row of through) {
    const label=(row.date??'')+' · '+(row.examName??'Deneme');
    for(const k of row.outcomes) if(isMeasuredOutcome(k)&&k.subject+':'+outcomeKey(k.text)===topic.key){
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
      td:not(:first-child) { white-space: nowrap; text-align: center; vertical-align: middle; font-variant-numeric: tabular-nums; }
      td:last-child { font-weight: 700; }
      .group-print tbody td { padding-block: .85mm; }
      .report-success-pair { display: inline-grid; grid-template-columns: repeat(2, 13mm); align-items: center; gap: 1mm; white-space: nowrap; }
      .report-success-pair span { display: inline-flex; width: 13mm; height: 4.6mm; align-items: center; justify-content: center; padding: 0 .4mm; border: .55pt solid; border-radius: 1.5mm; font-size: 8pt; font-weight: 700; line-height: 1.1; text-align: center; }
      .report-success-percent { color: #193957; background: #edf4fb; border-color: #a8bdd4 !important; }
      .report-success-count { color: #4c2677; background: #f4effb; border-color: #c7b5df !important; }
      .report-success-label { display: block; color: #35465a; font-size: 8pt; font-weight: 400; }
      footer { margin-top: 3mm; break-inside: avoid; }
      .teacher-note { white-space: pre-wrap; }
      @media screen {
        body { padding: 12px; max-width: 850px; margin: auto; }
        .table-frame { overflow-x: auto; }
        table { min-width: 480px; }
        table.group-print { min-width: 0; }
        .group-print col:last-child { width: max(22%, 31mm) !important; }
      }
      @media print { body { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
    `;
    doc.head.append(style);
    const header=doc.createElement('header');
    const heading=doc.createElement('h1');
    heading.textContent='Kazanım geri bildirimi';
    const scopeLine=doc.createElement('p');
    scopeLine.textContent=reportExamName + ' · ' + recipient + (participationLine?' · '+participationLine:'');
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
        if(useParticipantRatio) table.className='group-print';
        const labels=useParticipantRatio?['Kazanım','Başarı']:['Kazanım','Doğru / Toplam','Yanlış','Boş','Başarı'];
        const widths=doc.createElement('colgroup');
        for(const width of useParticipantRatio?[78,22]:[57,13,10,8,12]){
          const col=doc.createElement('col');
          col.style.width=width+'%'; widths.append(col);
        }
        table.append(widths);
        const heading=table.createTHead();
        const titleRow=heading.insertRow();
        titleRow.className='subject';
        const title=doc.createElement('th');
        title.colSpan=labels.length;
        title.textContent=subjectLabel(subject) + ' · ' + group.length + ' kazanım';
        titleRow.append(title);
        const head=heading.insertRow();
        for(const label of labels){
          const th=doc.createElement('th');
          th.scope='col'; th.textContent=label;
          if(useParticipantRatio && label==='Başarı'){
            const hint=doc.createElement('span');
            hint.className='report-success-label';
            hint.textContent='Doğru yapan / Katılan';
            th.append(hint);
          }
          head.append(th);
        }
        const body=table.createTBody();
        for(const topic of group){
          const row=body.insertRow();
          row.insertCell().textContent=topic.text;
          if(useParticipantRatio){
            const cell=row.insertCell();
            const percent=doc.createElement('span');
            percent.className='report-success-percent';
            percent.textContent='%'+format(topic.pct);
            const count=doc.createElement('span');
            count.className='report-success-count';
            count.textContent=topic.correctStudentCount+'/'+participantCount;
            const pair=doc.createElement('span');
            pair.className='report-success-pair';
            pair.append(percent,count);
            cell.append(pair);
          }else{
            for(const value of [topic.correct+'/'+topic.total,String(topic.wrong),String(topic.blank),'%'+format(topic.pct)]){
              row.insertCell().textContent=value;
            }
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
    if(lessonPriorities.length){
      const guidance=doc.createElement('p');
      guidance.textContent=groupLabel+' için tekrar önerisi: '+classInstruction;
      footer.append(guidance);
    }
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
  function chooseRecipient(value:string){
    setChoice(value);
    setDraft({recipientKey:'',text:''});
    setFocus('');
    setStatus('');
    setPickerOpen(false);
    pickerButton.current?.focus();
    if(value==='')onGroupScopeChange?.('ALL');
    else if(value.startsWith('section:'))onGroupScopeChange?.(value.slice(8));
  }
  async function shareStudentFeedback(){
    if(!selected)return;
    const payload={title:'Kazanım geri bildirimi',text:report};
    if(typeof navigator.share==='function' &&
      (typeof navigator.canShare!=='function' || navigator.canShare(payload))){
      try{await navigator.share(payload);return;}
      catch(error){if(error instanceof DOMException && error.name==='AbortError')return;}
    }
    try{
      await navigator.clipboard.writeText(report);
      setStatus('Yalnızca seçili öğrencinin raporu kopyalandı. İstediğiniz mesaja yapıştırabilirsiniz.');
    }catch{
      setStatus('Paylaşım açılamadı. Metni indirebilir veya Yazdır / PDF ile kaydedebilirsiniz.');
    }
  }
  function download(){
    const url=URL.createObjectURL(new Blob([report],{type:'text/plain;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='Kazanim_geri_bildirimi.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  return <section aria-label="Kazanım geri bildirimi" className="min-w-0 space-y-3 rounded-xl border border-blue-200 bg-white p-3 [overflow-wrap:anywhere]">
    <h3 className="font-bold text-slate-900">Kazanım Geri Bildirimi</h3>
    <div className="grid gap-2 sm:grid-cols-2">
      {!singleStudentId&&<div className="min-w-0">
        <span className="text-sm font-semibold">Kime?</span>
        <button ref={pickerButton} type="button" aria-expanded={pickerOpen} aria-controls={pickerId}
          aria-label={'Kime? '+(effectiveChoice?recipient:scope+' özeti')}
          onClick={()=>setPickerOpen(open=>!open)}
          className={outcomeField+' flex items-center justify-between gap-2 text-left font-semibold'}>
          <span className="min-w-0 break-words">{effectiveChoice?recipient:scope+' özeti'}</span>
          <span aria-hidden="true" className="shrink-0">{pickerOpen?'▴':'▾'}</span>
        </button>
      </div>}
      <label className="text-sm font-semibold">Tekrar eşiği<select className={outcomeField} value={limit} onChange={e=>setLimit(Number(e.target.value))}>{[50,60,70,80,90].map(x=><option key={x} value={x}>%{x} altı</option>)}</select></label>
    </div>
    {!singleStudentId&&<div id={pickerId} hidden={!pickerOpen} className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2">
      {pickerOpen&&<>
        {onGroupScopeChange&&<p className="px-2 text-xs text-slate-600">Şube raporu seçimi alttaki kazanım tablosunu da günceller.</p>}
        <div className={recipientRow+' rounded-lg border border-transparent'}>
          <h4 className="min-w-0 px-1 font-semibold text-slate-900">{gradeLabel}</h4>
          <button type="button" className={recipientReportButton} aria-pressed={!effectiveChoice} onClick={()=>chooseRecipient('')}>
            {scope} özeti
          </button>
        </div>
        {sections.map((name,index)=>{
          const expanded=expandedSection===name;
          const sectionId=`${pickerId}-section-${index}`;
          const students=eligible.filter(row=>(row.classroom || '')===name);
          const groupName=name?`${name} şubesi`:'Şubesi belirtilmemiş';
          return <div key={name} className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <div className={recipientRow}>
              <button type="button" aria-expanded={expanded} aria-controls={sectionId}
                aria-label={groupName+' öğrencileri'}
                onClick={()=>setExpandedSection(expanded?null:name)}
                className={'inline-flex min-h-11 min-w-0 items-center gap-2 rounded px-1 text-left text-sm font-semibold text-slate-900 hover:bg-slate-50'+(name?'':' col-span-2')}>
                <span aria-hidden="true">{expanded?'▾':'▸'}</span>
                <span className="min-w-0 break-words">{groupName}</span>
                <span className="sr-only"> · {students.length} öğrenci</span>
              </button>
              {name&&<button type="button" className={recipientReportButton}
                aria-label={groupName+' raporu'} aria-pressed={section===name}
                onClick={()=>chooseRecipient('section:'+name)}>Şube raporu</button>}
            </div>
            <div id={sectionId} hidden={!expanded} className="border-t border-slate-100 px-2 pb-1">
              {expanded&&(students.length?<ul className="divide-y divide-slate-100">
                {students.map(row=><li key={row.id}>
                  <button type="button" aria-pressed={selected?.id===row.id}
                    onClick={()=>chooseRecipient('student:'+row.id)}
                    className="min-h-11 w-full rounded px-2 text-left text-sm font-medium text-blue-900 hover:bg-blue-50">{row.name}</button>
                </li>)}
              </ul>:<p className="p-2 text-sm text-slate-600">Bu şubede listelenecek öğrenci yok.</p>)}
            </div>
          </div>;
        })}
      </>}
    </div>}
    {participationLine&&<p className="text-sm font-semibold text-blue-900">{recipient} · {participationLine}</p>}
    {!topics.length?<p className="text-sm text-slate-600">Bu kapsamda soru bazında ölçülmüş kazanım bulunmuyor. Ölçülmeyen kazanımlar eksik sayılmaz.</p>:<>
      <p className="text-sm text-slate-700">{gaps.length} öncelikli kazanım · {topics.length} ölçülen kazanım. Şube özetinde öğrenci adı listelenmez.</p>
      {section&&!participationLine&&<p className="text-sm font-semibold text-blue-900">{section} şubesi · {examName}</p>}
      {useParticipantRatio&&<p className="text-xs text-slate-600">Başarı ölçütü: Doğru yapan / Katılan</p>}
      {lessonPriorities.length>0&&<details className="rounded-lg border border-blue-100 bg-blue-50/60 px-3 py-2 text-sm">
        <summary className="cursor-pointer font-semibold text-blue-900">Ders ders ilk tekrar öncelikleri</summary>
        <ul className="mt-2 space-y-2">
          {lessonPriorities.map(item=><li key={item.key}>
            <strong>{subjectLabel(item.subject)} · {useParticipantRatio?studentRatio(item.correctStudentCount):'%'+format(item.pct)}</strong>
            <span className="block text-slate-700">{item.text}</span>
          </li>)}
        </ul>
        <p className="mt-2 text-slate-700">{classInstruction}</p>
      </details>}
      <label className="block text-sm font-semibold">Öğretmen notu (isteğe bağlı)<textarea className={outcomeField} value={note} onChange={e=>setDraft({recipientKey,text:e.target.value})} maxLength={1200} rows={2}/></label>
      <details className="rounded bg-slate-50 p-2"><summary className="cursor-pointer text-sm font-semibold">Geri bildirimi önizle</summary><p className="mt-2 whitespace-pre-wrap text-sm">{report}</p></details>
      <div className="grid grid-cols-3 items-stretch gap-2" role="group" aria-label="Geri bildirim işlemleri">
        <button type="button" className={button} onClick={async()=>{try{await navigator.clipboard.writeText(report);setStatus('Geri bildirim kopyalandı.');}catch{setStatus('Kopyalanamadı. Metni indirebilirsiniz.');}}}>Metni kopyala</button>
        <button type="button" className={button} onClick={download}>Metni indir</button>
        <button type="button" className={button} onClick={print}>Yazdır / PDF</button>
      </div>
      {selected&&<button type="button" className={button+' w-full'} onClick={()=>void shareStudentFeedback()}>
        Öğrenci raporunu paylaş
      </button>}
      {timeline.size>0&&<details className="rounded bg-slate-50 p-2"><summary className="cursor-pointer text-sm font-semibold">Denemelere göre gelişim</summary>
        <label className="block text-sm">Kazanım<select className={outcomeField} value={topic?.key??''} onChange={e=>setFocus(e.target.value)}>{topics.map(t=><option key={t.key} value={t.key}>{subjectLabel(t.subject)} · {t.text}</option>)}</select></label>
        <ul className="mt-2 text-sm">{[...timeline].sort(([a],[b])=>a.localeCompare(b,'tr')).map(([name,t])=><li key={name}>{name}: {t.correct}/{t.total} doğru (%{format(100*t.correct/t.total)})</li>)}</ul>
      </details>}
    </>}
    {status&&<p role="status" className="text-xs">{status}</p>}
  </section>;
}
