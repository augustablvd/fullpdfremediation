/* WHAT LAURA MEANT: the game. Loads after story.js, art.js and audio.js. */
const $=i=>document.getElementById(i),esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const cv=$('c'),X=cv.getContext('2d'),app=$('app'),panel=$('panel'),over=$('over'),still=matchMedia('(prefers-reduced-motion: reduce)');
const WLM=window.WLM={speed:1,skew:0};
let S,gen=0;                      /* gen: changing it abandons whatever script is running */
const fresh=()=>({v:1,ch:1,line:0,seen:{},f:{},led:[],diary:[],arr:{},fate:null,spoken:[],wear:{},mus:'none',band:['none',1]});
const store={get(k){try{return JSON.parse(localStorage.getItem('wlm.'+k))}catch{return this.mem[k]||null}},set(k,v){this.mem[k]=v;try{localStorage.setItem('wlm.'+k,JSON.stringify(v))}catch{}},mem:{}};
let opt=Object.assign({plain:false},store.get('opt')||{});
const clone=o=>JSON.parse(JSON.stringify(o));

/* ---------- the stage ---------- */
let sc=null,mode='day',acts={},lampOn=null,cam={x:0,y:0,z:1,tx:null},focus=null,fade=1,fadeTo=0,now=0,crowd=0,flash=null,cone=null,doorLit=null,W=1400,paused=false,state='none';
const bgs={};
function bg(n,m){const k=n+m;if(!bgs[k]){const ks=Object.keys(bgs);if(ks.length>4)delete bgs[ks[0]];const s=SCENES[n],q=1.6,c=mkc(s.W*q,720*q,1),x=c.x;x.scale(q,q);seed(n.length*97+13);const rec=x.later=[];x.fillText=(t,a,b)=>{const f=x.font,c=x.fillStyle,l=x.textAlign;rec.push(y=>{y.font=f;y.fillStyle=mix(c,'#24100a',.15,.88);y.textAlign=l;y.fillText(t,a,b)})};s.draw(x,s.W,m);glaze(x,s.W,720,m==='day'?.5:.56);bgs[k]=paintify(c,[[15,17,44,.55,0],[8,6.5,16,.55,12],[4,2.7,8,.72,24]],n.length,false);const y=bgs[k].x;y.globalAlpha=1;y.scale(q,q);for(const f of rec){y.save();f(y);y.restore()}}return bgs[k]}
const AMB={porch:'#6f7fc4',hall:'#33448f',lroom:'#4d62b4',broom:'#5a63ae',dance:'#c9b6ae',masque:'#c8b1b4',station:'#a9a4bd',car:'#6b7ec8',lot:'#6474bf',backstairs:'#7d86b8',train:'#8590c4',work:'#a5a2b4',stacks:'#8d8fa8',parlor:'#8b8fc0'};
const halo=document.createElement('canvas'),HX=halo.getContext('2d');let grain;
{const g=document.createElement('canvas');g.width=g.height=160;const x=g.getContext('2d');for(let i=0;i<1500;i++){x.fillStyle=Math.random()<.5?'rgba(29,26,38,.09)':'rgba(255,246,214,.10)';x.fillRect(Math.random()*160,Math.random()*160,1.6,1.6)}grain=X.createPattern(g,'repeat')}
let cw=0,chh=0,dpr=1;
function size(){const r=cv.getBoundingClientRect();dpr=Math.min(2,devicePixelRatio||1);cw=r.width;chh=r.height;cv.width=Math.round(cw*dpr);cv.height=Math.round(chh*dpr)}
const roStage=new ResizeObserver(size);roStage.observe(cv);
const portrait=()=>innerHeight>innerWidth*1.05;
function frame2(ts){requestAnimationFrame(frame2);const dt=Math.min(.05,(ts-now*1000)/1000||0);now=ts/1000;if(!cw)return;pollPad();if(!paused)update(dt*WLM.speed);draw(dt)}
function update(dt){for(const id in acts){const a=acts[id];a.t=now;a.blink=((now+a.id.charCodeAt(0)*.37)%4.1)<.12;if(a.tx!=null){const d=a.tx-a.x,v=(a.v||230)*dt;if(Math.abs(d)<=v){a.x=a.tx;a.tx=null;a.moving=0;a.walk=0;a.res&&a.res();a.res=null}else{a.dir=Math.sign(d);a.x+=a.dir*v;a.moving=1;a.walk=(a.walk||0)+dt*8}}}
 if(state==='explore')tickExplore(dt);holdTick(dt)}
function draw(dt){const s0=chh/720;X.setTransform(1,0,0,1,0,0);X.fillStyle='#17150d';X.fillRect(0,0,cv.width,cv.height);if(!sc)return;
 const talk=state==='talk',pt=portrait(),vis=talk?Math.max(.42,Math.min(1,(panel.offsetTop-cv.offsetTop)/chh)):1;let tz=1,tx,ty=0;
 if(talk&&focus&&acts[focus[0]]){const a=acts[focus[0]],b=acts[focus[1]];const near=b&&Math.abs(a.x-b.x)<Math.min(720,cw/s0/(pt?.8:1)-150);const d=near?Math.abs(a.x-b.x):0;tz=Math.max(pt?.8:1,Math.min(1.8,cw/s0/(d+(pt?260:430))));if(pt&&sc.name==='car')tz=.86;if(sc.name==='station')tz=Math.min(tz,1.12);if(crowd)tz=1;tx=near?(a.x+b.x)/2:a.x;const hd=a.pose==='sit'?395:a.pose==='lie'&&!(b&&b.pose!=='lie')?470:340;ty=hd-vis*chh/(s0*tz)*.5;if(sc.name==='station')ty=0}
 else{const p=acts[P()]||Object.values(acts)[0];tx=p?p.x:W/2;if(talk)ty=Math.max(0,650-vis*720);if(talk&&sc.name==='station')ty=0}
 if(!talk&&pt)tz=.86;tz=Math.max(tz,cw/s0/W);const vw=cw/s0/tz,vh=chh/s0/tz;if(!talk&&vh<720)ty=720-vh;tx=vw>=W?W/2:Math.max(vw/2,Math.min(W-vw/2,tx));ty=vis*vh>720?(720-vis*vh)/2:Math.max(0,Math.min(720-vis*vh,ty));
 const k=cam.snap||still.matches?1:1-Math.exp(-dt*3.6);cam.snap=0;cam.x+=(tx-cam.x)*k;cam.y+=(ty-cam.y)*k;cam.z+=(tz-cam.z)*k;
 const q=s0*cam.z*dpr,ox=cv.width/2-cam.x*q,oy=-cam.y*q;X.setTransform(q,0,0,q,ox,oy);
 X.save();X.beginPath();X.rect(0,-400,W,1500);X.clip();{const b=bg(sc.name,mode);if(cam.y<0){X.drawImage(b,0,0,b.width,60,0,-300,W,302);X.fillStyle='rgba(23,21,13,.3)';X.fillRect(0,-400,W,400)}if(cam.y+chh/s0/cam.z>719){X.drawImage(b,0,b.height-60,b.width,60,0,718,W,240);X.fillStyle='rgba(23,21,13,.3)';X.fillRect(0,720,W,400)}X.drawImage(b,0,0,W,720)}
 if(sc.clock)clock(X,sc.clock[0],sc.clock[1],sc.clock[2],clockSecs());
 if(sc.name==='dance'||sc.name==='masque'){for(let i=0;i<9;i++)couple(X,90+i*W/9,still.matches?0:now,i,i%2?'rgba(29,40,58,.62)':'rgba(70,30,48,.55)')}
 if(doorLit){X.fillStyle='#f7d35a';if(doorLit.open)X.fillRect(doorLit.x-54,250,108,312);else X.fillRect(doorLit.x-54,555,108,8)}
 const list=Object.values(acts).filter(a=>!(crowd&&(a.id==='E'||a.id==='U')));list.sort((a,b)=>(a.pose==='lie'?-1:0)-(b.pose==='lie'?-1:0)||(a.id===P())-(b.id===P()));
 for(const a of list){X.save();if(sc.name==='car'){X.beginPath();X.rect(0,-400,W,930);X.clip()}if(a.hidden)X.globalAlpha=.42;person(X,a);X.restore();if(a.pose==='lie')blanket(X,a.x+(a.x>1200?25:40),sc.name==='broom'?'#b8862c':a.x>1200?'#c9634a':'#6f9f86')}
 if(acts.U&&acts.E&&acts.E.pose==='hoist'&&!crowd){acts.U.pose='haul'}
 const s=SCENES[sc.name];if(s.fore)s.fore(X);
 if(crowd)for(let i=0;i<20;i++)gawp(X,cam.x-vw/2+i*vw/19+((i*53)%30),i);
 X.restore();
 /* light */
 if(mode!=='day'){const hw=halo.width=Math.ceil(cv.width/6),hh=halo.height=Math.ceil(cv.height/6),r=q/6;HX.setTransform(1,0,0,1,0,0);HX.fillStyle=mode==='eve'?'#e6b98e':lampOn===0?'#3a4b9c':AMB[sc.name]||'#5c6db8';HX.fillRect(0,0,hw,hh);HX.setTransform(r,0,0,r,ox/6,oy/6);
  const glow=(x,y,R,c='255,232,176')=>{const g=HX.createRadialGradient(x,y,8,x,y,R);g.addColorStop(0,`rgba(${c},1)`);g.addColorStop(.45,`rgba(${c},.62)`);g.addColorStop(1,`rgba(${c},0)`);HX.fillStyle=g;HX.fillRect(x-R,y-R,R*2,R*2)};
  if(lampOn!==0)for(const l of s.lights||[])glow(...l);
  if(cone){const g=HX.createLinearGradient(cone.x,0,cone.x+cone.d*380,0);g.addColorStop(0,'rgba(255,244,190,1)');g.addColorStop(1,'rgba(255,244,190,0)');HX.fillStyle=g;HX.beginPath();HX.moveTo(cone.x,440);HX.lineTo(cone.x+cone.d*380,300);HX.lineTo(cone.x+cone.d*380,690);HX.closePath();HX.fill();glow(cone.x,440,120)}
  if(doorLit&&doorLit.open)glow(doorLit.x,470,290);if(flash)glow(flash.x,390,260,'255,255,225');
  X.setTransform(1,0,0,1,0,0);X.globalCompositeOperation='multiply';X.imageSmoothingEnabled=true;X.drawImage(halo,0,0,cv.width,cv.height);X.globalCompositeOperation='source-over'}
 X.setTransform(dpr,0,0,dpr,0,0);X.fillStyle=grain;X.fillRect(0,0,cw,chh);
 fade+=(fadeTo-fade)*Math.min(1,dt*5*WLM.speed);if(fade>.004){X.globalAlpha=Math.min(1,fade);X.fillStyle='#17150d';X.fillRect(0,0,cw,chh);X.globalAlpha=1}
 placeTags(q/dpr);
 /* what Beth knows, written over people's heads */
 const kn=$('know');if(state==='explore'&&EX&&EX.know){kn.hidden=false;kn.textContent=EX.know;kn.style.left=Math.max(133,Math.min(cw-133,(EX.kx-cam.x)*q/dpr+cw/2))+'px';kn.style.top=pt?'62px':'auto';kn.style.bottom=pt?'auto':'88px'}else kn.hidden=true}

