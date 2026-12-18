import { useEffect, useId, useRef, useState } from 'react';
import { FileUp, ScanLine } from 'lucide-react';
import type { BranchExam } from '../utils/branchHistory';
import { examPresentation } from '../utils/examPresentation';
import { normalizeClassName, normalizeTurkish } from '../utils/examLabels';
import { parseOpticalKey, scoreZipGrade, type ZipGradeSize } from '../utils/zipGradeOptical';
import type { LowerGrade, SubjectKey } from '../types/exam';

const field='mt-1 block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm';
const button='branch-action inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold';
const letters='ABCDE';
const formDownloads = [
  { file:'zipgrade-20-dokuzlu-a4.pdf', label:'20 soru · A4’te 9 öğrenci' },
  { file:'zipgrade-20-v2.pdf', label:'20 soru · tek form' },
  { file:'zipgrade-20-cift-v2.pdf', label:'20 soru · sayfada 2 form' },
  { file:'zipgrade-50-v2.pdf', label:'50 soru · okul numaralı' },
  { file:'zipgrade-100-v2.pdf', label:'100 soru · okul numaralı' },
] as const;
const okClass=(raw:string,grade:number)=>{
  if(!raw.trim())return '';
  const value=normalizeClassName(/^\s*[A-ZÇĞİÖŞÜ]+\s*$/iu.test(raw)?grade+'-'+raw.trim():raw);
  return new RegExp('^'+grade+'-[A-ZÇĞİÖŞÜ0-9]{1,6}$','u').test(value)?value:'';
};
interface ReviewSheet {
  id:number; source:string; answers:string; version:string; number:string; name:string; classroom:string; preview?:string; reviewed:boolean; unclearId:boolean;
}

