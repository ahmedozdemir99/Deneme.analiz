// Start Vite and install Playwright if running this optional browser regression.
const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');
const { chromium } = require('playwright');
const { PDFDocument } = require('pdf-lib');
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
      await dialog.locator('input[type=file][multiple]').setInputFiles(await Promise.all([
        file(780,1100,0,1),file(1300,720,1,2),file(600,1530,1,3)
      ]));
      await dialog.getByText('3 sayfa eklendi.',{exact:true}).waitFor({timeout:15000});
      const canvas = dialog.getByRole('img',{name:'PDF sayfasının tam önizlemesi'});
      await canvas.waitFor();
      assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'scan dialog must not overflow');
      await dialog.getByRole('button',{name:'Kırpma köşeleri'}).click();
      const corner=dialog.getByRole('button',{name:'Sol üst kırpma köşesi'});
      await corner.press('Shift+ArrowRight');
      assert.match(await corner.getAttribute('style'),/left: 4%/);
      await dialog.getByRole('button',{name:'Tam fotoğraf'}).click();
      assert.match(await corner.getAttribute('style'),/left: 0%/);
      await dialog.getByRole('button',{name:'PDF önizlemesi'}).click();
      await dialog.getByRole('button',{name:/PDF sayfası 2/}).click();
      await dialog.getByLabel('Yatay A4').waitFor();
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
      await dialog.getByRole('button',{name:'Açık kitap ayır'}).click();
      await dialog.getByRole('slider',{name:/Ayırma çizgisi/}).fill('55');
      await dialog.getByRole('button',{name:'Çizgiden ikiye ayır'}).click();
      await dialog.getByText('4 sayfa',{exact:true}).waitFor();
      const split=await download('ayrik-'+width+'.pdf');
      assert.equal(split.getPageCount(),4);
      await dialog.getByRole('button',{name:'Ayırmayı geri al'}).click();
      await dialog.getByText('3 sayfa',{exact:true}).waitFor();
      const restored=await download('birlesik-'+width+'.pdf');
      assert.equal(restored.getPageCount(),3);
      assert(restored.getPage(1).getWidth()>restored.getPage(1).getHeight());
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
      await page.close();
      console.log('PASS: whole photo, A4 orientation, deliberate split, restore',width);
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
