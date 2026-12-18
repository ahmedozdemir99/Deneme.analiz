import type { BranchItems, BranchResult } from './branchAnalysis';

type Point = [number, number];
type Grid = Point[][];
const rows = (xs: number[], ys: number[]): Grid => ys.map(y => xs.map(x => [x, y]));
const range = (start: number, gap: number, count: number) => Array.from({length: count}, (_, i) => start + i * gap);
const lower100 = [471,497,523,549.4,575.3,601.3,627.2,653.1,679.6,705.6,746.2,772.7,798.7,825.2,851.1,877,903.5,929.5,956,982];
const right100 = [194.7,220.6,246.5,273.1,299,324.9,350.8,376.8,403.3,429.2,...lower100];
const xs20 = range(310.3,22.7,5), ys20 = range(449.2,30.22,10);
const xs100id = [215.2,236.5,257.8,279.8,300.5,321.6,343.2,364.5,386];
const ys100id = [204.1,227.7,251.3,276,299.6,324.3,348.5,372.1,396.8,421];
const ys50id = [325.3,351.3,378,404.7,431.3,458,485.3,512,538.7,564.7];

export const zipGradeForms = {
  20: {
    rect: [255.3,326.4,596.1,767.8], middle: [570.5,570.5], marker:16, radius:8.7,
    answers:[...rows(xs20,ys20),...rows(range(474.1,22.7,5),ys20)],
    id:[] as Grid, digits:'', versions:rows(range(408.8,33.7,4),[747])[0],
    dark:[[461,765],[477,764],[493,764],[469,771],[485,771]],
    light:[[469,764],[485,764],[477,771],[493,771]],
  },
  50: {
    rect:[166,205.5,682,909.5], middle:[558,558], marker:17, radius:8.2,
    answers:[
      ...rows([248,271.3,294,316.7,339.3],[618.7,645.3,672,698.7,725.3,752,778.7,806,832.7,858.7]),
      ...rows([394,416,438.7,462,484.7],[324.7,350.7,377.3,404,431.3,457.3,484.7,511.3,538,564]),
      ...rows([394,416.7,439.3,462,485.3],[618,644.7,670.7,698,725.3,750.7,778,804.7,832,858]),
      ...rows([538,560.7,582.7,606.7,629.3],ys50id),
      ...rows([538,560.7,583.3,606,628.7],[618.7,645.3,671.3,698.7,725.3,751.3,778.7,805.3,832,858.7]),
    ],
    id: [248,270.7,294,316.7,339.3].map(x => ys50id.map(y => [x,y] as Point)),
    digits:'1234567890', versions:range(323.3,33.33,5).map(y=>[180.7,y] as Point),
    dark:[[671,726],[684,750],[671,762],[684,776],[369,301],[512,593],[369,881]],
    light:[[684,740],[671,750],[684,762],[671,776]],
  },
  100: {
    rect:[101.2,109.4,769.8,1010], middle:[560.5,560.5], marker:22, radius:8.2,
    answers:[
      ...rows([216.4,239,261.5,284.6,307.8],lower100),
      ...rows([359.5,382.7,405.2,428.3,450.9],lower100),
      ...rows([502,524.6,547.7,570.2,593.4],right100),
      ...rows([644.5,667.1,689.6,712.7,735.3],right100),
    ],
    id:xs100id.map(x => ys100id.map(y => [x,y] as Point)),
    digits:'0123456789', versions:range(202.9,24.175,5).map(y=>[433.8,y] as Point),
    dark:[[97,740],[116,757],[97,776],[116,794],[97,811],[116,811],[476,173],[619,173],[333,450],[476,1003]],
    light:[[116,740],[97,757],[116,776],[97,793]],
  },
};
export type ZipGradeSize = keyof typeof zipGradeForms;
type Template = (typeof zipGradeForms)[ZipGradeSize];

export type GrayImage = { width: number; height: number; data: Uint8Array };
export type OpticalFrame = { corners: Point[]; score: number };
export type OpticalSheet = { answers: string; version: string; number: string; unclearId: boolean; corners: Point[] };

export function grayImage(image: ImageData): GrayImage {
  const data = new Uint8Array(image.width * image.height);
  for(let i=0;i<data.length;i++) {
    const at=i*4, alpha=image.data[at+3]/255;
    data[i]=Math.round((image.data[at]*.299+image.data[at+1]*.587+image.data[at+2]*.114)*alpha+255*(1-alpha));
  }
  return {width:image.width,height:image.height,data};
}

function sample(image: GrayImage, [x,y]: Point) {
  x=Math.round(x); y=Math.round(y);
  return x >= 0 && y >= 0 && x < image.width && y < image.height ? image.data[y*image.width+x] : 255;
}
const distance = (a:Point,b:Point) => Math.hypot(a[0]-b[0],a[1]-b[1]);
type Tag = { p: Point; size: number; quality: number };

