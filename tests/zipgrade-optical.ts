import assert from 'node:assert/strict';
import { readZipGrade, scoreZipGrade, parseOpticalKey, zipGradeForms, type GrayImage } from '../src/utils/zipGradeOptical';

// Synthetic form geometry; no student data or source form assets are committed.
for (const size of [20, 50, 100] as const) {
  const template = zipGradeForms[size];
  const width=850,height=1100,data=new Uint8Array(width*height).fill(238);
  const box=(cx:number,cy:number,r:number)=>{
    for(let y=Math.ceil(cy-r);y<=cy+r;y++)for(let x=Math.ceil(cx-r);x<=cx+r;x++)data[y*width+x]=28;
  };
  const [x0,y0,x1,y1]=template.rect;
  for(const [x,y] of [[x0,y0],[x1,y0],[x0,y1],[x1,y1],[x0,template.middle[0]],[x1,template.middle[1]]])box(x,y,template.marker/2);
  for(const [x,y] of template.dark)box(x,y,2.5);
  const mark=(question:number,index:number)=>box(...template.answers[question-1][index],4.6);
  mark(2,1);mark(3,3);mark(3,4);mark(size,0);
  box(...template.versions[0],4.6);
  const image:GrayImage={width,height,data};
  const [found]=readZipGrade(image,size);
  assert.ok(found);
  assert.equal(found.answers.length,size);
  assert.equal(found.answers.slice(0,3),'-B?');
  assert.equal(found.answers.at(-1),'A');
  assert.equal(found.version,'A');
  const wrong=size===50?100:50;
  assert.deepEqual(readZipGrade(image,wrong),[]);
  const rotate=new Uint8Array(data.length);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)rotate[(width-1-x)*height+y]=data[y*width+x];
  assert.equal(readZipGrade({width:height,height:width,data:rotate},size)[0]?.answers,found.answers);
}
const student={name:'Örnek',number:'12',classroom:'5-A'};
const key=parseOpticalKey('A B C D',4);
assert.equal(scoreZipGrade(student,'ABE-',key,3).net,1.67);
assert.equal(scoreZipGrade(student,'ABE-',key,4).net,1.75);
assert.equal(scoreZipGrade(student,'ABE-',key,0).net,2);
assert.deepEqual(scoreZipGrade(student,'ABE-',key,3).items,{1:'D',2:'D',3:'Y',4:'B'});
assert.throws(()=>scoreZipGrade(student,'A?E-',key,3),/Cevapları kontrol/);
assert.throws(()=>parseOpticalKey('A A A',4),/tam 4/);
console.log('ZipGrade registration, rotated forms, ambiguous marks, keys and scoring verified.');