/* ---------- the clock keeps real time ---------- */
let ck=null;const T0=600;       /* seconds past ten when Charlie parks: 10:10 */
const clockSecs=()=>ck?T0+(paused?ck.pausedAt-ck.at:performance.now()-ck.at)/1000+WLM.skew:T0;
function pause(on){if(paused===on)return;paused=on;if(ck){if(on)ck.pausedAt=performance.now();else ck.at+=performance.now()-ck.pausedAt}}
const halfHourGone=()=>clockSecs()-T0>=1800;let lastTick=0;setInterval(()=>{if(sc&&sc.name==='station'&&ck&&!paused){const t=clockSecs()|0;if(t!==lastTick){lastTick=t;Snd.sfx('tick')}}},200);

/* ---------- input: keyboard, pad, pointer all become press/release ---------- */
const down={};let actWait=null,choice=null;
const KEYS={ArrowLeft:'left',a:'left',A:'left',ArrowRight:'right',d:'right',D:'right',ArrowUp:'up',ArrowDown:'down',' ':'act',Enter:'act',z:'act',Z:'act',q:'wide',Q:'wide','[':'wide',e:'close',E:'close',']':'close',Escape:'menu',p:'menu',P:'menu'};
function press(b){if(down[b])return;down[b]=1;Snd.boot();if(b==='menu')return menu();
 if(!over.hidden){if(b==='act'){const f=document.activeElement;if(over.contains(f)&&f.click)f.click();else focusFirst()}else if(['left','right','up','down'].includes(b))moveFocus(b);else if(over.onshift)over.onshift(b);return}
 if(choice){choice.press(b);return}
 if(b==='act'){if(actWait){const f=actWait;actWait=null;f()}else if(state==='explore')exploreAct()}}
function release(b){down[b]=0;if(choice&&over.hidden)choice.release(b)}
addEventListener('keydown',e=>{const b=KEYS[e.key];if(!b||e.ctrlKey||e.metaKey||e.altKey)return;if(e.target.matches&&e.target.matches('a'))return;e.preventDefault();if(!e.repeat)press(b)});
addEventListener('keyup',e=>{const b=KEYS[e.key];if(b){e.preventDefault();release(b)}});addEventListener('dragstart',e=>e.preventDefault());addEventListener('selectstart',e=>e.preventDefault());addEventListener('blur',()=>{for(const b in down)if(down[b])release(b)});
let pad={};function pollPad(){const g=navigator.getGamepads&&[...navigator.getGamepads()].find(Boolean);if(!g)return;const v=i=>g.buttons[i]&&g.buttons[i].pressed,q={act:v(0),wide:v(4),close:v(5),menu:v(9),left:v(14)||g.axes[0]<-.4,right:v(15)||g.axes[0]>.4,up:v(12)||g.axes[1]<-.5,down:v(13)||g.axes[1]>.5};for(const b in q){if(q[b]&&!pad[b])press(b);if(!q[b]&&pad[b])release(b)}pad=q}
const foci=()=>[...over.querySelectorAll('button:not(:disabled),a[href]')].filter(e=>e.offsetParent);
function focusFirst(){const f=over.querySelector('[data-first]')||foci()[0];if(f)f.focus({preventScroll:true})}
function moveFocus(d){const l=foci(),c=document.activeElement;if(!l.includes(c))return focusFirst();const r=c.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;let best,bs=1e9;for(const e of l){if(e===c)continue;const q=e.getBoundingClientRect(),dx=q.left+q.width/2-cx,dy=q.top+q.height/2-cy;const along={left:-dx,right:dx,up:-dy,down:dy}[d],off=d==='left'||d==='right'?Math.abs(dy):Math.abs(dx);if(along<6)continue;const s=along+off*2.2;if(s<bs){bs=s;best=e}}if(best){best.focus();best.scrollIntoView({block:'nearest'})}}
function hold(el,b){el.addEventListener('pointerdown',e=>{e.preventDefault();try{el.setPointerCapture(e.pointerId)}catch{}press(b)});for(const v of['pointerup','pointercancel','lostpointercapture'])el.addEventListener(v,()=>release(b));el.addEventListener('contextmenu',e=>e.preventDefault())}
hold($('bw'),'wide');hold($('bs'),'sit');hold($('bc'),'close');hold($('tl'),'left');hold($('tr'),'right');hold($('do'),'act');$('mb').onclick=()=>menu();
panel.addEventListener('click',e=>{if(!choice&&!e.target.closest('button')&&actWait){Snd.boot();const f=actWait;actWait=null;f()}});
cv.addEventListener('pointerdown',e=>{Snd.boot();if(actWait&&over.hidden&&!choice){const f=actWait;actWait=null;return f()}if(state==='explore'&&EX){const r=cv.getBoundingClientRect(),q=chh/720*cam.z;EX.then=null;EX.go=Math.max(70,Math.min(W-70,(e.clientX-r.left-cw/2)/q+cam.x))}});
const sleep=ms=>new Promise(r=>setTimeout(r,ms/WLM.speed));
/* every await in a script goes through here, so quitting to the title really ends it */
const live=async(p,g)=>{const v=await p;if(g!==gen)throw'gone';return v};

