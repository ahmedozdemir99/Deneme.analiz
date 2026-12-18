import { grayImage, readZipGrade, type ZipGradeSize } from './zipGradeOptical';

function imageCanvas(width:number,height:number) {
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(width));canvas.height=Math.max(1,Math.round(height));
  const context=canvas.getContext('2d',{willReadFrequently:true});
  if(!context)throw new Error('Bu tarayıcıda görsel işlenemiyor.');
  return {canvas,context};
}
export async function scanZipGradeFile(file:File,size:ZipGradeSize,
    onPage:(page:number,details:string,results:ReturnType<typeof readZipGrade>,preview?:string)=>void) {
  if(file.size>60*1024*1024)throw new Error('Bu dosya 60 MB’ı aşıyor. Daha küçük parçalara ayırın.');
  const scan=(canvas:HTMLCanvasElement,context:CanvasRenderingContext2D,page:number)=>{
    const forms=readZipGrade(grayImage(context.getImageData(0,0,canvas.width,canvas.height)),size);
    let preview:string|undefined;
    if(forms.length) {
      const shrink=Math.min(1,560/Math.max(canvas.width,canvas.height));
      const copy=imageCanvas(canvas.width*shrink,canvas.height*shrink);
      copy.context.drawImage(canvas,0,0,copy.canvas.width,copy.canvas.height);
      preview=copy.canvas.toDataURL('image/jpeg',.76);
    }
    onPage(page,forms.length?'':'İşaretler okunamadı. Form türünü, ışığı ve altı siyah kareyi kontrol edin.',forms,preview);
    canvas.width=canvas.height=1;
  };
  if(/\.pdf$/i.test(file.name)||file.type==='application/pdf'){
    const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');
    const {default:workerSrc}=await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url');
    pdfjs.GlobalWorkerOptions.workerSrc=workerSrc;
    const task=pdfjs.getDocument({data:new Uint8Array(await file.arrayBuffer())});
    try{
      const document=await task.promise;
      if(document.numPages>150)throw new Error('Tek PDF’de en fazla 150 sayfa seçin. Daha uzun dosyayı bölerek ekleyin.');
      for(let i=1;i<=document.numPages;i++){
        const page=await document.getPage(i);
        const initial=page.getViewport({scale:1});
        const viewport=page.getViewport({scale:1500/Math.max(initial.width,initial.height)});
        const {canvas,context}=imageCanvas(viewport.width,viewport.height);
        await page.render({canvas,canvasContext:context,viewport,background:'white'}).promise;
        scan(canvas,context,i);
        page.cleanup();
        await new Promise<void>(resolve=>setTimeout(resolve,0));
      }
    } finally {await task.destroy();}
  }else{
    const url=URL.createObjectURL(file);
    try{
      const image=new Image();image.src=url;
      await image.decode();
      const scale=Math.min(1,1700/Math.max(image.naturalWidth,image.naturalHeight));
      const {canvas,context}=imageCanvas(image.naturalWidth*scale,image.naturalHeight*scale);
      context.fillStyle='white';context.fillRect(0,0,canvas.width,canvas.height);
      context.drawImage(image,0,0,canvas.width,canvas.height);
      scan(canvas,context,1);
    }finally{URL.revokeObjectURL(url);}
  }
}
