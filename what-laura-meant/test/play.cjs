/* Plays the whole game with real key presses. node test/play.cjs <wide|sit|close|mix> <take|hide|beth> [shotdir]
   Exits non-zero on any page error, stall, or the wrong ending. */
const {chromium}=require('playwright'),path=require('path');
const [how='close',fate='take',shots]=process.argv.slice(2);
(async()=>{const b=await chromium.launch(),p=await b.newPage({viewport:{width:1280,height:760}});const errs=[];p.on('pageerror',e=>errs.push(String(e)));p.on('console',m=>m.type()==='error'&&!/net::|Failed to load/.test(m.text())&&errs.push(m.text()));
await p.goto('file://'+path.resolve(__dirname,'../index.html'));await p.waitForTimeout(800);
await p.evaluate(()=>{WLM.speed=30});await p.click('#ng');let last='',same=0,n=0,ch=0,shot=0;const seenLines=[];
for(let i=0;i<9000;i++){const s=await p.evaluate(()=>{const v=i=>{const e=document.getElementById(i);return e&&!e.hidden},o=document.getElementById('over');return{over:!o.hidden,html:o.hidden?'':o.innerHTML.slice(0,300),panel:v('panel'),ask:v('panel')&&v('regs'),list:document.querySelectorAll('#list button').length,said:document.getElementById('said').textContent,st:WLM.state,ch:WLM.S.ch,ex:WLM.EX&&{st:!!WLM.EX.stealth,x:WLM.acts[WLM.S.ch===3||WLM.S.ch===5?'B':'L']?.x,sp:WLM.EX.spots.map(q=>({x:q.x,exit:q.exit,id:q.id,hide:q.hide})),done:[...WLM.EX.done]},end:WLM.S.ending,title:v('title')}});
 if(s.ch!==ch){ch=s.ch;console.log('chapter',ch)}
 const key=JSON.stringify([s.html,s.said,s.st,s.ex&&s.ex.done]);if(key===last){if(++same>260){console.log('STALL',JSON.stringify(s));await p.screenshot({path:(shots||'/tmp')+'/stall.png'});process.exit(2)}}else{same=0;last=key;if(shots&&(++shot%9===0||s.over)){await p.waitForTimeout(160);await p.screenshot({path:`${shots}/${String(shot).padStart(4,'0')}.png`})}}
 if(errs.length){console.log('ERR',errs);process.exit(1)}
 if(s.over){if(/id="ttl"/.test(s.html)||await p.$('#ttl')){const st=await p.evaluate(()=>({end:WLM.S.ending,seen:WLM.S.seen,spoken:WLM.S.spoken,led:WLM.S.led.length,diary:WLM.S.diary,fate:WLM.S.fate}));console.log(JSON.stringify(st));if(shots)await p.screenshot({path:shots+'/zend.png'});await b.close();const want=how==='wide'?(fate==='take'?'KEPT':'WRITTEN'):'SPOKEN';process.exit(st.end===want?0:3)}
  if(await p.$('#sb')){if((await p.textContent('#sb')).startsWith('Hold')){await p.keyboard.down('Space');await p.waitForTimeout(300);await p.keyboard.up('Space')}else await p.keyboard.press('Space')}
  else if(await p.$('#ppl')){const o=await p.evaluate(()=>{const w=document.querySelector('#ppl button:not(.set)');if(!w){document.getElementById('go').click();return}w.click();const a=[...document.querySelectorAll('#occ button')];(w.dataset.w==='L'?a.find(q=>q.dataset.a==='paint'):a[Math.random()*(a.length)|0]).click()})}
  else if(await p.$('#pg')){await p.evaluate(h=>{const f=()=>[...document.querySelectorAll('.slip')];const t=f().find(s=>s.dataset.id==='thanks')||f()[0];const left=document.querySelectorAll('#ln div.ln').length;if(!t||!left)return document.getElementById('dn').click();t.querySelector(`[data-h=${h}]`).click()},how==='wide'?'guard':'honest')}
  else if(await p.$('.places'))await p.evaluate(f=>{const a=[...document.querySelectorAll('[data-p]')];(a.find(q=>q.dataset.p===f)||a[Math.random()*a.length|0]).click()},fate);
  else await p.keyboard.press('Space');await p.waitForTimeout(25);continue}
 if(s.ask){n++;const h=how==='mix'?['wide','sit','close'][n%3]:how;if(h==='sit')await p.keyboard.press('Space');else{const k=h==='wide'?'q':'e';await p.keyboard.down(k);await p.waitForTimeout(110);await p.keyboard.up(k)}await p.waitForTimeout(50);continue}
 if(s.list){await p.keyboard.press('Space');await p.waitForTimeout(8);continue}
 if(s.panel){await p.keyboard.press('Space');await p.waitForTimeout(8);continue}
 if(s.ex){const t=s.ex.st?s.ex.sp.find(q=>q.exit):s.ex.sp.find(q=>q.id&&!s.ex.done.includes(q.id))||s.ex.sp.find(q=>q.exit);if(Math.abs(t.x-s.ex.x)<60){await p.keyboard.press('Space')}else await p.evaluate(x=>{if(WLM.EX)WLM.EX.go=x},t.x);await p.waitForTimeout(8);continue}
 await p.waitForTimeout(8)}
console.log('ran out');process.exit(2)})();