/* ---------- the two registers ---------- */
const SIZE={L:1.2,B:1.2,E:1.5,C:1.3,U:1.45,M:.92,D:1.12,P:1.3,K:1.0};
function show(who,said,meant){state='talk';$('touch').hidden=true;panel.hidden=false;panel.className=who?'':'narr';panel.dataset.who=who||'';$('nm').textContent=who?NAMES[who]:'';$('said').textContent=said;const m=$('meant');m.textContent=meant||'';m.className='h'+(who||'');m.style.setProperty('--fs',opt.plain?1:SIZE[who]||1);$('regs').hidden=true;$('next').hidden=false;$('list').innerHTML='';panel.classList.remove('in');void panel.offsetWidth;panel.classList.add('in')}
const act=()=>new Promise(r=>{actWait=r});
const mind=(who,said,m,how,id,pl)=>{if(m)S.led.push({who,said,m,how,id:id||null,pl:pl?1:0,ch:S.ch})};
let hist=[];
function look(who){if(!acts[who])return;const o=hist.find(w=>w!==who&&acts[w])||Object.keys(acts).filter(w=>w!==who).sort((a,b)=>Math.abs(acts[a].x-acts[who].x)-Math.abs(acts[b].x-acts[who].x))[0];hist=[who,...hist.filter(w=>w!==who)].slice(0,4);focus=o&&Math.abs(acts[o].x-acts[who].x)<720?[who,o]:[who];
 if(o){const a=acts[who],b=acts[o];for(const[p,q]of[[a,b],[b,a]])if(['stand','reach'].includes(p.pose)&&!p.moving&&Math.abs(p.x-q.x)>10&&Math.abs(p.x-q.x)<720)p.dir=Math.sign(q.x-p.x)}}
async function say(who,said,meant,md,id,g){look(who);if(acts[who])acts[who].mood=md||'n';show(who,said,meant);mind(who,said,meant,'kept',id);await live(act(),g)}
async function ask(who,o,g){look(who);const how=await live(new Promise(done=>{show(who,o.sit,o.m);$('regs').hidden=false;$('next').hidden=true;panel.classList.add('ask');const gone=!o.wide;let sel='sit',t={};
  const put=k=>{sel=k;$('said').textContent=o[k];panel.classList.toggle('wide',k==='wide');panel.classList.toggle('near',k==='close');for(const[i,n]of[['bw','wide'],['bs','sit'],['bc','close']])$(i).setAttribute('aria-pressed',n===k);for(const[i,n,l,q]of[['bw','wide','Widen it','Q'],['bs','sit','Let it sit',''],['bc','close','Close the gap','E']]){const on=n===k,e=$(i);e.querySelector('b').textContent=l;e.querySelector('i').textContent=on?'Say it':n==='sit'?'Hear it':'Hear it, or hold';e.querySelector('kbd').textContent=on?'Space':q}Snd.sfx('paper')};put('sit');
  const fin=k=>{put(k);choice=null;panel.style.setProperty('--h',0);panel.classList.add(k==='close'?'shut':'took');Snd.sfx('pen');setTimeout(()=>done(k),(k==='close'?1150:450)/WLM.speed)};
  choice={held:0,press(b){if(b==='act')return fin(sel);if(b==='sit')return sel==='sit'?fin('sit'):put('sit');if(b==='wide'||b==='close'){t[b]=performance.now();this.k=b;this.at=performance.now();this.held=0;this.was=sel;put(b)}if(b==='left')put(sel==='close'?'sit':'wide');if(b==='right')put(sel==='wide'?'sit':'close')},
   release(b){if(b===this.k){this.held=(performance.now()-this.at)/1000;const again=this.was===b;this.k=null;if(again)return fin(b);this.held=0;panel.style.setProperty('--h',0)}},
   tick(dt){if(!this.k)return;this.held=(performance.now()-this.at)/1000*WLM.speed;const p=Math.max(0,(this.held-.18)/.95);panel.style.setProperty('--h',Math.min(1,p));if(p>=1)fin(this.k)}}}),g);
 mind(who,o[how],o.m,{wide:'buried',sit:'kept',close:'spoken'}[how],o.id,1);if(acts[who])acts[who].mood=how==='close'?'smile':how==='wide'?'n':'sad';return how}
function holdTick(dt){if(choice&&choice.tick)choice.tick(dt)}

/* ---------- conditions ---------- */
const led=id=>S.led.filter(e=>e.id===id).pop(),admitted=w=>S.led.filter(e=>e.who===w&&e.pl&&e.how!=='buried').length;
const honest=()=>S.diary.flatMap(d=>d.lines.filter(l=>l.how==='honest').map(l=>l.id));
function cond(c){return c.split('&').every(t=>{const no=t[0]==='!';if(no)t=t.slice(1);const[a,b,d]=t.split('.');let v;const last=S.diary[S.diary.length-1];
 if(a==='seen')v=S.seen[b];else if(a==='f')v=S.f[b];else if(a==='arr')v=S.arr[b]===d;else if(a==='place'||a==='last')v=last&&last.place===b;else if(a==='adm')v=led(b)&&led(b).how!=='buried';else if(a==='spk')v=led(b)&&led(b).how==='spoken';else if(a==='beth')v=admitted('B')>=+b;else if(a==='lau')v=admitted('L')>=+b;else if(a==='fate')v=S.fate===b;else if(a==='said')v=S.spoken.length>=+b;return no?!v:!!v})}

