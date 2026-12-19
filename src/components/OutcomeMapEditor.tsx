import { useState } from 'react';
import { outcomeField } from './OutcomeFeedback';

export function OutcomeMapEditor({catalog, value, onChange, max}:{
  catalog:string[];value:string;onChange:(value:string)=>void;max:number;
}){
  const [question,setQuestion]=useState(1);
  const [search,setSearch]=useState('');
  const [chosen,setChosen]=useState('');
  const n=(t:string)=>t.toLocaleLowerCase('tr');
  const available=catalog.filter(t=>n(t).includes(n(search)));
  const choice=available.includes(chosen)?chosen:'';
  function add(){
    if(!choice||!Number.isInteger(question)||question<1||question>max)return;
    const lines=value.split(/\r?\n/).filter(line=>line.trim()&&Number(line.match(/^\s*(\d+)\s*[:;=\t]/)?.[1])!==question);
    onChange([...lines,`${question}: ${choice}`].join('\n'));
    setQuestion(Math.min(max,question+1));
  }
  return <div className="space-y-2">
    {catalog.length>0&&<div className="space-y-2 rounded-lg bg-slate-50 p-2">
      <label className="block text-sm">Kazanım kodu veya adı ara<input className={outcomeField} value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <label className="block text-sm">Sınıf ve derse uygun kazanımlar<select className={outcomeField} value={choice} onChange={e=>setChosen(e.target.value)}><option value="">Kazanım seçin ({available.length})</option>{available.map(t=><option key={t}>{t}</option>)}</select></label>
      <div className="flex flex-wrap items-end gap-2"><label className="w-24 text-sm">Soru no<input className={outcomeField} type="number" min={1} max={max} value={question} onChange={e=>setQuestion(Number(e.target.value))}/></label>
      <button className="min-h-11 rounded-lg border border-blue-200 bg-white px-3 text-sm font-semibold text-blue-900 disabled:opacity-50" type="button" disabled={!choice||!Number.isInteger(question)||question<1||question>max} onClick={add}>Soruya bağla</button></div>
    </div>}
    <label className="block text-sm">Soru–kazanım listesi <span className="text-slate-500">(elle de yazılabilir)</span><textarea className={outcomeField} rows={5} value={value} onChange={e=>onChange(e.target.value)} placeholder={'1: Kazanım kodu veya adı\n2: Kazanım kodu veya adı'}/></label>
  </div>;
}