export function ZipGradeOpticalPanel({grade,busy,archive,onSave,active}:{
  grade?:LowerGrade;busy:boolean;archive:BranchExam[];active:boolean;
  onSave:(exam:Omit<BranchExam,'id'>)=>Promise<string>;
}){
  const uid=useId();
  const [size,setSize]=useState<ZipGradeSize>(20);
  const [count,setCount]=useState(20);
  const [subject,setSubject]=useState<SubjectKey>('matematik');
  const [penalty,setPenalty]=useState(3);
  const [examName,setExamName]=useState('');
  const [date,setDate]=useState(()=>new Date().toLocaleDateString('en-CA'));
  const [defaultClass,setDefaultClass]=useState('');
  const [multiple,setMultiple]=useState(false);
  const [keys,setKeys]=useState<Record<string,string>>({});
  const [sheets,setSheets]=useState<ReviewSheet[]>([]);
  const [errors,setErrors]=useState<string[]>([]);
  const [message,setMessage]=useState('');
  const [status,setStatus]=useState('');
  const [scanBusy,setScanBusy]=useState(false);
  const [saving,setSaving]=useState(false);
  const [stream,setStream]=useState<MediaStream|null>(null);
  const [opening,setOpening]=useState(false);
  const [cameraReady,setCameraReady]=useState(false);
  const [capturing,setCapturing]=useState(false);
  const streamRef=useRef<MediaStream|null>(null);
  const requestId=useRef(0);
  const video=useRef<HTMLVideoElement>(null);
  const shotNo=useRef(0);
  const serial=useRef(0);
  const camera=useRef<HTMLInputElement>(null);
  const fileInput=useRef<HTMLInputElement>(null);
  const locked=busy||scanBusy||saving||capturing;
  const activeGrade=grade??8;

  function closeCamera() {
    requestId.current++;
    streamRef.current?.getTracks().forEach(track=>track.stop());
    streamRef.current=null;
    setStream(null);setOpening(false);setCameraReady(false);
  }

  useEffect(()=>{
    if(!active)closeCamera();
    return ()=>{
      requestId.current++;
      streamRef.current?.getTracks().forEach(track=>track.stop());
      streamRef.current=null;
    };
  },[active]);

  useEffect(()=>{
    if(!stream||!video.current)return;
    const player=video.current;
    player.srcObject=stream;
    void player.play().catch(()=>{
      if(streamRef.current!==stream)return;
      closeCamera();
      setMessage('Kamera açılamadı. Telefon Kamerası veya Fotoğraf / PDF Seç seçeneğini kullan.');
    });
    return ()=>{player.srcObject=null;};
  },[stream]);

  async function openCamera(){
    if(locked||opening||streamRef.current)return;
    if(!navigator.mediaDevices?.getUserMedia){camera.current?.click();return;}
    const id=++requestId.current;
    setOpening(true);setMessage('');
    try{
      const next=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1600},height:{ideal:1200}},audio:false});
      if(id!==requestId.current){next.getTracks().forEach(track=>track.stop());return;}
      streamRef.current=next;
      setStream(next);
    }catch{
      if(id===requestId.current)setMessage('Seri kamera açılamadı. Telefon Kamerası veya Fotoğraf / PDF Seç seçeneğini kullan.');
    }finally{
      if(id===requestId.current)setOpening(false);
    }
  }

  async function capture(){
    const player=video.current;
    if(!player||!cameraReady||!player.videoWidth||locked)return;
    setCapturing(true);setMessage('');
    const id=requestId.current;
    try{
      const frame=document.createElement('canvas');
      const scale=Math.min(1,1700/Math.max(player.videoWidth,player.videoHeight));
      frame.width=Math.round(player.videoWidth*scale);frame.height=Math.round(player.videoHeight*scale);
      const context=frame.getContext('2d');
      if(!context)throw new Error('Kamera görüntüsü alınamadı.');
      context.drawImage(player,0,0,frame.width,frame.height);
      const blob=await new Promise<Blob|null>(resolve=>frame.toBlob(resolve,'image/jpeg',.94));
      frame.width=frame.height=1;
      if(!blob)throw new Error('Kamera görüntüsü alınamadı.');
      if(id===requestId.current)await read([new File([blob],'Seri çekim '+(++shotNo.current)+'.jpg',{type:'image/jpeg'})]);
    }catch(e){
      if(id===requestId.current)setMessage(e instanceof Error?e.message:'Form çekilemedi.');
    }finally{setCapturing(false);}
  }

  function identify(number:string) {
    const options=new Map<string,{name:string;classroom:string}>();
    if(number)for(const exam of archive)for(const row of exam.results){
      if(row.number.replace(/^0+(?=\d)/,'')!==number)continue;
      const key=normalizeTurkish(row.name)+'|'+row.classroom;
      options.set(key,row);
    }
    return options.size===1?[...options.values()][0]:undefined;
  }

  async function read(files:File[]) {
    if(!files.length||locked)return;
    setScanBusy(true);setMessage('');setStatus('');
    try{
      const {scanZipGradeFile}=await import('../utils/zipGradeFiles');
      for(const file of files){
        try{
          await scanZipGradeFile(file,size,(page,warning,results,preview)=>{
            const source=file.name+(page>1?' · Sayfa '+page:'');
            if(warning){setErrors(old=>[...old,source+': '+warning]);return;}
            const batch=results.map((sheet,i)=>{
              const identified=identify(sheet.number);
              return {id:++serial.current,source:source+(results.length>1?' · Form '+(i+1):''),answers:sheet.answers,
                version:sheet.version,number:sheet.number,name:identified?.name??'',classroom:defaultClass||identified?.classroom||'',
                preview,reviewed:false,unclearId:sheet.unclearId};
            });
            setSheets(old=>[...old,...batch]);
          });
        }catch(e){setErrors(old=>[...old,file.name+': '+(e instanceof Error?e.message:'Okunamadı.')]);}
      }
      setStatus('Sonraki formu okutabilir veya kuyruktakileri kontrol edebilirsin.');
    }catch(e){setMessage(e instanceof Error?e.message:'Optik okuyucu açılamadı.');}
    finally{setScanBusy(false);}
  }

  function change(id:number,patch:Partial<ReviewSheet>){
    setSheets(old=>old.map(item=>item.id===id?{...item,reviewed:false,...patch}:item));
  }

  function submitReady(sheet:ReviewSheet){
    return !!sheet.name.trim() && !!okClass(sheet.classroom||defaultClass,activeGrade) &&
      (sheet.number.trim()===''||/^\d{1,12}$/.test(sheet.number.trim())) &&
      /^[A-E-]+$/.test(sheet.answers.slice(0,count)) && sheet.answers.length>=count &&
      (!multiple || (letters.includes(sheet.version)&&sheet.version.length===1));
  }

  return <section aria-labelledby={uid} className="min-w-0 rounded-xl border border-blue-200 bg-blue-50/50 p-3 sm:p-4">
    <h2 id={uid} className="flex items-center gap-2 text-base font-bold text-slate-900"><ScanLine aria-hidden="true" className="size-5 shrink-0 text-blue-700"/> ZipGrade Optik Form Oku</h2>
    <p className="my-2 text-sm text-slate-600">Standart ZipGrade V2 formunu fotoğraftan veya PDF’den cihazında oku. El yazısı ad ve şubeyi kontrol edip gir. ZipGrade hesabı ya da ücretli servis gerekmez.</p>
    <section aria-labelledby={uid+'-download'} className="mb-4 rounded-lg border border-slate-200 bg-white p-3">
      <h3 id={uid+'-download'} className="text-sm font-bold text-slate-900">Öğrenciye dağıtmak için boş form indir</h3>
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {formDownloads.map(({file,label})=><a key={file} href={'/optik-formlar/'+file} download={file}
          className={button+' border-blue-200 bg-blue-50 text-center text-blue-900'}>{label} · PDF indir</a>)}
      </div>
      <p className="mt-2 text-xs text-slate-700">Beyaz kâğıda yazdır. A4’ü kesik çizgilerden ayır. Siyah hizalama kareleri kesilmesin. Kesilen formları birer birer okut. Öğrenci adını ve şubesini yazsın; 50 ve 100 soruluk formlarda okul numarasını da kodlasın.</p>
      <p className="mt-1 text-xs text-slate-600">Kaynak: <a href="https://www.zipgrade.com/forms/" target="_blank" rel="noreferrer" className="underline">ZipGrade LLC · özgün V2 formları</a>, <a href="https://creativecommons.org/licenses/by-sa/3.0/" target="_blank" rel="noreferrer" className="underline">CC BY-SA</a>.</p>
    </section>
    <form className="space-y-4" onSubmit={async(e)=>{
      e.preventDefault(); if(locked||!sheets.length)return;
      setMessage('');setStatus('');
      try{
        if(!examName.trim()||!date)throw new Error('Deneme adı ve tarih gerekli.');
        if(!Number.isInteger(count)||count<1||count>size)throw new Error('Soru sayısı form kapasitesine uymuyor.');
        if(sheets.some(sheet=>!sheet.reviewed||!submitReady(sheet)))throw new Error('Tüm formlardaki kimlik, şube ve cevapları doğrula.');
        const unique=new Set<string>();
        const results=sheets.map(sheet=>{
          const keyId=multiple?sheet.version:'single';
          if(!keys[keyId]?.trim())throw new Error(multiple?sheet.version+' kitapçığının anahtarı eksik.':'Cevap anahtarı eksik.');
          const key=parseOpticalKey(keys[keyId],count);
          const classroom=okClass(sheet.classroom||defaultClass,activeGrade);
          const number=sheet.number.trim().replace(/^0+(?=\d)/,'');
          const id=number?'number:'+number:'name:'+normalizeTurkish(sheet.name)+'|'+classroom;
          if(unique.has(id))throw new Error('Aynı öğrenci iki kez eklenmiş: '+sheet.name+'. Fazla formu çıkar veya numarayı düzelt.');
          unique.add(id);
          return scoreZipGrade({name:sheet.name,number,classroom},sheet.answers.slice(0,count),key,penalty);
        });
        closeCamera();
        setSaving(true);
        const saved=await onSave({name:examName.trim(),date,subject,results});
        setStatus(saved);setSheets([]);setErrors([]);
      }catch(e){setMessage(e instanceof Error?e.message:'Arşive eklenemedi.');}
      finally{setSaving(false);}
    }}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="text-sm font-semibold">Form kapasitesi
          <select className={field} value={size} disabled={locked||sheets.length>0} onChange={e=>{const n=Number(e.target.value) as ZipGradeSize;setSize(n);setCount(n);}}>
            <option value={20}>20 soru (tek, çift veya kesilmiş form)</option><option value={50}>50 soru</option><option value={100}>100 soru</option>
          </select>
        </label>
        <label className="text-sm font-semibold">Puanlanacak soru sayısı
          <input className={field} type="number" value={count||''} min={1} max={size} required disabled={locked} onChange={e=>{setCount(Number(e.target.value));setSheets(old=>old.map(row=>({...row,reviewed:false})));}}/>
        </label>
        <label className="text-sm font-semibold">Ders
          <select className={field} value={subject} disabled={locked} onChange={e=>setSubject(e.target.value as SubjectKey)}>{examPresentation(grade).subjects.map(s=><option key={s.key} value={s.key}>{s.label}</option>)}</select>
        </label>
        <label className="text-sm font-semibold">Net kuralı
          <select className={field} value={penalty} disabled={locked} onChange={e=>setPenalty(Number(e.target.value))}>
            <option value={3}>3 yanlış 1 doğruyu götürür</option><option value={4}>4 yanlış 1 doğruyu götürür</option><option value={0}>Yanlışlar doğruyu götürmez</option>
          </select>
        </label>
        <label className="text-sm font-semibold">Deneme adı<input className={field} value={examName} onChange={e=>setExamName(e.target.value)} maxLength={160} required disabled={locked}/></label>
        <label className="min-w-0 text-sm font-semibold">Sınav tarihi<input className={field} type="date" value={date} onChange={e=>setDate(e.target.value)} required disabled={locked}/></label>
        <label className="text-sm font-semibold">Varsayılan şube (isteğe bağlı)
          <input className={field} value={defaultClass} onChange={e=>{setDefaultClass(e.target.value);setSheets(old=>old.map(row=>({...row,reviewed:false})));}}
            placeholder={activeGrade+'-A'} maxLength={12} disabled={locked}/>
        </label>
      </div>
      <div className="space-y-2 rounded-lg bg-white p-3">
        <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
          <input type="checkbox" checked={multiple} disabled={locked} onChange={e=>{setMultiple(e.target.checked);setSheets(old=>old.map(row=>({...row,reviewed:false})));}}/> Farklı kitapçık anahtarları var
        </label>
        {(multiple?[...letters.slice(0,size===20?4:5)]:['single']).map(id=><label key={id} className="block text-sm font-semibold">
          {id==='single'?'Cevap anahtarı (A–E)':'Kitapçık '+id+' anahtarı'}
          <input type="text" autoCapitalize="characters" autoComplete="off" spellCheck={false} className={field+' font-mono uppercase'}
            value={keys[id]??''} onChange={e=>setKeys(old=>({...old,[id]:e.target.value}))} maxLength={size*3} placeholder="Örn. A B C D E" disabled={locked}/>
        </label>)}
        <p className="text-xs text-slate-600">Anahtar 1. sorudan başlar. Çok kitapçık varsa yalnız kullanılan sürümlerin anahtarlarını gir.</p>
      </div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <input type="file" accept="image/*" capture="environment" hidden ref={camera} onChange={e=>{const files=Array.from(e.currentTarget.files??[]);e.currentTarget.value='';void read(files);}}/>
        <input type="file" accept="image/*,application/pdf,.pdf" multiple hidden ref={fileInput} onChange={e=>{const files=Array.from(e.currentTarget.files??[]);e.currentTarget.value='';void read(files);}}/>
        <button type="button" disabled={locked||opening||!!stream} onClick={()=>void openCamera()} className={button+' border-blue-700 bg-blue-700 text-white disabled:opacity-60'}><ScanLine aria-hidden="true" className="size-4"/> {opening?'Kamera açılıyor…':'Seri Çekim Aç'}</button>
        <button type="button" disabled={locked||opening||!!stream} onClick={()=>camera.current?.click()} className={button+' border-blue-200 bg-white text-blue-800'}>Telefon Kamerası</button>
        <button type="button" disabled={locked} onClick={()=>fileInput.current?.click()} className={button+' border-blue-200 bg-white text-blue-800'}><FileUp aria-hidden="true" className="size-4"/> Fotoğraf / PDF Seç</button>
      </div>
      {stream&&<div className="space-y-2 rounded-lg border border-blue-200 bg-white p-2">
        <video ref={video} muted playsInline autoPlay onLoadedData={()=>setCameraReady(true)} aria-label="Seri optik kamera görüntüsü" className="max-h-[55dvh] w-full rounded-md bg-slate-950 object-contain"/>
        <p className="px-1 text-xs text-slate-700">Her seferinde tek kesilmiş formu göster. Altı siyah kare kadraja sığsın.</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button type="button" disabled={locked||!cameraReady} onClick={()=>void capture()} className={button+' border-blue-700 bg-blue-700 text-white disabled:opacity-50'}>Sıradaki Formu Çek</button>
          <button type="button" onClick={closeCamera} className={button+' border-slate-200 bg-white text-slate-800'}>Seri Çekimi Bitir</button>
        </div>
      </div>}
      {scanBusy&&<p role="status" className="text-sm font-semibold text-blue-800">Formlar okunuyor…</p>}
      {errors.length>0&&<div role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950">
        <p className="font-semibold">{errors.length} okuma uyarısı. Okunamayan sayfalar eklenmedi.</p>
        <ul className="max-h-36 list-disc overflow-auto pl-5">{errors.map((error,i)=><li key={i}>{error}</li>)}</ul>
        <button type="button" className={button+' mt-2 border-amber-300 bg-white'} disabled={locked} onClick={()=>setErrors([])}>Uyarıları Kapat</button>
      </div>}
      {sheets.length>0&&<div className="space-y-2">
        <h3 className="font-bold text-slate-900">Formları kontrol et ({sheets.length} sırada, {sheets.filter(s=>s.reviewed).length} doğrulandı)</h3>
        <p className="text-sm text-slate-600">Şüpheli veya çift işaret <b>?</b> ile gösterilir. Cevapları A–E olarak düzelt; boş soru için <b>-</b> yaz.</p>
        {sheets.map(sheet=>{
          const unclear=[...sheet.answers.slice(0,count)].flatMap((c,i)=>c==='?'?[i+1]:[]);
          return <details key={sheet.id} className="rounded-lg border border-slate-200 bg-white" open={sheets.length===1?true:undefined}>
            <summary className="min-h-11 cursor-pointer px-3 py-3 text-sm font-semibold [overflow-wrap:anywhere]">
              {sheets.indexOf(sheet)+1}. {sheet.reviewed?'✓ ':''}{sheet.name||sheet.source} {unclear.length>0?'· '+unclear.length+' şüpheli':''}
            </summary>
            <div className="space-y-3 px-3 pb-3">
              {sheet.preview&&<details><summary className="min-h-11 cursor-pointer py-3 text-sm font-medium text-blue-800">Kaynak görüntüyü göster</summary>
                <img src={sheet.preview} loading="lazy" alt="Optik formun kaynak görüntüsü" className="max-h-80 max-w-full rounded-lg border object-contain"/></details>}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <label className="text-sm font-semibold">Öğrenci adı<input className={field} value={sheet.name} maxLength={120} disabled={locked} onChange={e=>change(sheet.id,{name:e.target.value})}/></label>
                <label className="text-sm font-semibold">Okul numarası{sheet.unclearId?' (belirsiz)':''}<input className={field} inputMode="numeric" value={sheet.number} maxLength={12} disabled={locked} onChange={e=>change(sheet.id,{number:e.target.value,unclearId:false})}/></label>
                <label className="text-sm font-semibold">Şube<input className={field} value={sheet.classroom} placeholder={defaultClass||activeGrade+'-A'} maxLength={12} disabled={locked} onChange={e=>change(sheet.id,{classroom:e.target.value})}/></label>
              </div>
              {multiple&&<label className="block text-sm font-semibold">Kitapçık
                <select className={field} value={letters.includes(sheet.version)&&sheet.version.length===1?sheet.version:''} disabled={locked} onChange={e=>change(sheet.id,{version:e.target.value})}>
                  <option value="">Kitapçığı doğrula</option>{[...letters.slice(0,size===20?4:5)].map(letter=><option key={letter}>{letter}</option>)}
                </select>
              </label>}
              <label className="block text-sm font-semibold">Okunan cevaplar (1–{count||size})
                <textarea className={field+' font-mono tracking-wider'} autoCapitalize="characters" autoComplete="off" spellCheck={false}
                  value={sheet.answers.slice(0,count||size)} rows={Math.ceil((count||size)/28)} disabled={locked}
                  onChange={e=>{
                    const cleaned=e.target.value.toUpperCase().replace(/\s/g,'').slice(0,count||size);
                    change(sheet.id,{answers:cleaned.padEnd(count||size,'?')+sheet.answers.slice(count||size)});
                  }}/>
              </label>
              {unclear.length>0&&<div className="flex flex-wrap gap-2 rounded-lg bg-amber-50 p-2">
                {unclear.map(question=><label key={question} className="text-xs font-semibold text-amber-950">Soru {question}
                  <select className={field} value="?" disabled={locked} onChange={e=>change(sheet.id,{
                    answers:sheet.answers.slice(0,question-1)+e.target.value+sheet.answers.slice(question),
                  })}><option value="?">Seç</option>{[...letters].map(letter=><option key={letter}>{letter}</option>)}<option value="-">Boş</option></select>
                </label>)}
              </div>}
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold">
                  <input type="checkbox" checked={sheet.reviewed} disabled={locked||!submitReady(sheet)} onChange={e=>change(sheet.id,{reviewed:e.target.checked})}/> Bu formu doğruladım
                </label>
                <button type="button" className={button+' border-slate-200 text-slate-700'} disabled={locked} onClick={()=>setSheets(old=>old.filter(i=>i.id!==sheet.id))}>Formu Çıkar</button>
              </div>
            </div>
          </details>;
        })}
      </div>}
      {message&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-800">{message}</p>}
      {status&&!scanBusy&&<p role="status" className="text-sm text-slate-700">{status}</p>}
      <button type="submit" disabled={locked||!sheets.length||sheets.some(s=>!s.reviewed)}
        className={button+' w-full border-blue-700 bg-blue-700 text-white disabled:opacity-50 sm:w-auto'}>{saving?'Kaydediliyor…':`Analiz Et ve Arşive Ekle${sheets.length?' ('+sheets.length+')':''}`}</button>
    </form>
  </section>;
}