// Only filled square components are candidates; circles, text and connected rulers are rejected.
function tags(image: GrayImage): Tag[] {
  const {width:w,height:h,data}=image, seen=new Uint8Array(data.length), queue=new Int32Array(data.length);
  const result:Tag[]=[];
  const min=Math.max(5, Math.min(w,h)*.006), max=Math.min(w,h)*.09;
  // Adapt modestly to a dark photo, but don't let a gray page become foreground.
  let total=0, count=0;
  for(let i=0;i<data.length;i+=79){total+=data[i];count++;}
  const limit=Math.max(48,Math.min(118,total/count*.49));
  for(let i=0;i<data.length;i++){
    if(seen[i]||data[i]>=limit)continue;
    let head=0,tail=1,minX=w,maxX=0,minY=h,maxY=0,sx=0,sy=0;
    queue[0]=i;seen[i]=1;
    while(head<tail){
      const at=queue[head++],x=at%w,y=(at-x)/w;
      minX=Math.min(x,minX);maxX=Math.max(x,maxX);minY=Math.min(y,minY);maxY=Math.max(y,maxY);sx+=x;sy+=y;
      if(x>0 && !seen[at-1] && data[at-1]<limit){seen[at-1]=1;queue[tail++]=at-1;}
      if(x<w-1 && !seen[at+1] && data[at+1]<limit){seen[at+1]=1;queue[tail++]=at+1;}
      if(y>0 && !seen[at-w] && data[at-w]<limit){seen[at-w]=1;queue[tail++]=at-w;}
      if(y<h-1 && !seen[at+w] && data[at+w]<limit){seen[at+w]=1;queue[tail++]=at+w;}
    }
    const bw=maxX-minX+1,bh=maxY-minY+1, fill=tail/(bw*bh), ratio=Math.min(bw,bh)/Math.max(bw,bh);
    if(bw>=min && bh>=min && bw<=max && bh<=max && fill>.45 && ratio>.59)
      result.push({p:[sx/tail,sy/tail],size:Math.sqrt(tail),quality:(fill*.5+ratio*.5)*Math.sqrt(tail)});
  }
  return result.sort((a,b)=>b.quality-a.quality).slice(0,42);
}

/** Perspective mapping from a unit square to clockwise photograph corners. */
function mapper([A,B,C,D]:Point[]) {
  const dx1=B[0]-C[0], dx2=D[0]-C[0], dx3=A[0]-B[0]+C[0]-D[0];
  const dy1=B[1]-C[1], dy2=D[1]-C[1], dy3=A[1]-B[1]+C[1]-D[1];
  const det=dx1*dy2-dx2*dy1;
  if(Math.abs(det)<.001)return undefined;
  const g=(dx3*dy2-dx2*dy3)/det,h=(dx1*dy3-dx3*dy1)/det;
  if(Math.abs(g)>.75 || Math.abs(h)>.75 || 1+g+h<.35)return undefined;
  return (u:number,v:number):Point => {
    const z=1+g*u+h*v;
    return [(A[0]+(B[0]-A[0]+g*B[0])*u+(D[0]-A[0]+h*D[0])*v)/z,
      (A[1]+(B[1]-A[1]+g*B[1])*u+(D[1]-A[1]+h*D[1])*v)/z];
  };
}
function project(template:Template,corners:Point[]) {
  const map=mapper(corners);
  const [x0,y0,x1,y1]=template.rect;
  return map && ((x:number,y:number)=> map((x-x0)/(x1-x0),(y-y0)/(y1-y0)));
}