/* ---------- the script runner ---------- */
const P=()=>S&&(S.ch===3||S.ch===5?'B':S.ch===6&&!S.f.packing?'C':'L');
const split=s=>{const i=s.indexOf(' | ');return i<0?[s.trim(),null]:[s.slice(0,i).trim(),s.slice(i+3).trim()]};
async function run(text,g=gen,top=0,from=0){const L=text.split('\n');for(let i=from;i<L.length;i++){let l=L[i].trim();if(!l)continue;
  const c=l.match(/^\[([^\]]+)\]\s*(.*)$/);if(c){if(!cond(c[1]))continue;l=c[2]}
  if(l[0]==='?'){const m=l.match(/^\?([A-Z]) (\S+) (.*)$/),[sit,mt]=split(m[3]),o={id:m[2],sit,m:mt||LINES[m[2]].m},rep={wide:[],sit:[],close:[]};
   for(;i+1<L.length;i++){const n=L[i+1].trim();if(n.startsWith('->'))rep.wide.push(n.slice(3));else if(n.startsWith('=>'))rep.sit.push(n.slice(3));else if(n.startsWith('+>'))rep.close.push(n.slice(3));else if(n.startsWith('- '))o.wide=n.slice(2);else if(n.startsWith('+ '))o.close=n.slice(2);else break}
   const how=await ask(m[1],o,g);if(rep[how].length)await run(rep[how].join('\n'),g);continue}
  if(l[0]==='@'){if(top&&l.startsWith('@scene')){S.line=i;store.set('save',clone(S))}await cmd(l.slice(1),g);continue}
  if(l[0]==='*'){show('',l.slice(2));await live(act(),g);continue}
  if(l[0]==='^'){show('',l.slice(2));panel.classList.add('hint');await live(act(),g);continue}
  const m=l.match(/^([A-Z])(?:\{(\w+)\})?(?:#(\w+))? (.*)$/);if(!m){console.error('bad line',l);continue}
  const[sd,mt]=split(m[4]);await say(m[1],sd,m[3]?LINES[m[3]].m:mt,m[2],m[3],g)}}
const quiet=()=>{panel.hidden=true;$('touch').hidden=true;state='none';focus=null};
async function cmd(s,g){const[c,...a]=s.split(' '),A=acts[a[0]];
 switch(c){
 case'scene':quiet();fade=fadeTo=1;acts={};hist=[];crowd=0;cone=flash=doorLit=null;lampOn=null;mode=a[1]||'day';sc={...SCENES[a[0]],name:a[0]};W=sc.W;if(sc.clock&&!ck)ck={at:performance.now()};if(a[0]==='station')ck={at:performance.now()};bg(a[0],mode);cam.snap=1;Snd.sfx('door');fadeTo=0;break;
 case'fade':quiet();fadeTo=1;await live(sleep(650),g);break;
 case'put':acts[a[0]]={id:a[0],x:+a[1],dir:a[2]==='l'?-1:1,pose:a[3]||'stand',mood:'n',outfit:S.wear[a[0]]};cam.snap=Object.keys(acts).length<3?1:0;if(a[0]===P())warm(acts[a[0]]);break;
 case'wear':S.wear[a[0]]=a[1];if(A)A.outfit=a[1];break;
 case'carry':if(A)A.carry=+a[1];break;
 case'mood':if(A)A.mood=a[1];break;
 case'pose':if(A){A.pose=a[1];if(a[2])A.x=+a[2]}break;
 case'walk':if(A){quiet();A.pose='stand';await live(new Promise(r=>{A.tx=+a[1];A.res=r}),g)}break;
 case'exit':delete acts[a[0]];break;
 case'hug':{const b=acts[a[1]];A.pose=b.pose='hug';const m=(A.x+b.x)/2,s=Math.sign(b.x-A.x)||1;A.x=m-s*25;b.x=m+s*25;A.dir=s;b.dir=-s;A.mood=b.mood='shut';break}
 case'unhug':for(const k in acts)acts[k].pose='stand';break;
 case'lamp':lampOn=+a[0];break;
 case'wait':await live(sleep(+a[0]),g);break;
 case'music':S.mus=a[0];sound();break;
 case'band':S.band=[a[0],a[1]?+a[1]:1];sound();break;
 case'set':S.f[a[0]]=1;if(a[0]==='promised')S.f.promised=1;break;
 case'crowd':crowd=1;break;case'crowdoff':crowd=0;break;
 case'explore':await explore(a[0],g);break;
 case'sign':await sign(g);break;
 case'arrange':await arrange(+a[0],g);break;
 case'failbeats':for(const k of'PMDU'){show('',FAIL[k][S.arr[k]]);await live(act(),g)}break;
 case'diary':await diary(+a[0],g);break;
 case'duck':await duck(g);break;
 case'stealth':await stealth(g);break;
 case'card2':S.f.packing=1;ck=null;{const j=a.join(' ').split('|');await card('',j[0],j[1],'Friday the thirteenth',g)}break;
 case'pack':await pack(g);break;
 case'finale':await finale(g);break;
 default:console.error('no command',s)}}
function sound(){Snd.theme(['dance'].includes(S.mus)?'none':S.mus);if(S.mus==='dance')Snd.band('open',.55);else if(S.mus==='house'&&S.band[0]==='none')Snd.band('house',.12);else Snd.band(S.band[0],S.band[1]*(S.band[0]==='party'&&S.band[1]>=1?.55:.9))}

/* ---------- walking about ---------- */
let EX=null;
/* every usable thing carries a label. Tap it and she walks over and does it. */
const tags=$('tags');let tagOf=null;
function placeTags(k){if(state!=='explore'||!EX||EX.stealth){tags.hidden=true;return}tags.hidden=false;
 if(tagOf!==EX){tagOf=EX;const need=EX.spots.flatMap(s=>s.need||[]),open=need.some(n=>!EX.done.has(n));tags.innerHTML='';EX.els=EX.spots.map(s=>{const b=document.createElement('button');b.tabIndex=-1;b.textContent=s.l;const did=s.id&&EX.done.has(s.id);b.className=did?'did':(s.exit?!open:need.includes(s.id))?'must':'';if(did)b.textContent+=' \u2713';b.onclick=()=>{Snd.boot();if(EX){EX.go=s.x;EX.then=s}};tags.append(b);return{s,b,w:b.offsetWidth,must:b.className==='must'}}).sort((a,b)=>a.s.x-b.s.x)}
 if(portrait()){for(const t of EX.els){t.b.hidden=false;t.b.style.transform='';t.b.dataset.d=''}$('touch').hidden=true;return}
 const rows=[],y0=Math.max(58,(222-cam.y)*k);let L=null,R=null;const seen=[];
 for(const t of EX.els){const x=(t.s.x-cam.x)*k+cw/2;t.x=x;t.b.hidden=true;if(x<14){if(!L||t.must>=L.must)L=t}else if(x>cw-14){if(!R||t.must>R.must)R=t}else seen.push(t)}
 for(const[t,l]of[[L,'\u2039 '],...seen.map(t=>[t,'']),[R,'',' \u203a']]){if(!t)continue;t.b.hidden=false;const w=t.w+(t===L||t===R?14:0),x=Math.max(6,Math.min(cw-w-6,t.x-w/2));t.b.dataset.d=t===L?'l':t===R?'r':'';let r=0;while(rows[r]!=null&&rows[r]>x-6)r++;rows[r]=x+w;t.b.style.transform=`translate(${x|0}px,${Math.max(portrait()?58:56,y0-r*40)|0}px)`}}
function prompt2(t,hide){const d=$('do');d.hidden=!t;if(t&&$('dot').textContent!==t)$('dot').textContent=t;$('touch').hidden=false}
async function explore(k,g){const d=EXPLORE[k];quiet();for(const s of d.spots)if(s.put)for(let i=0;i<s.put.length;i+=4){const[p,x,r,o]=s.put.slice(i,i+4);acts[p]={id:p,x,dir:r==='l'?-1:1,pose:'stand',mood:'n',outfit:o}}
 const done=new Set();$('goal').textContent=d.goal;$('goal').hidden=false;
 for(;;){const s=await live(new Promise(r=>{EX={spots:d.spots,done,res:r};state='explore'}),g);EX=null;state='none';prompt2('');$('touch').hidden=true;const p=acts[P()];p.moving=0;p.walk=0;
  if(s.exit){if((s.need||[]).some(n=>!done.has(n))){await run(s.no,g);quiet();continue}break}
  if(s.id)done.add(s.id);if(s.hide){p.hidden=1;Snd.sfx('creak')}for(const w of(s.put||[]))if(acts[w])hist=[w];await run(s.s,g);if(s.hide)p.hidden=0;quiet()}
 $('goal').hidden=true;Snd.sfx('door')}
function near(){const p=acts[P()];if(!p||!EX)return null;let b=null,bd=105;for(const s of EX.spots){if(s.id&&EX.done.has(s.id)&&!EX.stealth)continue;const d=Math.abs(s.x-p.x);if(d<bd){bd=d;b=s}}return b}
function tickExplore(dt){const p=acts[P()];if(!p||!EX)return;if(EX.tick&&EX.tick(dt,p)===false)return;let m=(down.right?1:0)-(down.left?1:0);if(m){EX.go=null;EX.then=null}else if(EX.go!=null){if(Math.abs(EX.go-p.x)<8){EX.go=null;if(EX.then){const t=EX.then;EX.then=null;p.moving=0;return EX.res(t)}}else m=Math.sign(EX.go-p.x)}
 if(m&&p.hidden)p.hidden=0;p.moving=m?1:0;if(m){p.dir=m;let st=(EX.slow||290)*dt;if(EX.go!=null)st=Math.min(st,Math.abs(EX.go-p.x));p.x=Math.max(70,Math.min(W-70,p.x+m*st));const o=Math.floor((p.walk||0)/3.14);p.walk=(p.walk||0)+dt*(EX.slow?6:9);if(Math.floor(p.walk/3.14)!==o)Snd.sfx('step')}else p.walk=0;
 const s=near();EX.know=s&&s.know;EX.kx=s&&s.x;prompt2(s?(p.hidden?'Step out':s.l):'')}
function exploreAct(){const s=near(),p=acts[P()];if(!s||!EX)return;if(EX.stealth){if(s.hide){p.hidden=!p.hidden;Snd.sfx('creak');EX.go=null}else EX.res(s);return}EX.res(s)}

/* ---------- ninety feet of hallway, in real time ---------- */
const SEEN={
P:`P Miss Laura. | Barefoot, and lit up like a lamp. Oh, my dear girl.\nL I was getting a glass of water. | You know. You're looking at my feet and you know.\nP The bathroom is behind you, dear. Go to bed. | I was going to be a nun, you know. For a week. Over a girl named Agnes.\n* She lowered the flashlight. She would remember it.`,
M:`M It's past three. | That's Beth's door you've come from.\nL I had a bad dream. | I had a good one.\nM Then you'd better go and have another. | I'll have to think what to do with this. I wish I hadn't got up.\n* The door closed very quietly. Marjorie would remember it.`,
E:`E{smile} Well, look who's up! | Oh! Oh, *you two*. Oh, that explains the scarf.\nL I was only. | I was only. I was only what?\nE Honey, I'm coming in a window. I never saw you if you never saw me. | Good for you. Good for somebody.\n* Emmy went off down the hall with her shoes in her hand, grinning. She would remember it.`,
D:`D Laura? | It's nearly four. I've been lying here listening for you.\nL Go back to sleep. | Don't turn on the light. It'll be all over my face.\nD I am asleep. | I am. I'm asleep. I'll always have been asleep.\n* She turned over to the wall. Dot would remember it.`};
async function stealth(g){await cmd('scene hall night',g);S.wear.L='pj';await cmd('put L 2780 l',g);Snd.band('none');Snd.theme('tense');S.f.stealth=1;
 const pr={id:'P',x:1500,dir:1,pose:'reach',mood:'n',outfit:'house'};acts.P=pr;let md={t:0,ph:0},em=0,wait=0;const got={};
 $('goal').textContent='Your own bed. Ninety feet.';$('goal').hidden=false;
 const spots=[{x:2380,l:'Hide',hide:1},{x:1350,l:'Hide',hide:1},{x:620,l:'Hide',hide:1},{x:220,l:'Your own door',exit:1}];
 const loop=async(tick,sp)=>{for(;;){const r=await live(new Promise(res=>{EX={spots:sp,done:new Set(),res,stealth:1,slow:175,tick};state='explore'}),g);EX=null;state='none';prompt2('');$('touch').hidden=true;const p=acts.L;p.moving=0;
   if(r.seen){got[r.seen]=1;S.seen[r.seen]=1;hist=[r.seen,'L'];Snd.sfx('flash');const pp=acts.P;await run(SEEN[r.seen],g);quiet();if(r.seen==='P'){delete acts.P;cone=null}if(r.seen==='M'){doorLit=null;delete acts.M}if(r.seen==='E')delete acts.E;p.hidden=0;continue}return}};
 await loop((dt,p)=>{const free=!p.hidden;
  if(acts.P){const v=112*dt;if(wait>0){wait-=dt;pr.moving=0;if(wait<=0)pr.dir*=-1}else{pr.x+=pr.dir*v;pr.moving=1;pr.walk=(pr.walk||0)+dt*5;if(pr.x>2620&&pr.dir>0||pr.x<980&&pr.dir<0)wait=1.4}cone={x:pr.x+pr.dir*30,d:pr.dir};const d=(p.x-pr.x)*pr.dir;if(free&&d>-10&&d<330){EX.res({seen:'P'});return false}}
  if(!got.M){md.t+=dt;if(md.ph===0&&md.t>5){md={t:0,ph:1};doorLit={x:1960};Snd.sfx('creak')}else if(md.ph===1&&md.t>1.5){md={t:0,ph:2};doorLit={x:1960,open:1};acts.M={id:'M',x:1960,dir:p.x<1960?-1:1,pose:'stand',mood:'n',outfit:'robe'};Snd.sfx('door')}else if(md.ph===2&&md.t>2.3){md={t:0,ph:0};doorLit=null;delete acts.M}
   if(md.ph===2&&free&&Math.abs(p.x-1960)<215){EX.res({seen:'M'});return false}}
  if(!em&&p.x<1560){em=.01;Snd.sfx('creak');$('goal').textContent='The window behind you is rattling.'}
  if(em&&em<99&&!got.E){em+=dt;if(em>3&&!acts.E){acts.E={id:'E',x:1725,dir:-1,pose:'stand',mood:'smile',outfit:'coat'};Snd.sfx('door')}
   if(acts.E){if(free&&em<5&&Math.abs(p.x-1725)<560){EX.res({seen:'E'});return false}if(em>5){const e=acts.E;e.dir=1;e.moving=1;e.walk=(e.walk||0)+dt*7;e.x+=190*dt;if(e.x>2740){delete acts.E;em=99}}$('goal').textContent='Your own bed. Ninety feet.'}}
  return true},spots);
 $('goal').hidden=true;cone=doorLit=null;Snd.sfx('door');
 /* the room: Dot sleeps lightly */
 await cmd('scene lroom night',g);lampOn=0;await cmd('put L 190 r',g);await cmd('put D 1395 l lie',g);acts.L.outfit='pj';let r={t:0,ph:0};$('goal').textContent="Dot sleeps lightly. When she stirs, stand still.";$('goal').hidden=false;
 await loop((dt,p)=>{if(got.D)return true;r.t+=dt;if(r.ph===0&&r.t>2.1){r={t:0,ph:1};Snd.sfx('paper');$('goal').textContent='The springs. She\'s turning over.';acts.D.mood='n'}else if(r.ph===1&&r.t>.75){r={t:0,ph:2}}else if(r.ph===2){if(p.moving){EX.res({seen:'D'});return false}if(r.t>1.6){r={t:0,ph:0};$('goal').textContent='Quiet again.'}}acts.D.mood=r.ph===2?'n':'shut';return true},[{x:960,l:'Your own bed',exit:1}]);
 $('goal').hidden=true}
async function duck(g){quiet();$('goal').textContent='A flashlight, coming along the cars. Hold Interact to duck.';$('goal').hidden=false;flash={x:1250};let ok=0,n=0;const t0=performance.now();state='duck';prompt2('Hold to duck');$('tl').hidden=$('tr').hidden=true;Snd.sfx('creak');
 while(flash.x>60){await live(new Promise(r=>requestAnimationFrame(r)),g);flash.x=1250-(performance.now()-t0)/1000*330*WLM.speed;for(const k of'LB')acts[k].y=down.act?FLOOR+105:FLOOR;if(Math.abs(flash.x-640)<200){n++;if(down.act)ok++}}
 for(const k of'LB')delete acts[k].y;flash=null;$('goal').hidden=true;prompt2('');$('touch').hidden=true;$('tl').hidden=$('tr').hidden=false;
 await run(ok>n*.7?`* It went over the roof and on to the next car. They stayed down there a good while after it had gone, on the floor of a Chevrolet, laughing without any noise.`:`* It crossed both their faces and stopped. It was only the campus watchman, an old man in earmuffs. He looked at them, and touched his cap, and walked on. He never mentioned it to anyone, then or later.`,g);quiet()}

/* ---------- pages laid over the stage ---------- */
function open2(html,cls=''){quiet();over.className=cls;over.innerHTML=html;over.hidden=false;over.onshift=null;over.scrollTop=0;focusFirst()}
function shut(){over.onclick=over.onpointerdown=null;over.hidden=true;over.innerHTML='';over.onshift=null}
async function card(n,t,w,d,g){open2(`<button class="chap" data-first id="cardgo"><small>${n?'Chapter '+['','one','two','three','four','five','six','seven'][n]:'&nbsp;'}</small><strong>${esc(t)}</strong><span>${esc(d)}</span><em class="${w.startsWith('Beth')?'hB':w.startsWith('Charlie')?'hC':'hL'}">${esc(w)}</em></button>`,'cardp');await live(new Promise(r=>$('cardgo').onclick=r),g);shut()}
async function sign(g){open2(`<div class="paper pledge"><h2>Lambda House</h2><p>I, the undersigned, do pledge myself to the sisterhood of this house: to its good name, to its customs, and to the keeping of its confidences.</p><div class="sig"><span class="hL" id="sg">Laura</span></div><p class="small">On the back, in Latin: <i>The honor is ours.</i></p><button id="sb" data-first>Sign it</button></div>`);
 await live(new Promise(r=>{let p=0,on=0;const b=$('sb');b.onclick=()=>{on=1;b.disabled=true};const t=setInterval(()=>{if(!b.isConnected)return clearInterval(t);if(on){p+=.02*WLM.speed;if(Math.random()<.4)Snd.sfx('pen');$('sg').style.clipPath=`inset(-20% ${100-p*106}% -20% -5%)`;if(p>=1){clearInterval(t);b.disabled=false;b.textContent='Hand it over';b.onclick=r;b.focus()}}},30)}),g);shut()}

/* Beth's verb */
async function arrange(n,g){const d=ARRANGE[n],pl={},who=Object.keys(d.who),at=Object.keys(d.at);let sel=who[0];
 open2(`<div class="board"><h2>${d.title}</h2><p>${d.lead}</p><div class="cols"><p id="note" class="hB"></p><div id="ppl" role="group" aria-label="People"></div><div id="occ" role="group" aria-label="Occasions"></div></div><div class="foot"><p id="why" aria-live="polite"></p><button id="go">${d.go}</button></div></div>`);
 const paint=(f)=>{$('note').textContent=NAMES[sel]+'. '+d.who[sel];$('ppl').innerHTML=who.map(w=>`<button id="w-${w}" data-w="${w}" aria-pressed="${w===sel}" class="${pl[w]?'set':''}"><b>${NAMES[w]}</b><span class="hB">${esc(d.who[w])}</span></button>`).join('');$('occ').innerHTML=at.map(a=>`<button id="o-${a}" data-a="${a}"><b>${esc(d.at[a][0])}</b><span>${esc(d.at[a][1])}</span><i>${who.filter(w=>pl[w]===a).map(w=>`<u>${NAMES[w]}</u>`).join('')||'&nbsp;'}</i></button>`).join('');if(f&&$(f))$(f).focus()};paint('w-'+sel);
 await live(new Promise(r=>{over.onclick=e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.w){sel=b.dataset.w;$('why').textContent='Where does '+NAMES[sel]+' go?';paint('o-'+at[0]);Snd.sfx('paper')}else if(b.dataset.a){pl[sel]=b.dataset.a;Snd.sfx('pen');const nx=who.find(w=>!pl[w]);const was=sel;sel=nx||sel;$('why').textContent=nx?NAMES[was]+' is seen to.':'Everyone is somewhere.';paint(nx?'w-'+nx:null);if(!nx)$('go').focus()}else if(b.id==='go'){const m=who.find(w=>!pl[w]);if(m){$('why').textContent=NAMES[m]+' is still loose.';sel=m;paint('w-'+m)}else if(d.must&&pl[d.must[0]]!==d.must[1]){$('why').textContent=d.mustNo;sel=d.must[0];paint('w-'+sel)}else r()}}}),g);over.onclick=null;S.arr=pl;shut()}

