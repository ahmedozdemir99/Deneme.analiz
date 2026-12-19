import { useMemo, useState } from 'react';
import { type ExamArchiveState, type LowerGrade, type SubjectKey } from '../types/exam';
import { getAttendedExams } from '../utils/analytics';
import { examPresentation } from '../utils/examPresentation';
import { canonicalOutcome, parseGeneralOutcomeRows, parseOutcomeMap, scopedOutcomeCatalog, type GeneralOutcomeRows } from '../utils/outcomeFollowup';
import { OutcomeFeedback, outcomeField } from './OutcomeFeedback';
import { OutcomeMapEditor } from './OutcomeMapEditor';

export interface GeneralOutcomeChange { examId:string; subject:SubjectKey; rows:GeneralOutcomeRows; map:Map<number,string> }
export type SaveGeneralOutcomes=(change:GeneralOutcomeChange)=>{changed:number;preserved:number};

export function GeneralOutcomeFollowup({state, lowerGrade, examId, classroom, subject, onSave, onReportSectionChange, reportLimit, onReportLimitChange}:{
  state:ExamArchiveState;lowerGrade?:LowerGrade;examId:string;classroom:string;subject:SubjectKey|'ALL';onSave?:SaveGeneralOutcomes;
  onReportSectionChange?:(section:string)=>void;reportLimit?:number;onReportLimitChange?:(limit:number)=>void;
}) {
  const grade=lowerGrade??8;
  const {subjects,subjectMap}=examPresentation(lowerGrade);
  const [manualSubject,setManualSubject]=useState<SubjectKey>(subject==='ALL'?'matematik':subject);
  const [mapping,setMapping]=useState('');
  const [answers,setAnswers]=useState('');
  const [message,setMessage]=useState<{error:boolean;text:string}>();
  const [preview,setPreview]=useState<GeneralOutcomeChange>();
  const [loading,setLoading]=useState(false);
  const exam=state.exams.find(e=>e.id===examId);
  const catalogBySubject=useMemo(()=>{
    const known=new Map<SubjectKey,Set<string>>();
    for(const student of state.students) for(const attempt of student.exams) for(const item of attempt.kazanimlar){
      if(!known.has(item.subject)) known.set(item.subject,new Set());
      known.get(item.subject)!.add(item.text);
    }
    return Object.fromEntries(subjects.map(({key})=>[key,scopedOutcomeCatalog(grade,key,[...known.get(key)??[]])])) as Record<SubjectKey,string[]>;
  },[state.students,grade,subjects]);
  const inScope = useMemo(()=>state.students.filter(s=>classroom==='ALL'||s.sinif===classroom),[state.students,classroom]);
  const history = useMemo(()=>{
    const canonicalBySubject=new Map<SubjectKey,Map<string,string>>();
    const validIds=new Set(state.exams.map(e=>e.id));
    return state.students.flatMap(s=>getAttendedExams(s,validIds).map(r=>({ id:s.id,name:s.name,classroom:s.sinif,date:r.examDate,examName:r.examName,examId:r.examId,
      outcomes:r.kazanimlar.filter(k=>subject==='ALL'||k.subject===subject).map(k=>{
        if(!canonicalBySubject.has(k.subject)) canonicalBySubject.set(k.subject,new Map());
        const cache=canonicalBySubject.get(k.subject)!;
        let text=cache.get(k.text);
        if(text===undefined){
          try{text=canonicalOutcome(k.text,grade,catalogBySubject[k.subject]);}catch{text=k.text;}
          cache.set(k.text,text);
        }
        return text===k.text?k:{...k,text};
      })
    })));
  },[state.students,state.exams,subject,grade,catalogBySubject]);
  const rows=useMemo(()=>exam?history.filter(h=>h.examId===exam.id):history,[exam,history]);
  const groupRows=useMemo(()=>exam?rows:[...new Map(history.map(row=>[row.id,row])).values()],[exam,rows,history]);
  const expected = inScope.flatMap(s=>s.exams.filter(e=>e.examId===examId).map(e=>e.subjects[manualSubject]))
    .filter(s=>s.soru>0 && s.reported!==false);
  const max = expected.reduce((a,b)=>Math.max(a,b.soru),0);
  async function readWorkbook(file:File) {
    setLoading(true);setPreview(undefined);setMessage(undefined);
    try {
      const {readGeneralOutcomeWorkbook}=await import('../utils/outcomeWorkbook');
      const data=readGeneralOutcomeWorkbook(await file.arrayBuffer(),file.name);
      if(data.mapping)setMapping(data.mapping);
      if(data.answers)setAnswers(data.answers);
      setMessage({error:false,text:'Dosya okundu. Ders, soru sırası ve eşleştirmeyi kontrol edip önizleyin; henüz arşive yazılmadı.'});
    }catch(e){setMessage({error:true,text:e instanceof Error?e.message:'Soru sonuçları dosyası okunamadı.'});}
    finally{setLoading(false);}
  }
  function prepare(){
    try{
      const map=parseOutcomeMap(mapping,max,grade,catalogBySubject[manualSubject]);
      const rows=parseGeneralOutcomeRows(answers);
      const scoped=new Set(inScope.map(s=>s.numara.replace(/^0+(?=\d)/,'')));
      if(rows.some(r=>!scoped.has(r.number)|| (classroom!=='ALL'&&r.classroom&&classroom!==r.classroom))) throw new Error('Listede seçili şubenin dışında öğrenci var.');
      setPreview({examId,subject:manualSubject,rows: classroom==='ALL'?rows:rows.map(r=>({...r,classroom})),map});setMessage(undefined);
    }catch(e){setPreview(undefined);setMessage({error:true,text:e instanceof Error?e.message:'Eşleştirme okunamadı.'});}
  }
  function save(){
    if(!preview||!onSave)return;
    try{
      const {changed,preserved}=onSave(preview);
      setMessage({error:false,text:`${changed} öğrencinin kazanımları kaydedildi.${preserved?' '+preserved+' öğrencinin mevcut kazanımları korundu.':''} Puan ve netler değiştirilmedi.`});
      setPreview(undefined);setAnswers('');
    }catch(e){setMessage({error:true,text:e instanceof Error?e.message:'Kazanımlar kaydedilemedi.'});}
  }
  if (!state.exams.length) return null;
  return <div className="space-y-3">
    {onSave&&<details className="min-w-0 rounded-xl border border-slate-200 bg-white p-3">
      <summary className="cursor-pointer font-bold text-slate-900">Soru–Kazanım Eşleştir</summary>
      {!exam?<p className="pt-2 text-sm">Eşleştirme için üstten tek bir deneme seçin.</p>:<div className="space-y-3 pt-2">
        <p className="text-sm text-slate-600">{grade}. sınıf · {exam.name}. Sonuç belgesindeki hazır kazanımlar otomatik görünür. Yalnızca net/toplam varsa hangi sorunun eksik olduğunu sistem tahmin etmez; soru sonuçlarını ekleyin.</p>
        <label className="block text-sm font-semibold">Eşleştirilecek ders<select className={outcomeField} value={manualSubject} disabled={loading} onChange={e=>{setManualSubject(e.target.value as SubjectKey);setPreview(undefined);setMapping('');setAnswers('');setMessage(undefined);}}>{subjects.map(s=><option key={s.key} value={s.key}>{s.label}</option>)}</select></label>
        {max>0?<><label className="block text-sm font-semibold">Seçili dersin soru sonuçlarını Excel/CSV’den al
          <input type="file" accept=".xlsx,.xls,.csv" disabled={loading} className={outcomeField} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void readWorkbook(file);}}/>
        </label>
        <p className="text-xs text-slate-600">Dosya: Okul No, Şube, S1, S2… ve isteğe bağlı “Kazanımlar” sayfası (Soru | Kazanım). {loading?'Dosya okunuyor…':''}</p>
        <OutcomeMapEditor catalog={catalogBySubject[manualSubject]} value={mapping} onChange={x=>{setMapping(x);setPreview(undefined);}} max={max}/>
          <label className="block text-sm">Öğrencilerin soru sonuçları <span className="text-slate-500">(Excel’den yapıştırılabilir)</span>
            <textarea className={outcomeField} value={answers} onChange={e=>{setAnswers(e.target.value);setPreview(undefined);}} rows={4} placeholder={`Okul No;Şube;Cevaplar\n501;${grade}-A;DYB-D…`}/>
          </label>
          <p className="text-xs text-slate-600">Her satıra okul numarası, şube ve soru sırasıyla D / Y / B girin. Bilinmeyen soru için <b>-</b> kullanın. Kitapçık sırasını önce eşleştirin. Mevcut kazanımlar korunur.</p>
          <button type="button" className="min-h-11 rounded-lg bg-blue-700 px-3 text-sm font-bold text-white" disabled={loading} onClick={prepare}>Eşleştirmeyi önizle</button>
          {preview&&<div className="rounded border border-blue-200 p-2 text-sm"><p>{preview.rows.length} öğrenci satırı · {preview.map.size} eşleştirilen soru</p>
            <ul className="max-h-36 overflow-auto">{[...preview.map].sort(([a],[b])=>a-b).map(([q,t])=><li key={q}>{q}. soru: {t}</li>)}</ul>
            <button type="button" className="mt-2 min-h-11 rounded-lg bg-blue-700 px-3 text-sm font-bold text-white" onClick={save}>Kazanımları kaydet</button>
          </div>}
        </>:<p className="text-sm">Bu deneme ve şube için seçilen derste soru kaydı yok.</p>}
        {message&&<p role={message.error?'alert':'status'} className={message.error?'text-sm text-red-700':'text-sm text-emerald-700'}>{message.text}</p>}
      </div>}
    </details>}
    <OutcomeFeedback key={classroom} onGroupScopeChange={onReportSectionChange} repeatLimit={reportLimit} onRepeatLimitChange={onReportLimitChange} rows={rows} history={history} scope={`${grade}. sınıf`}
      groupRows={groupRows} groupExamName={exam?.name??'Her öğrencinin son tamamladığı deneme'} initialSection={classroom==='ALL'?undefined:classroom} examName={exam?.name??'Tüm genel denemeler'} subjectLabel={s=>subjectMap[s].label}/>
  </div>;
}