export function locateZipGrade(image:GrayImage,size:ZipGradeSize):OpticalFrame[] {
  const template=zipGradeForms[size], candidates=tags(image), n=candidates.length;
  const [x0,y0,x1,y1]=template.rect;
  const wantedWidth=(x1-x0)/template.marker,wantedHeight=(y1-y0)/template.marker;
  const found:OpticalFrame[]=[];
  for(let a=0;a<n-3;a++)for(let b=a+1;b<n-2;b++)for(let c=b+1;c<n-1;c++)for(let d=c+1;d<n;d++){
    const set=[candidates[a],candidates[b],candidates[c],candidates[d]];
    const avg=set.reduce((s,t)=>s+t.size,0)/4;
    if(set.some(t=>t.size/avg<.61||t.size/avg>1.48))continue;
    const cx=set.reduce((s,t)=>s+t.p[0],0)/4,cy=set.reduce((s,t)=>s+t.p[1],0)/4;
    set.sort((l,r)=>Math.atan2(l.p[1]-cy,l.p[0]-cx)-Math.atan2(r.p[1]-cy,r.p[0]-cx));
    const edges=set.map((t,i)=>distance(t.p,set[(i+1)%4].p)/avg);
    if(edges.some(e=>e<Math.min(wantedWidth,wantedHeight)*.60 || e>Math.max(wantedWidth,wantedHeight)*1.6))continue;
    for(let k=0;k<4;k++){
      const wi=(edges[k]+edges[(k+2)%4])/2,he=(edges[(k+1)%4]+edges[(k+3)%4])/2;
      if(wi/wantedWidth<.68||wi/wantedWidth>1.42||he/wantedHeight<.68||he/wantedHeight>1.42)continue;
      const corners=set.map((_,i)=>set[(i+k)%4].p), p=project(template,corners);
      if(!p)continue;
      const middles=[p(x0,template.middle[0]),p(x1,template.middle[1])];
      const deviation=middles.map(m=>Math.min(...candidates.map(t=>distance(m,t.p)))/avg);
      if(deviation.some(v=>v>.72))continue;
      let dark=0,light=0;
      for(const [x,y] of template.dark) if(sample(image,p(x,y))<125) dark++;
      for(const [x,y] of template.light) if(sample(image,p(x,y))>155) light++;
      if(dark<template.dark.length-1||light<template.light.length-1)continue;
      const score=dark/template.dark.length+light/template.light.length-(deviation[0]+deviation[1])*.15;
      found.push({corners,score});
    }
  }
  const unique:OpticalFrame[]=[];
  for(const f of found.sort((a,b)=>b.score-a.score)){
    if(unique.some(g=>f.corners.filter(p=>g.corners.some(q=>distance(p,q)<8)).length>=3))continue;
    unique.push(f);
    if(unique.length===(size===20?2:1))break;
  }
  return unique.sort((a,b)=>Math.min(...a.corners.map(t=>t[1]))-Math.min(...b.corners.map(t=>t[1])) ||
    Math.min(...a.corners.map(t=>t[0]))-Math.min(...b.corners.map(t=>t[0])));
}

function pick(image:GrayImage,p:NonNullable<ReturnType<typeof project>>,bubbles:Point[],symbols:string,r:number):string {
  const scores=bubbles.map(([x,y],i)=>{
    const surround=[[0,-1],[0,1],[-1,0],[1,0]].map(([dx,dy])=>sample(image,p(x+dx*r*1.32,y+dy*r*1.32))).sort((a,b)=>a-b);
    const white=Math.max(145,surround[2],surround[3]);
    let ink=0,n=0;
    for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
      if(dx*dx+dy*dy>5)continue;
      const shade=sample(image,p(x+dx*r*.27,y+dy*r*.27));
      ink+=Math.max(0,Math.min(1,(white-shade-15)/(white*.63)));n++;
    }
    return {i,s:ink/n};
  }).sort((a,b)=>b.s-a.s);
  const [one,two]=scores;
  if(one.s<.14)return '-';
  if(one.s<.34 || two.s>.26 || one.s-two.s<.20)return '?';
  return symbols[one.i];
}

export function readZipGrade(image:GrayImage,size:ZipGradeSize):OpticalSheet[] {
  const template=zipGradeForms[size];
  return locateZipGrade(image,size).map(({corners})=>{
    const p=project(template,corners)!;
    const answers=template.answers.map(options=>pick(image,p,options,'ABCDE',template.radius)).join('');
    const version=pick(image,p,template.versions,'ABCDE',template.radius);
    const columns=template.id.map(options=>pick(image,p,options,template.digits,template.radius));
    const strip=columns.join('').replace(/^-+|-+$/g,'');
    return {answers,version,number:/^\d+$/.test(strip)?strip.replace(/^0+(?=\d)/,''):'',
      unclearId:!!strip && !/^\d+$/.test(strip),corners};
  });
}

export function parseOpticalKey(text:string,count:number) {
  const key=text.toUpperCase().replace(/[\s,;]+/g,'');
  if(key.length!==count||!/^[A-E]+$/.test(key)) throw new Error(`Cevap anahtarında tam ${count} tane A–E harfi olmalı.`);
  return key;
}

export function scoreZipGrade(identity:{name:string;number:string;classroom:string},answers:string,key:string,penalty:number):BranchResult {
  if(!identity.name.trim()||!identity.classroom.trim())throw new Error('Her form için öğrenci adı ve şube gerekli.');
  if(answers.length!==key.length || !/^[A-E-]+$/.test(answers))throw new Error('Cevapları kontrol edin: A–E veya boş için - kullanın.');
  const items:BranchItems={};
  let correct=0,incorrect=0,blank=0;
  for(let i=0;i<key.length;i++){
    if(answers[i]==='-'){blank++;items[i+1]='B';}
    else if(answers[i]===key[i]){correct++;items[i+1]='D';}
    else{incorrect++;items[i+1]='Y';}
  }
  return {...identity,name:identity.name.trim(),classroom:identity.classroom.trim(),number:identity.number.trim(),
    questionCount:key.length,correct,incorrect,blank,net:Math.round((correct-(penalty>0?incorrect/penalty:0))*100)/100,items};
}