/* the diary */
async function diary(n,g){quiet();fadeTo=.55;const pool=S.led.filter(e=>e.id&&LINES[e.id]&&e.who==='L'&&(n===2?LINES[e.id].ch<=2:LINES[e.id].ch===n)).filter((e,i,a)=>a.findIndex(q=>q.id===e.id)===i),cap=n===2?4:3,page=[],tried={};
 open2(`<div class="book"><section class="slips"><h2>What she meant today</h2><p class="small">The page holds ${cap===4?'four':'three'} sentences. Write a line down as it was, or guard it. Tap a button, or drag.</p><div id="sl"></div></section><section class="page" id="pg" aria-label="Diary page"><h3>${DATES[n]}</h3><div id="ln"></div><button id="dn">Close the book</button></section></div>`,'dk');
 const paint=f=>{$('sl').innerHTML=pool.filter(e=>!page.some(p=>p.id===e.id)).map(e=>`<div class="slip ${e.how}" data-id="${e.id}"><p class="hL">${esc(e.m)}</p>${e.how==='buried'?'<small>She pushed this one down today.</small>':''}<div><button id="h-${e.id}" data-h="honest">${tried[e.id]?'Write it anyway':'Write it'}</button><button id="g-${e.id}" data-h="guard">Guard it</button></div></div>`).join('')||'<p class="small">Nothing else today.</p>';
  $('ln').innerHTML=page.map(p=>`<button class="hL ln" data-off="${p.id}" id="x-${p.id}" aria-label="Take back: ${esc(p.how==='honest'?LINES[p.id].m:LINES[p.id].safe)}">${esc(p.how==='honest'?LINES[p.id].m:LINES[p.id].safe)}</button>`).join('')+Array.from({length:cap-page.length},()=>'<div class="ln"></div>').join('');
  const t=f&&$(f);if(t)t.focus();else if(page.length>=cap)$('dn').focus();else(over.querySelector('.slip button')||$('dn')).focus()};
 const write=(id,h)=>{if(page.length>=cap){$('pg').classList.remove('full');void $('pg').offsetWidth;$('pg').classList.add('full');return}const e=led(id);if(h==='honest'&&e.how==='buried'&&!tried[id]){tried[id]=1;Snd.sfx('paper');return paint('h-'+id)}page.push({id,how:h});Snd.sfx('pen');paint()};
 paint();let drag=null;
 over.onpointerdown=e=>{const s=e.target.closest('.slip');if(!s||e.pointerType!=='mouse'||e.target.closest('button'))return;e.preventDefault();const r=s.getBoundingClientRect(),c=s.cloneNode(true);c.className+=' fly';c.style.width=r.width+'px';document.body.append(c);drag={id:s.dataset.id,c,dx:e.clientX-r.left,dy:e.clientY-r.top};c.style.left=r.left+'px';c.style.top=r.top+'px'};
 const mv=e=>{if(drag){drag.c.style.left=e.clientX-drag.dx+'px';drag.c.style.top=e.clientY-drag.dy+'px'}},up=e=>{if(!drag)return;drag.c.remove();const r=$('pg')&&$('pg').getBoundingClientRect();if(r&&e.clientX>r.left&&e.clientX<r.right&&e.clientY>r.top&&e.clientY<r.bottom){tried[drag.id]=1;write(drag.id,'honest')}drag=null};addEventListener('pointermove',mv);addEventListener('pointerup',up);addEventListener('pointercancel',up);
 try{await live(new Promise(r=>{over.onclick=e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.h)write(b.closest('.slip').dataset.id,b.dataset.h);else if(b.dataset.off){page.splice(page.findIndex(p=>p.id===b.dataset.off),1);paint()}else if(b.id==='dn')r()};over.onshift=b=>{const s=document.activeElement.closest&&document.activeElement.closest('.slip');if(s)write(s.dataset.id,b==='wide'?'guard':'honest')}}),g)}finally{removeEventListener('pointermove',mv);removeEventListener('pointerup',up);removeEventListener('pointercancel',up);over.onclick=over.onpointerdown=null;if(drag)drag.c.remove()}
 let place=null;if(n!==6){open2(`<div class="paper hidep"><h2>Where does it sleep tonight?</h2><div class="places">${Object.entries(PLACES).map(([k,p])=>`<button data-p="${k}"><svg viewBox="0 0 120 80" aria-hidden="true">${ICON[k]}</svg><b>${p.n}</b><span>${p.d}</span></button>`).join('')}</div></div>`,'dk');place=await live(new Promise(r=>{over.onclick=e=>{const b=e.target.closest('[data-p]');if(b)r(b.dataset.p)}}),g);over.onclick=null}
 S.diary.push({ch:n,place,lines:page});shut();if(place)Snd.sfx('creak');fadeTo=0;lampOn=mode==='night'?0:lampOn;await live(sleep(500),g)}
