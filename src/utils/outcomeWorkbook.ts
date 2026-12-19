import * as XLSX from 'xlsx';
import { normalizeTurkish } from './examLabels';

const indexOf=(s:string)=>Number(normalizeTurkish(s).match(/^(?:S|SORU)\s*(\d{1,3})$/)?.[1]);

function workbookFromBytes(source:ArrayBuffer,fileName:string) {
  if(!/\.csv$/i.test(fileName)) return XLSX.read(source,{type:'array'});
  const bytes=new Uint8Array(source);
  let csv:string;
  if(bytes[0]===0xff&&bytes[1]===0xfe) csv=new TextDecoder('utf-16le').decode(bytes);
  else if(bytes[0]===0xfe&&bytes[1]===0xff) csv=new TextDecoder('utf-16be').decode(bytes);
  else try {csv=new TextDecoder('utf-8',{fatal:true}).decode(bytes);} catch {csv=new TextDecoder('windows-1254').decode(bytes);}
  return XLSX.read(csv,{type:'string',raw:true});
}

export function readGeneralOutcomeWorkbook(source:ArrayBuffer,fileName:string) {
  const workbook=workbookFromBytes(source,fileName);
  let mapping='';
  const answerBlocks:string[][]=[];
  for(const name of workbook.SheetNames){
    const matrix=XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name],{header:1,defval:'',blankrows:false});
    for(let r=0;r<Math.min(30,matrix.length);r++){
      const h=matrix[r].map(c=>normalizeTurkish(String(c)));
      if(normalizeTurkish(name)==='KAZANIMLAR'){
        if(h[0]!=='SORU'||!['KAZANIM','KAZANIM KODU','OGRENME CIKTISI'].includes(h[1])) continue;
        const found:string[]=[];
        for(const [raw,title] of matrix.slice(r+1)){
          const q=Number(raw); const t=String(title??'').trim();
          if(!t)continue;
          if(!q || !Number.isInteger(q) || q>500) throw new Error('Kazanımlar sayfasında geçersiz soru numarası.');
          found.push(q+': '+t);
        }
        mapping=found.join('\n');break;
      }
      const no=h.findIndex(s=>/^(?:OKUL (?:NO|NUMARASI)|OGRENCI (?:NO|NUMARASI)|NUMARA|NO)$/.test(s));
      if(no<0)continue;
      const classCol=h.findIndex(s=>/^(?:SUBE|SINIF|SINIF SUBE|SINIFI)$/.test(s));
      const qCols=h.map((s,c)=>({q:indexOf(s),c})).filter(({q})=>q>=1&&q<=500);
      if(!qCols.length)continue;
      if(new Set(qCols.map(x=>x.q)).size!==qCols.length) throw new Error('Birden fazla dersin soru sütunları yineleniyor. Yalnızca seçilen dersin sayfasını yükleyin.');
      const count=Math.max(...qCols.map(x=>x.q));
      const rows:string[]=[];
      for(const cells of matrix.slice(r+1)){
        const id=String(cells[no]??'').trim();
        if(!/^\d+$/.test(id))continue;
        const letters=Array<string>(count).fill('-');
        for(const {q,c} of qCols){
          const raw=String(cells[c]??'').trim();
          if(!raw||raw==='-') continue;
          const v=normalizeTurkish(raw);
          const accepted:Record<string,string>={D:'D',DOGRU:'D',Y:'Y',YANLIS:'Y',B:'B',BOS:'B'};
          if(!Object.hasOwn(accepted,v)) throw new Error(`${id} numara · ${q}. soru: D, Y veya B bekleniyor.`);
          letters[q-1]=accepted[v];
        }
        rows.push([id,String(cells[classCol]??'').trim(),letters.join('')].filter(Boolean).join(';'));
      }
      if(rows.length)answerBlocks.push(rows);
      break;
    }
  }
  if(answerBlocks.length>1)throw new Error('Birden fazla sonuç sayfası bulundu. Yalnızca seçili dersin sonuç sayfasını içeren bir dosya kullanın.');
  if(!answerBlocks.length&&!mapping) throw new Error('S1, S2… soru sütunları veya Kazanımlar sayfası bulunamadı.');
  return {answers:answerBlocks[0]?.join('\n')??'',mapping};
}
