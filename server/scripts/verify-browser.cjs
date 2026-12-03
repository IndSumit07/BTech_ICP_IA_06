const {chromium}=require('playwright-core');
const assert=require('node:assert/strict');
const url=process.env.DEMO_URL||'http://localhost:5000';
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,channel:process.env.CHROME_PATH?undefined:'chrome',args:['--autoplay-policy=no-user-gesture-required']});
 try{
   const errors=[];
   async function login(path,email,password){
     const page=await browser.newPage({viewport:{width:1440,height:900}});
     page.setDefaultTimeout(9000);
     page.on('pageerror',err=>errors.push(err.message));
     await page.goto(path);await page.getByLabel('Email address').fill(email);
     await page.locator('input[name=password]').fill(password);
     await page.getByRole('button',{name:'Sign in',exact:true}).click();
     return page;
   }
   const host=await login(url,'host@jamsync.local','HostUser!2026');
   await host.getByLabel('Room name',{exact:true}).fill('Browser integration check');
   await host.getByRole('button',{name:'Create room',exact:true}).click();
   await host.waitForURL('**/room/*');
   const listener=await login(host.url(),'listener@jamsync.local','Listener!2026');
   const add=host.locator('button:visible').filter({hasText:/^Add$/}).first();
   await add.click();
   await host.getByRole('button',{name:'Play',exact:true}).click();
   for(const page of [host,listener]){
     await page.waitForFunction(()=>document.querySelector('audio')?.currentTime>0.25,null,{polling:100});
   }
   if(process.env.SYNC_PROOF==='1'){
     const late=await browser.newPage({viewport:{width:390,height:844}});
     late.on('pageerror',err=>errors.push(err.message));
     await late.goto(host.url());await late.getByLabel('Guest name').fill('Late listener');
     await late.getByRole('button',{name:'Join as guest'}).click();
     await late.waitForFunction(()=>document.querySelector('audio')?.currentTime>0.25,null,{polling:100});
     const clients=[host,listener,late], peaks=[0,0,0];
     await new Promise(resolve=>setTimeout(resolve,2000));
     for(let sample=0;sample<60;sample++){
       await new Promise(resolve=>setTimeout(resolve,1000));
       const values=await Promise.all(clients.map(p=>p.locator('.playback-drift').innerText()));
       values.forEach((value,i)=>{
         const absolute=Math.abs(parseInt(value,10));
         if(absolute>=150 && absolute>peaks[i])console.log('Drift excursion',{sample,client:i,drift:value});
         peaks[i]=Math.max(peaks[i],absolute);
       });
     }
     console.log('Highest displayed absolute drift over 60 samples (ms):',peaks);
     assert.ok(peaks.every(value=>value<150),'Three-session drift exceeded target');
   }
   assert.equal(await listener.getByRole('button',{name:'Pause',exact:true}).isDisabled(),true);
   await host.getByRole('button',{name:'Pause',exact:true}).click();
   await listener.waitForFunction(()=>document.querySelector('audio')?.paused,null,{polling:100});
   await listener.getByRole('textbox',{name:'Message',exact:true}).fill('Audio confirmed');
   await listener.getByRole('button',{name:'Send',exact:true}).click();
   await host.getByText('Audio confirmed',{exact:false}).first().waitFor();
   assert.deepEqual(errors,[]);console.log('Two independent browsers authenticated, joined, played audio, paused and exchanged chat.');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