const ic=s=>`<g fill="#f2c12e" stroke="#1d1a26" stroke-width="3" stroke-linejoin="round">${s}</g>`,BK='<path fill="#2f6b4c" d="M46 30h28v20H46z"/>';
const ICON={drawer:ic('<path d="M14 10h92v18H14zM8 34h104v32H8z"/>'+BK+'<path d="M8 48h104v18H8z"/><circle cx="60" cy="57" r="4" fill="#1d1a26"/>'),mattress:ic('<path fill="#7a4a28" d="M10 12h8v60h-8zM102 34h8v38h-8z"/><path d="M18 52h84v12H18z"/>'+'<path fill="#2f6b4c" d="M58 42h28v10H58z"/>'+'<path fill="#fffaf0" d="M18 34q44-16 84-2v10l-84 10z"/>'),suitcase:ic('<path fill="none" d="M46 20V10h28v10"/><path fill="#a9672f" d="M12 20h96v50H12z"/><path fill="none" d="M28 20v50M92 20v50"/><circle cx="60" cy="42" r="6"/><path fill="none" d="M60 48v9"/>'),textbook:ic('<path fill="#a8402f" d="M8 14q26-8 52 4 26-12 52-4v54q-26-8-52 4-26-12-52-4z"/><path fill="#fffaf0" d="M14 16q24-6 46 5 22-11 46-5v46q-24-6-46 5-22-11-46-5z"/><path fill="#1d1a26" d="M68 26l30-3v32l-30 4z"/><path fill="#2f6b4c" d="M72 30l22-2v23l-22 3z"/>')};
async function pack(g){const n=honest().length;open2(`<div class="paper hidep"><h2>The diary was still in her hand.</h2><p>${n?'It weighed about what a glove weighs.':'She turned the pages. The weather had been fine all year.'} There would be no coming back for it.</p><div class="places three"><button data-p="take"><b>Take it on the train</b><span>It has never been anybody's but hers.</span></button><button data-p="hide"><b>Leave it hidden</b><span>Let the house keep one thing it never found.</span></button><button data-p="beth"><b>Leave it for Beth</b><span>In brown paper, on her bed, with no name on it.</span></button></div></div>`,'dk');
 S.fate=await live(new Promise(r=>{over.onclick=e=>{const b=e.target.closest('[data-p]');if(b)r(b.dataset.p)}}),g);over.onclick=null;shut();
 await run({take:'* She put it at the bottom of the case, under the winter things, and sat on the lid.',hide:'* She put it back where it slept, and smoothed the place with her hand.',beth:'* She wrapped it, and then unwrapped it, and then wrapped it again, and went down the hall in her stocking feet one last time.'}[S.fate],g)}

