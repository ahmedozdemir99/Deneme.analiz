// Start Vite and install Playwright if running this optional browser regression.
const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');
const { chromium } = require('playwright');
const { PDFDocument, PDFDict, PDFName, PDFNumber } = require('pdf-lib');
const out = process.env.SCAN_FIXTURE_OUT || '/tmp/deneme-pdf-qa';
mkdirSync(out,{recursive:true});
(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
  try {
    for (const width of [320, 390, 1120]) {
      const page = await browser.newPage({viewport:{width,height:900},acceptDownloads:true,isMobile:width<500,
        hasTouch:width<500,serviceWorkers:'block'});
      await page.goto((process.env.SCAN_TEST_URL||'http://127.0.0.1:9362')+'/tests/scan-fixture.html');
      const dialog = page.getByRole('dialog',{name:'Fotoğraftan PDF'});
      const file = (w,h,pattern,index) => page.evaluate(([w,h,pattern,index]) => {
        const canvas = document.createElement('canvas');
        canvas.width=w; canvas.height=h;
        const ctx=canvas.getContext('2d');
        ctx.fillStyle='#ffffff';ctx.fillRect(0,0,w,h);
        const size=52;
        const markers=[[8,8,'#ed1616'],[w-size-8,8,'#124ef0'],[w-size-8,h-size-8,'#008e31'],[8,h-size-8,'#ec8f08']];
        for(const [x,y,color] of markers){ctx.fillStyle=color;ctx.fillRect(x,y,size,size);}
        ctx.fillStyle='#101018';ctx.font='bold 27px sans-serif';ctx.fillText('DENEME '+index+' · SON SATIR KORUNMALI',76,44,w-152);
        ctx.font='23px sans-serif';
        for(let i=0;i<20;i++){
          const x=pattern%2?16+(i%2)*104:26+i*7;
          const y=95+i*(h-145)/20;
          ctx.fillText(String(i+1)+'. Soru ve en sağdaki seçenek aynı sayfada kalmalı.',x,y,w-x-24);
        }
        ctx.fillRect(16,h-25,w-32,7);
        return canvas.toDataURL('image/png').split(',')[1];
      },[w,h,pattern,index]).then(data=>({name:index+'.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')}));
      await dialog.getByRole('button',{name:'Fotoğraf ekle',exact:true}).focus();
      await dialog.locator('input[type=file][multiple]').setInputFiles(await Promise.all([
        file(780,1100,0,1),file(1300,720,1,2),file(600,1530,1,3)
      ]));
      await dialog.getByText('3 sayfa eklendi.',{exact:true}).waitFor({timeout:15000});
      const canvas = dialog.getByRole('img',{name:'PDF sayfasının tam önizlemesi'});
      await canvas.waitFor();
      assert(await dialog.evaluate(el=>el.scrollTop<2),'first imported preview is immediately visible');
      const firstPreview = await canvas.boundingBox();
      const beforeTools = await dialog.getByRole('button',{name:'Fotoğraf ekle',exact:true}).boundingBox();
      const bookHeader = await dialog.getByText('Sayfa 1 / 3',{exact:true}).boundingBox();
      assert(firstPreview&&beforeTools&&bookHeader);
      assert(firstPreview.y<beforeTools.y&&firstPreview.y-bookHeader.y<95,'preview starts immediately beneath page controls, before the tool area');
      for (const name of ['Önizleme seçenekleri','Fotoğraf ekleme seçenekleri','Fotoğraf düzeltme araçları','Seçili sayfanın sırası']) {
        const buttons=dialog.getByRole('group',{name,exact:true}).getByRole('button');
        const shapes=await Promise.all((await buttons.all()).map(btn=>btn.boundingBox()));
        assert(shapes.length>1&&shapes.every(b=>b&&b.height>=43&&Math.abs(b.width-shapes[0].width)<1.1&&Math.abs(b.height-shapes[0].height)<1.1),name+': '+JSON.stringify(shapes));
      }
      if(width===390)await page.screenshot({path:out+'/ust-onizleme-390.png'});


      assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'scan dialog must not overflow');
      await dialog.getByRole('button',{name:'Kırpma köşeleri'}).click();
      const corner=dialog.getByRole('button',{name:'Sol üst kırpma köşesi'});
      await corner.press('Shift+ArrowRight');
      assert.match(await corner.getAttribute('style'),/left: 4%/);
      await dialog.getByRole('button',{name:'Tam fotoğraf'}).click();
      assert.match(await corner.getAttribute('style'),/left: 0%/);
      await dialog.getByRole('button',{name:'PDF önizlemesi'}).click();
      await dialog.getByRole('button',{name:'Sonraki PDF sayfası',exact:true}).click();
      await dialog.getByText('Sayfa 2 / 3',{exact:true}).waitFor();
      await dialog.getByLabel('Yatay A4').waitFor();
      const strip = dialog.getByRole('list',{name:'Yatay sayfa şeridi'});
      assert(await strip.evaluate(el=>getComputedStyle(el).display==='flex' && getComputedStyle(el).flexDirection==='row'));
      if(width<500){
        const stage=dialog.getByLabel('Yatay A4');
        await stage.scrollIntoViewIfNeeded();
        const box=await stage.boundingBox();
        assert(box);
        const cdp=await page.context().newCDPSession(page);
        const y=box.y+box.height*.52, startX=box.x+box.width*.77,endX=box.x+box.width*.22;
        await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:startX,y}]});
        for(let i=1;i<=6;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:startX+(endX-startX)*i/6,y}]});
        await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
        await dialog.getByText('Sayfa 3 / 3',{exact:true}).waitFor();
        await dialog.getByRole('button',{name:'Önceki PDF sayfası',exact:true}).click();
        await dialog.getByLabel('Yatay A4').waitFor();
      }
      const download=async name=>{
        const promise=page.waitForEvent('download');
        await dialog.getByRole('button',{name:'PDF indir',exact:true}).click();
        const result=await promise;
        await result.saveAs(out+'/'+name);
        return PDFDocument.load(require('node:fs').readFileSync(out+'/'+name));
      };
      const original=await download('tam-'+width+'.pdf');
      assert.equal(original.getPageCount(),3);
      assert.deepEqual(original.getPages().map(p=>p.getWidth()>p.getHeight()),[false,true,false]);
      // Export resolution must use the original, not the smaller preview asset.
      const resources=original.getPage(2).node.Resources();
      const images=resources.lookup(PDFName.of('XObject'),PDFDict);
      const embedded=images.lookup(images.keys()[0]);
      assert.equal(embedded.dict.lookup(PDFName.of('Width'),PDFNumber).asNumber(),600);
      assert.equal(embedded.dict.lookup(PDFName.of('Height'),PDFNumber).asNumber(),1530);

      assert.equal(await dialog.getByRole('button',{name:/açık kitap ayır|ikiye ayır/i}).count(),0);
      await dialog.getByRole('button',{name:'Önceki PDF sayfası',exact:true}).click();
      await dialog.getByText('Sayfa 1 / 3',{exact:true}).waitFor();
      await dialog.getByRole('button',{name:'Sonraki PDF sayfası',exact:true}).click();
      await dialog.getByLabel('Yatay A4').waitFor();
      await page.screenshot({path:out+'/onizleme-'+width+'.png'});
      const clear=dialog.getByRole('button',{name:'Tüm fotoğrafları temizle'});
      await clear.click();
      await dialog.getByRole('button',{name:'Vazgeç',exact:true}).click();
      assert.equal(await dialog.getByText('3 sayfa',{exact:true}).count(),1);
      await clear.click();
      await dialog.getByRole('button',{name:'Evet, tümünü temizle',exact:true}).click();
      await dialog.getByText('Tüm fotoğraflar PDF taslağından kaldırıldı.',{exact:true}).waitFor();
      assert(await dialog.getByRole('button',{name:'PDF indir',exact:true}).isDisabled());
      await dialog.locator('input[type=file][multiple]').setInputFiles(await file(780,1100,0,1));
      await dialog.getByText('1 sayfa eklendi.',{exact:true}).waitFor();
      assert(await dialog.getByRole('button',{name:'PDF indir',exact:true}).isEnabled());
      if(width===390){
        await dialog.getByRole('button',{name:'Tüm fotoğrafları temizle'}).click();
        await dialog.getByRole('button',{name:'Evet, tümünü temizle'}).click();
        const result=await page.evaluate(()=>{
          const quad=[[.21,.12],[.81,.19],[.89,.91],[.10,.84]];
          const canvas=document.createElement('canvas');canvas.width=930;canvas.height=1140;
          const ctx=canvas.getContext('2d');
          const [a,b,c,d]=quad;
          const dx=b[0]-c[0],dy=b[1]-c[1],ex=d[0]-c[0],ey=d[1]-c[1];
          const fx=a[0]-b[0]+c[0]-d[0],fy=a[1]-b[1]+c[1]-d[1];
          const det=dx*ey-ex*dy,g=(fx*ey-ex*fy)/det,h=(dx*fy-fx*dy)/det;
          const project=(u,v)=>{
            const w=1+g*u+h*v;
            return [canvas.width*((b[0]*(1+g)-a[0])*u+(d[0]*(1+h)-a[0])*v+a[0])/w,
              canvas.height*((b[1]*(1+g)-a[1])*u+(d[1]*(1+h)-a[1])*v+a[1])/w];
          };
          const poly=(points,color)=>{
            ctx.beginPath();for(let i=0;i<points.length;i++)ctx[i?'lineTo':'moveTo'](...project(...points[i]));
            ctx.closePath();ctx.fillStyle=color;ctx.fill();
          };
          ctx.fillStyle='#463c34';ctx.fillRect(0,0,canvas.width,canvas.height);
          poly([[0,0],[1,0],[1,1],[0,1]],'#ffffff');
          for(let i=0;i<14;i++){const y=.13+i*.055;poly([[.10,y],[.91,y],[.91,y+.008],[.10,y+.008]],'#10101c');}
          for(const [x,y,color] of [[.08,.065,'#ef1616'],[.918,.065,'#124cf0'],[.918,.935,'#008330'],[.08,.935,'#e99009']]){
            poly([[x-.03,y-.022],[x+.03,y-.022],[x+.03,y+.022],[x-.03,y+.022]],color);
          }
          return {quad,img:canvas.toDataURL('image/png').split(',')[1]};
        });
        await dialog.locator('input[type=file][multiple]').setInputFiles({name:'trapez.png',mimeType:'image/png',buffer:Buffer.from(result.img,'base64')});
        await dialog.getByText('1 sayfa eklendi.',{exact:true}).waitFor();
        await dialog.getByRole('button',{name:'Kırpma köşeleri'}).click();
        const raster=dialog.getByRole('img',{name:'Kırpılacak fotoğraf'});
        await raster.scrollIntoViewIfNeeded();
        const names=['Sol üst','Sağ üst','Sağ alt','Sol alt'];
        for(let i=0;i<4;i++){
          const handle=dialog.getByRole('button',{name:names[i]+' kırpma köşesi'});
          await handle.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest'}));
          assert(await handle.evaluate(el=>{
            const b=el.getBoundingClientRect();
            return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
          }),names[i]+' must not be covered by a sticky toolbar');
          const box=await raster.boundingBox(), hit=await handle.boundingBox();
          assert(box&&hit);
          await page.mouse.move(hit.x+hit.width/2,hit.y+hit.height/2);
          await page.mouse.down();
          await page.mouse.move(box.x+result.quad[i][0]*box.width,box.y+result.quad[i][1]*box.height,{steps:10});
          await page.mouse.up();
          const xy=await handle.evaluate(el=>[parseFloat(el.style.left)/100,parseFloat(el.style.top)/100]);
          assert(Math.abs(xy[0]-result.quad[i][0])<.015&&Math.abs(xy[1]-result.quad[i][1])<.015,JSON.stringify({i,xy}));
        }
        await dialog.getByRole('button',{name:'A4 oranıyla düzelt'}).click();
        const styles=await Promise.all(names.map(n=>dialog.getByRole('button',{name:n+' kırpma köşesi'}).getAttribute('style')));
        assert.equal(await dialog.getByRole('button',{name:'Açık kitap ayır'}).count(),0);
        await dialog.locator('input[type=file][multiple]').setInputFiles(await file(900,800,0,9));
        await dialog.getByText('1 sayfa eklendi.',{exact:true}).waitFor();
        await dialog.getByRole('button',{name:'Sonraki PDF sayfası',exact:true}).click();
        await dialog.getByRole('button',{name:'Önceki PDF sayfası',exact:true}).click();
        await dialog.getByRole('button',{name:'Kırpma köşeleri'}).click();
        await dialog.getByRole('img',{name:'Kırpılacak fotoğraf'}).waitFor();
        assert.deepEqual(await Promise.all(names.map(n=>dialog.getByRole('button',{name:n+' kırpma köşesi'}).getAttribute('style'))),styles);
        assert.equal(await dialog.getByRole('button',{name:'A4 oranıyla düzelt'}).getAttribute('aria-pressed'),'true');
        await dialog.getByRole('button',{name:'Sonraki PDF sayfası',exact:true}).click();
        await dialog.getByRole('button',{name:'2. sayfayı kaldır',exact:true}).click();
        await dialog.getByRole('button',{name:'PDF önizlemesi'}).click();
        await dialog.getByLabel('Dikey A4').waitFor();
        const geometry=await download('trapez-duzeltilmis.pdf');
        assert.equal(geometry.getPageCount(),1);
      }
      await page.close();
      console.log('PASS: whole photo, sideways navigation, manual crop, no split',width);
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