/* ---------- the station ---------- */
function speak(m,lines,g){return live(new Promise(r=>{look('L');acts.L.mood='sad';show('L','\u2026',m);$('next').hidden=true;panel.classList.add('list');const l=$('list');l.innerHTML=lines.map(id=>`<button data-l="${id}" class="hL">${esc(LINES[id].m)}</button>`).join('')+'<button data-l="" class="mum">Say nothing</button>';
  const f=[...l.children];f[0].focus();const nav={press(b){const i=Math.max(0,f.indexOf(document.activeElement));if(b==='act'){pick(document.activeElement)}if(b==='down'||b==='right')f[Math.min(f.length-1,i+1)].focus();if(b==='up'||b==='left')f[Math.max(0,i-1)].focus()},release(){},tick(){if(halfHourGone())pick(f[f.length-1])}};
  const pick=b=>{if(!f.includes(b)||!choice)return;choice=null;l.onclick=null;r(b.dataset.l)};l.onclick=e=>pick(e.target.closest('button'));choice=nav}),g)}
async function finale(g){acts.L.pose='sit';acts.L.x=1000;acts.L.dir=1;delete acts.L.carry;state='none';prompt2('');
 await live(sleep(1600),g);Snd.sfx('door');acts.B={id:'B',x:1640,dir:-1,pose:'stand',mood:'n',outfit:'coat'};await cmd('walk B 1130',g);acts.L.pose='stand';acts.L.x=990;
 await run(`B Laura. | Oh, she's got her good gloves on.\nL{smile} You're early. | You came. You came. You came.`,g);
 const have=honest(),used=S.spoken=[];let thanked=false,i=0;const left=()=>have.filter(x=>!used.includes(x)).sort((a,b)=>(a==='thanks')-(b==='thanks'));
 const turn=async m=>{const id=await speak(m,left(),g);if(!id){S.led.push({who:'L',said:'',m,how:'kept',id:null,pl:0,ch:7});quiet();state='talk';await live(sleep(700),g);return false}used.push(id);show('L',LINES[id].m,LINES[id].m);panel.classList.add('shut');acts.L.mood=id==='thanks'?'smile':'n';mind('L',LINES[id].m,LINES[id].m,'spoken',id);await live(act(),g);const f=LINES[id].fin;await say('B',f[0],f[1]===f[0]?'':f[1],id==='thanks'||id==='always'?'shut':'sad',null,g);if(id==='thanks')thanked=true;return true};
 for(;i<FINALE.length&&!thanked&&!halfHourGone();i++){await run(FINALE[i].s,g);if(halfHourGone())break;await turn(FINALE[i].m)}
 while(!thanked&&!halfHourGone()&&left().length)if(!await turn(FINALE[5].m))break;
 if(halfHourGone())await run(`* The minute hand came down on the eight. Beth had her back to the clock. She heard it anyway.\nB{shut} That's his half hour. | Say it. Say it. I'm going. Say it.`,g);
 const ending=thanked?'SPOKEN':S.fate==='take'?'KEPT':'WRITTEN';
 if(!thanked)await run(used.length?`* There was one more thing. It was the only one that mattered, and it was not where she could reach it.\nL Good-bye, Beth. | I loved you, and you showed me who I am.`:`* She had it all. She had every word of it. She opened her mouth, and what was there was the weather.\nL Good-bye, Beth. It was good of you to come. | I loved you, and you showed me who I am. I love you. I love you. I'm so angry. I love you.`,g);
 Snd.sfx('train');await run(`K Board, please. New York train. Board. | Take your time, honey. I'll hold her a minute.\n@hug L B\n* It was only what two girls do on any platform. Nobody looked.\n@unhug\n@carry L 1`,g);
 const min=Math.max(1,Math.round((clockSecs()-T0)/60)),mins=min>=30?'the whole half hour':min===1?'one minute':min+' minutes';
 await run(`@walk B 1690\n@exit B\n* Outside, under the lamp, a car door opened from the inside. He had waited ${mins}. He would have waited ${min>=30?'longer':'the rest'}.\n@fade`,g);
 S.ending=ending;ck=null;await endings[ending](g);await credits(ending,g)}
const endings={
async SPOKEN(g){S.mus='laura';S.band=['none',1];sound();await run(`@scene train night\n@wear L coat\n@put L 560 r sit\n* The lights of the town went by, all eleven of them.\n${{take:'* The diary was in the case over her head. She found she knew it by heart, and that it no longer needed hiding from anyone.',hide:'* The diary was where she had left it, in the dark, in that house. Some other girl would find it, some other year, and sit down on the bed. That would be all right.',beth:'* The diary was in brown paper on a bed at the end of a hall. Beth would read it. There was nothing in it, now, that she had not been told.'}[S.fate]}\nL{smile} I said it.`,g);
 await run(`* It said the same thing underneath. She looked, and there wasn't any underneath.\n* She was eighteen, and it was a quarter to eleven, and she was on her way to New York.\n@fade`,g)},
async WRITTEN(g){S.mus='station';S.band=['none',1];sound();await run(`@scene car night\n@wear B coat\n@wear C coat\n@put C 700 l sit\n@put B 580 r sit\n${S.fate==='beth'?'* It had been on her bed when she ran up for her coat. Brown paper, no name. She had put it in her pocket and not looked at it, the way one does with a telegram.':'* Dot had come running out to the car in her slippers, before they left the house, and pushed it through the window. "I found it. I didn\'t read it. It\'s yours, I think. I think it\'s yours."'}\nC We can go, if you like. | She's shaking. I'll wait. I'm good at it.\nB In a minute. | It's her handwriting. I'd know it in the dark.\n* The train had begun to move. She opened it on her knee, under the dashboard light.`,g);Snd.sfx('train');await reading(g);await run(`* The last car went by, and the red lamp on the end of it.\nB{shut} All right, Charlie. You can drive. | She never told me less than the truth. She only told me she hadn't said it.\n@fade`,g)},
async KEPT(g){S.mus='goodnight';S.band=['none',1];sound();await run(`@scene train night\n@wear L coat\n@put L 560 r sit\n* The lights of the town went by, all eleven of them.\n* She got the case down, and the diary out of the case. She held it shut on her lap as far as the river.\n${S.spoken.length?"* She had said some of it. The rest had come with her. It wasn't heavy.":"* She hadn't said it. It was all still here, every word, and it was hers, and it was coming with her. It wasn't heavy."}\nL Is this seat taken? No. No, it's only my things. | It's only everything.\n* Then she found a pencil, and turned past all of it, to a clean page.\n@fade`,g);
 open2(`<button class="blank" id="bl" data-first aria-label="A blank diary page, dated Saturday, December 14, 1957"><span class="hL">Saturday, December 14, 1957</span>${'<i></i>'.repeat(9)}</button>`,'dk');await live(new Promise(r=>$('bl').onclick=r),g);shut()}};
function reading(g){const by={};for(const e of S.led)(by[e.ch]=by[e.ch]||[]).push(e);
 open2(`<div class="read"><h2>Beth read it all.</h2>${Object.keys(by).map(c=>`<h3>${CH[c].t}</h3>`+by[c].map(e=>`<p class="h${e.who} ${e.how}">${esc(e.m)}</p>`).join('')).join('')}<button id="rd" data-first>Close the book</button></div>`,'dk rd');over.scrollTop=0;
 return live(new Promise(r=>{let y=0,auto=!still.matches,done=0;const st=()=>{auto=false};over.addEventListener('wheel',st,{once:true});over.addEventListener('pointerdown',st,{once:true});const f=()=>{if(done||!$('rd'))return;if(down.down||down.up){auto=false;over.scrollTop+=(down.down?1:-1)*14}else if(auto){y+=1.1;over.scrollTop=y}requestAnimationFrame(f)};f();$('rd').onclick=()=>{done=1;r()}}),g).then(()=>shut())}
async function credits(e,g){store.set('save',null);const d=store.get('ends')||[];if(!d.includes(e))d.push(e);store.set('ends',d);
 open2(`<div class="fin"><h2>${{SPOKEN:'Spoken',WRITTEN:'Written',KEPT:'Kept'}[e]}</h2><p>${{SPOKEN:'She said it out loud, once, to the person it was for.',WRITTEN:'She could not say it. It got there all the same.',KEPT:'Unsaid, unread, and hers.'}[e]}</p><p>Of the ${S.led.filter(x=>x.who==='L').length} things Laura meant, ${honest().length===0?'none was':honest().length===1?'one was':honest().length+' were'} written down as it was. ${S.spoken.length===0?'None of them was':S.spoken.length===1?'One was':S.spoken.length+' were'} spoken at the station.</p><p class="small">What Laura Meant is an original telling in the tradition of the 1950s drugstore paperbacks, which were expected to punish the girls in them, and of the few writers who declined to.</p><button id="ttl" data-first>Back to the rack</button></div>`,'dk');
 await live(new Promise(r=>$('ttl').onclick=r),g);title()}

/* ---------- title, menu, chapters ---------- */
async function play(n,snap){const g=++gen;actWait=choice=EX=null;shut();quiet();$('title').hidden=true;$('goal').hidden=true;$('mb').hidden=false;pause(false);S=snap?clone(snap):fresh();S.ch=n;Snd.boot();
 try{let from=snap&&snap.line||0;for(;S.ch<=7;S.ch++,S.line=0,from=0){const c=CH[S.ch];sc=null;fade=fadeTo=1;if(!from){S.line=0;const m=store.get('chs')||{};m[S.ch]=clone(S);store.set('chs',m);store.set('save',clone(S));Snd.band('none');Snd.theme('none');await card(c.n,c.t,c.who,c.when,g)}else sound();await run(c.s,g,1,from);quiet();fadeTo=1;await live(sleep(700),g)}}catch(e){if(e!=='gone')throw e}}
function title(){gen++;actWait=choice=null;EX=null;ck=null;sc=null;pause(false);shut();quiet();$('goal').hidden=true;prompt2('');$('touch').hidden=true;$('mb').hidden=true;$('title').hidden=false;Snd.theme('laura');Snd.band('house',.3);
 const sv=store.get('save'),m=store.get('chs')||{},ends=store.get('ends')||[];over.className='tm';over.hidden=false;
 const home=()=>{over.innerHTML=`<nav aria-label="Main menu">${sv?'<button id="ct" data-first>Continue</button>':''}<button id="ng"${sv?'':' data-first'}>Begin</button>${Object.keys(m).length>1?'<button id="cs">Chapters</button>':''}<button id="hw">How to play</button><button id="op">Settings</button>${ends.length?`<p>Endings read: ${ends.map(e=>e[0]+e.slice(1).toLowerCase()).join(', ')}</p>`:'<p>Seven chapters. About an hour.</p>'}</nav>`;
  if(sv)$('ct').onclick=()=>play(sv.ch,sv);$('ng').onclick=()=>play(1);if($('cs'))$('cs').onclick=()=>{over.innerHTML=`<nav aria-label="Chapters">${Object.keys(m).map((c,i)=>`<button data-c="${c}"${i?'':' data-first'}>${c}. ${CH[c].t}</button>`).join('')}<button id="bk">Back</button></nav>`;over.querySelectorAll('[data-c]').forEach(b=>b.onclick=()=>play(+b.dataset.c,m[b.dataset.c]));$('bk').onclick=home;focusFirst()};$('hw').onclick=()=>how(home);$('op').onclick=()=>sets(home);focusFirst()};home()}
const HOW=`<dl><dt>Move</dt><dd>Arrow keys, A and D, or left stick. Or tap any label and she goes and does it.</dd><dt>Interact</dt><dd>Space, Enter, or the A button.</dd><dt>Widen the gap</dt><dd>Q or left shoulder. Tap to hear the colder line, tap again to say it. Or hold.</dd><dt>Close the gap</dt><dd>E or right shoulder. Tap to hear the honest line, tap again to say it. Or hold.</dd><dt>Diary</dt><dd>Drag a sentence to the page, or choose it with the arrows.</dd><dt>Menu</dt><dd>Escape or Start.</dd></dl><p>The type is what is said, and it is all anyone hears. The handwriting is what is meant, and it is what the story keeps. Laura will only be able to say, at the end, what she has honestly written down.</p>`;
function how(back){over.innerHTML=`<div class="paper"><h2>How to play</h2>${HOW}<button id="bk" data-first>Back</button></div>`;$('bk').onclick=back;focusFirst()}
function sets(back){over.innerHTML=`<div class="paper"><h2>Settings</h2><button class="row" id="s1" data-first></button><button class="row" id="s3"></button><button id="bk">Back</button></div>`;const p=()=>{$('s1').textContent='Sound: '+(Snd.isOn()?'on':'off');$('s3').textContent='Handwriting: '+(opt.plain?'plain and legible':"each in her own hand");app.classList.toggle('plain',opt.plain);store.set('opt',opt)};p();$('s1').onclick=()=>{Snd.mute();p()};$('s3').onclick=()=>{opt.plain=!opt.plain;p()};$('bk').onclick=back;focusFirst()}
let under=null;
function menu(){if(!$('title').hidden)return;if(under){const u=under;under=null;pause(false);over.replaceChildren(...u.kids);over.className=u.cls;over.hidden=u.hid;over.onclick=u.oc;over.onshift=u.os;over.onpointerdown=u.pd;if(!u.hid)focusFirst();return}
 under={kids:[...over.childNodes],cls:over.className,hid:over.hidden,oc:over.onclick,os:over.onshift,pd:over.onpointerdown};pause(true);over.onclick=over.onshift=over.onpointerdown=null;over.hidden=false;over.className='dk';
 const m=()=>{over.innerHTML=`<div class="paper"><h2>Marked your place</h2><button class="row" id="m1" data-first>Go on reading</button><button class="row" id="m2">How to play</button><button class="row" id="m3">Settings</button><button class="row" id="m4">Back to the title</button></div>`;$('m1').onclick=menu;$('m2').onclick=()=>how(m);$('m3').onclick=()=>sets(m);$('m4').onclick=()=>{under=null;title()};focusFirst()};m()}

/* ---------- go ---------- */
function paintCover(){const c=$('cover');c.width=1050;c.height=1560;const x=c.getContext('2d');x.scale(1.5,1.5);cover(x);if(!paintCover.g){paintCover.g=1;const p=paintify(ground(900,640,31,['#2f3a22','#4d5a2e','#74693a','#1d1c10']),[[14,18,56,.7,0],[8,7,30,.5,6]],3,false);app.style.setProperty('--ground',`url(${p.toDataURL('image/jpeg',.82)})`)}x.fillStyle=grain;x.fillRect(0,0,700,1040)}
app.classList.toggle('plain',opt.plain);S=fresh();size();requestAnimationFrame(frame2);
const hot=window.claude&&window.claude.hot;if(hot&&hot.snapshot)hot.snapshot(()=>store.mem);
const start=d=>{if(d)for(const k in d)if(store.get(k)==null)store.set(k,d[k]);title();paintCover()};
if(hot&&hot.ready)hot.ready(start);else start(hot&&hot.data);
if(document.fonts){Promise.all(['118px Yellowtail','168px Anton'].map(f=>document.fonts.load(f))).then(paintCover,()=>{});for(const f of['Cedarville Cursive','Nothing You Could Do'])document.fonts.load('20px "'+f+'"').catch(()=>{})}
Object.defineProperties(WLM,Object.getOwnPropertyDescriptors({play,title,get S(){return S},get EX(){return EX},get acts(){return acts},get state(){return state},store,clockSecs,press,release}));
