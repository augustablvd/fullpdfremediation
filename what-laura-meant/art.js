/* WHAT LAURA MEANT: drawing. Shapes are laid in as a smooth underpainting, then paintify() goes over them with
   thousands of brush strokes, the way the paperback covers were done in gouache. Results are cached. */
const INK='#21150f',Y='#f2c12e',G='#2f6b4c',GL='#8fb383',CR='#f6e7b4',RD='#c9321f',BL='#16285c',SK='#e9b48a';
const FLOOR=620;
/* repeatable wobble */
let _s=1;const seed=n=>{_s=n},rnd=()=>{_s=(_s*16807)%2147483647;return _s/2147483647},wob=a=>(rnd()-.5)*a;

/* ---------- people ---------- */
const CAST={
 L:{hair:'#d79a45',hd:'#7d451a',style:'long',lip:'#d0503f',eye:'#3f6ea0',h:1},
 B:{hair:'#4a2a1c',hd:'#150b09',style:'wave',lip:'#c21f1c',eye:'#4a6b46',h:1.06},
 E:{hair:'#b8481f',hd:'#5a1a0c',style:'pony',lip:'#d6301f',eye:'#3c7a55',h:.98},
 D:{hair:'#7a4a28',hd:'#4b2a15',style:'bob',lip:'#c85f50',eye:'#5a3a22',h:.95,glasses:1},
 M:{hair:'#54301c',hd:'#2d170d',style:'set',lip:'#a83a35',eye:'#3a3a3a',h:1.02},
 P:{hair:'#b9b4ad',hd:'#827c78',style:'bun',lip:'#a65a50',eye:'#55606a',h:.94,old:1},
 C:{hair:'#33231b',hd:'#17100c',style:'part',lip:'#b9705a',eye:'#3b4a5a',h:1.1,man:1,skin:'#d59c70'},
 U:{hair:'#d9ab54',hd:'#9b742c',style:'crew',lip:'#bd735c',eye:'#4a78a0',h:1.12,man:1,skin:'#dca377'},
 K:{hair:'#8b8680',hd:'#5d5954',style:'crew',lip:'#a86a58',eye:'#444',h:1.04,man:1,skin:'#dfae88'}};
const FIT={ /* t top, s sleeve (none = bare arm), k skirt or trousers, l skirt length, w skirt width */
 skirt:{L:{t:'#d9989a',s:'#d9989a',k:'#3f5c3c',l:88,w:46,plaid:1},B:{t:Y,s:Y,k:'#33413c',l:86,w:26},E:{t:'#e2583b',s:'#e2583b',k:'#2f5268',l:92,w:50},D:{t:'#a9c08e',s:'#a9c08e',k:'#7c4d2d',l:86,w:44},M:{t:'#e9e2cc',s:'#e9e2cc',k:'#4d4a5e',l:82,w:24},P:{t:'#6f6880',s:'#6f6880',k:'#6f6880',l:74,w:30}},
 house:{t:'#6b6484',s:'#6b6484',k:'#6b6484',l:74,w:30,pearl:1},
 green:{t:G,s:G,k:G,l:84,w:42,pearl:1},yellow:{t:Y,s:Y,k:'#33413c',l:86,w:26},
 gown:{t:'#2e7d59',k:'#2e7d59',l:26,w:66,bare:1,pearl:1},party:{t:'#f0d06a',k:'#f0d06a',l:80,w:58,cap:1},
 smock:{t:'#e6e0cf',s:'#e6e0cf',k:'#d6d0bd',l:104,w:32,spots:1},
 coat:{t:'#c98f3a',s:'#c98f3a',k:'#c98f3a',l:80,w:36,coat:1},
 pj:{t:'#dfe7ea',s:'#dfe7ea',k:'#dfe7ea',l:60,w:28,soft:1},robe:{t:'#a8402f',s:'#a8402f',k:'#a8402f',l:46,w:34,coat:1,soft:1},
 masque:{t:'#7c2434',s:'#7c2434',k:'#7c2434',l:14,w:72,crown:1,pearl:1},pierrot:{t:'#f4efe0',s:'#f4efe0',k:'#f4efe0',l:60,w:44,ruff:1},
 showgirl:{t:'#e2483a',k:'#e2483a',l:104,w:52,cap:1,plume:1},queen:{t:RD,s:'#f4efe0',k:RD,l:20,w:62,crown:1},cat:{t:'#2b2933',s:'#2b2933',k:'#2b2933',l:86,w:34,ears:1},
 suit:{t:'#3b4656',s:'#3b4656',k:'#333c4a',man:1,tie:RD},letter:{t:G,s:Y,k:'#6a5a44',man:1},pirate:{t:'#f4efe0',s:'#f4efe0',k:'#26222d',man:1,sash:RD,scarf:1},mcoat:{t:'#7d6a4e',s:'#7d6a4e',k:'#39404c',man:1,tie:'#2f6b4c',hat:1},rail:{t:'#27314f',s:'#27314f',k:'#27314f',man:1,cap2:1}};
const COATS={L:'#a8503a',B:'#2f6b4c',E:'#caa03a'};
function fit(id,o){if(CAST[id].man&&o==='coat')o='mcoat';if(!o||o==='skirt')o=CAST[id].man?(id==='K'?'rail':'suit'):'skirt';let f=o==='skirt'?FIT.skirt[id]||FIT.skirt.D:FIT[o]||FIT.skirt.D;if(o==='coat'&&COATS[id])f={...f,t:COATS[id],s:COATS[id],k:COATS[id]};if(o==='pj'&&id==='B')f={...f,t:'#c9d6a8',s:'#c9d6a8',k:'#c9d6a8'};return f}
function dk(h,f=.68){const n=parseInt(h.slice(1),16);const c=i=>Math.round(((n>>i)&255)*f);return`rgb(${c(16)},${c(8)},${Math.min(255,c(0)+14)})`}

/* ---------- the brush ---------- */
const mkc=(w,h,rf)=>{const c=document.createElement('canvas');c.width=Math.max(1,Math.ceil(w));c.height=Math.max(1,Math.ceil(h));c.x=c.getContext('2d',rf?{willReadFrequently:true}:undefined);return c};
/* passes: [grid step, brush width, stroke length, opacity, edge threshold (0 paints everywhere)] */
function paintify(src,passes,sd=7,atop=true){const w=src.width,h=src.height,d=src.x.getImageData(0,0,w,h).data,out=mkc(w,h),o=out.x;seed(sd*7919+11);o.drawImage(src,0,0);if(atop)o.globalCompositeOperation='source-atop';o.lineCap='round';
 const at=(x,y)=>((y<0?0:y>=h?h-1:y|0)*w+(x<0?0:x>=w?w-1:x|0))*4,lum=i=>d[i]*.3+d[i+1]*.59+d[i+2]*.11;
 for(const[st,bw,bl,al,th]of passes){const nx=Math.ceil(w/st),ny=Math.ceil(h/st),n=nx*ny;let k=0;const hop=(()=>{let p=Math.floor(n*.618)|1;const g=(a,b)=>b?g(b,a%b):a;while(g(p,n)>1)p+=2;return p})();
  for(let c=0;c<n;c++){k=(k+hop)%n;const x=(k%nx+rnd())*st,y=((k/nx|0)+rnd())*st,i=at(x,y);if(d[i+3]<150)continue;const e=Math.max(2,bw*.55),gx=lum(at(x+e,y))-lum(at(x-e,y)),gy=lum(at(x,y+e))-lum(at(x,y-e)),m=Math.abs(gx)+Math.abs(gy);if(m<th)continue;
   const a=m>9?Math.atan2(gx,-gy):Math.sin(x*.0043+sd)*1.5+Math.cos(y*.0061+x*.0017)*1.7,L=bl*(.55+rnd()*.7)*(m>60?.6:1)/2,cx=Math.cos(a)*L,cy=Math.sin(a)*L,bend=(rnd()-.5)*L*.7,j=(rnd()-.5)*26*(th?.6:1),wm=(rnd()-.5)*12;
   const r=d[i]+j+wm,g=d[i+1]+j,b=d[i+2]+j-wm;o.globalAlpha=al;o.strokeStyle=`rgb(${r|0},${g|0},${b|0})`;o.lineWidth=bw*(.6+rnd()*.6);o.beginPath();o.moveTo(x-cx,y-cy);o.quadraticCurveTo(x-cy/L*bend,y+cx/L*bend,x+cx,y+cy);o.stroke();
   if(bw>3.4&&rnd()<.55){const q=(rnd()<.5?-1:1)*bw*.26,t=rnd()<.5?22:-24;o.globalAlpha=al*.5;o.strokeStyle=`rgb(${r+t|0},${g+t|0},${b+t|0})`;o.lineWidth=bw*.16;o.beginPath();o.moveTo(x-cx-cy/L*q,y-cy+cx/L*q);o.quadraticCurveTo(x-cy/L*(bend+q),y+cx/L*(bend+q),x+cx-cy/L*q,y+cy+cx/L*q);o.stroke()}}}
 return out}
/* a painted, cached cut-out. fn draws in world units with (ox,oy) as origin. */
const SPR=new Map();
function sprite(key,w,h,ox,oy,q,fn,passes){let c=SPR.get(key);if(c){SPR.delete(key);SPR.set(key,c);return c}const s=mkc(w*q,h*q,1);s.x.scale(q,q);s.x.translate(ox,oy);fn(s.x);c=paintify(s,passes,key.length%13+3);c.ox=ox;c.oy=oy;c.q=q;SPR.set(key,c);if(SPR.size>84)SPR.delete(SPR.keys().next().value);return c}
const blit=(x,c)=>x.drawImage(c,-c.ox,-c.oy,c.width/c.q,c.height/c.q);
const FINE=[[7,8,17,.62,0],[4,3.6,10,.6,16]],FACE=[[3.4,3.2,8,.42,0]],LOOSE=[[13,16,38,.72,0],[7,7,19,.65,20]];

const P2=s=>new Path2D(s),D2=Math.PI/180;
const rgb=h=>{if(h[0]!=='#')return h.match(/\d+/g).map(Number);if(h.length===4)h='#'+[...h.slice(1)].map(c=>c+c).join('');const n=parseInt(h.slice(1),16);return[n>>16,n>>8&255,n&255]};
const mix=(a,b,t,al=1)=>{a=rgb(a);b=rgb(b);return`rgba(${a.map((v,i)=>v+(b[i]-v)*t|0).slice(0,3)},${al})`};
const soft=(x,cx,cy,r,c,a,sx=1,rot=0)=>{x.save();x.translate(cx,cy);x.rotate(rot);x.scale(sx,1);const g=x.createRadialGradient(0,0,0,0,0,r);g.addColorStop(0,mix(c,c,0,a));g.addColorStop(1,mix(c,c,0,0));x.fillStyle=g;x.fillRect(-r,-r,r*2,r*2);x.restore()};
/* a solid form: turned away from the light in soft steps, warm in the shadow, no outline */
function form(x,p,col,lw=2.6,dx=7,dy=-3,sh,folds=0){const big=()=>{const q=new Path2D();q.rect(-900,-900,1800,1800);return q};x.fillStyle=col;x.fill(p);x.save();x.clip(p);const dark=mix(sh||col,'#24100a',sh?.35:.72),lite=mix(col,'#fff0c4',.6);
 for(const k of[.45,.9,1.5,2.2,3]){const q=big();q.addPath(p,new DOMMatrix([1,0,0,1,dx*k,dy*k]));x.globalAlpha=.21;x.fillStyle=dark;x.fill(q,'evenodd')}
 for(const k of[.35,.75]){const q=big();q.addPath(p,new DOMMatrix([1,0,0,1,-dx*k,-dy*k]));x.globalAlpha=.2;x.fillStyle=lite;x.fill(q,'evenodd')}
 x.globalAlpha=1;if(folds)for(const f of folds){x.strokeStyle=mix(col,f[1]>0?'#fff0c4':'#24100a',Math.abs(f[1]),.75);x.lineWidth=f[2]||5;x.lineCap='round';x.stroke(P2(f[0]))}x.restore();if(lw>2.3){x.globalAlpha=.28;x.strokeStyle='#24100a';x.lineWidth=1.3;x.lineJoin='round';x.stroke(p);x.globalAlpha=1}}
/* tapered limb. leg: with a calf */
function limb(x,sx,sy,a1,l1,a2,l2,w,cu,cl,leg){const kx=sx+Math.sin(a1*D2)*l1,ky=sy+Math.cos(a1*D2)*l1,ex=kx+Math.sin(a2*D2)*l2,ey=ky+Math.cos(a2*D2)*l2;
 const seg=(ax,ay,bx,by,wa,wm,wb,c)=>{const L=Math.hypot(bx-ax,by-ay)||1,ux=(bx-ax)/L,uy=(by-ay)/L,nx=-uy,ny=ux,mx=ax+ux*L*.36,my=ay+uy*L*.36,p=new Path2D();p.moveTo(ax+nx*wa,ay+ny*wa);p.quadraticCurveTo(mx+nx*wm*1.12,my+ny*wm*1.12,bx+nx*wb,by+ny*wb);p.arc(bx,by,wb,Math.atan2(ny,nx),Math.atan2(-ny,-nx),true);p.quadraticCurveTo(mx-nx*wm*1.12,my-ny*wm*1.12,ax-nx*wa,ay-ny*wa);p.arc(ax,ay,wa,Math.atan2(-ny,-nx),Math.atan2(ny,nx),true);form(x,p,c,1,w*.27,-1)};
 const r=w/2;if(leg==='pants'){seg(kx,ky,ex,ey,r*.86,r*.84,r*.72,cl);seg(sx,sy,kx,ky,r*1.05,r,r*.86,cu)}else if(leg){seg(kx,ky,ex,ey,r*.8,r*1.12,r*.42,cl);seg(sx,sy,kx,ky,r*1.2,r*1.05,r*.8,cu)}
 else{const sl=cu===cl;seg(kx,ky,ex,ey,r*.84,r*.86,sl?r*.62:r*.5,cl);seg(sx,sy,kx,ky,r*1.12,r*1.02,r*.84,cu);if(sl){x.strokeStyle=mix(cu,'#24100a',.6,.6);x.lineWidth=2;x.beginPath();x.moveTo(kx-r*.6,ky-3);x.quadraticCurveTo(kx,ky+3,kx+r*.7,ky-5);x.stroke()}}
 return[ex,ey,kx,ky]}
function hand(x,ex,ey,a,sk,s=1){x.save();x.translate(ex,ey);x.rotate(-a*D2);x.scale(s,s);form(x,P2('M-4,-3 C-5.5,3 -5,8 -4,12 C-3.5,17 -1,21 .6,20.5 C2.4,20 3.4,16 4,12 C5.5,13 7.6,12 7.4,9.6 C7,5 5.4,1 4,-3 Z'),sk,1,2.2,-1,'#a9603e');x.strokeStyle='rgba(110,50,30,.6)';x.lineWidth=.9;x.stroke(P2('M-1.6,11 L-1,18 M1.2,11 L1,18.5'));x.restore()}
/* hair: a dark mass with lit locks drawn through it */
function hair(x,p,H,HD,n,sd,box=[-46,-46,72,108]){x.fillStyle=mix(HD,H,.42);x.fill(p);x.save();x.clip(p);seed(sd*131+17);x.lineCap='round';
 for(let i=0;i<n;i++){const u=rnd(),cx=-4,cy=2,r=16+u*30,a0=-2.95+rnd()*2.6,t=rnd(),lit=Math.max(0,1-Math.abs(a0+1.15)*.75);x.strokeStyle=t<.38?mix(HD,'#0c0504',.3,.75):mix(H,'#ffe6a0',lit*.62*rnd()+.04,.72);x.lineWidth=1+rnd()*2.7;x.beginPath();
  if(rnd()<.55){x.ellipse(cx,cy,r*.86,r*1.04,0,a0,a0+.35+rnd()*.7);}else{const px=box[0]+rnd()*box[2]*.75,py=-12+rnd()*(box[3]-40),k=(rnd()-.5)*9;x.moveTo(px,py);x.bezierCurveTo(px-6+k,py+9,px+6+k,py+17,px-2+k,py+26)}x.stroke()}
 const g=x.createLinearGradient(-38,0,22,-20);g.addColorStop(0,mix(HD,'#0c0504',.5,.62));g.addColorStop(.55,mix(HD,HD,0,0));x.fillStyle=g;x.fillRect(-90,-110,190,240);x.restore()}

const HAIR={ /* back, front */
 long:['M-6,-37 C-32,-39 -37,-14 -33,2 C-40,12 -32,22 -38,32 C-46,42 -36,54 -28,54 C-24,63 -10,60 -9,50 C-2,46 -3,34 -5,24 L8,14 L6,-30 Z','M9,-37 C-10,-46 -33,-33 -31,-10 C-36,0 -26,8 -31,17 C-33,28 -24,34 -22,42 C-14,36 -21,26 -15,18 C-20,10 -13,4 -15,-5 C-9,-8 -5,-14 -2,-22 C4,-14 14,-17 22,-9 C27,-22 20,-35 9,-37 Z'],
 wave:['M-2,-38 C-32,-41 -38,-14 -32,4 C-39,12 -34,26 -24,27 C-16,33 -6,26 -4,16 L8,-20 Z','M6,-39 C-14,-48 -36,-32 -32,-9 C-36,2 -27,8 -26,15 C-20,21 -11,16 -14,8 C-19,2 -14,-6 -10,-10 C-2,-11 1,-18 3,-25 C9,-17 16,-20 22,-10 C29,-20 24,-36 6,-39 Z'],
 pony:['M-20,-26 C-40,-40 -58,-22 -50,-4 C-60,6 -46,16 -53,27 C-50,40 -38,38 -36,28 C-28,20 -36,10 -29,2 C-29,-6 -24,-12 -16,-14 Z','M8,-36 C-14,-44 -31,-28 -25,-6 L-15,-7 C-7,-11 -4,-18 -2,-25 C1,-15 11,-13 13,-21 C15,-14 20,-14 23,-9 C27,-24 20,-34 8,-36 Z'],
 bob:['M-2,-37 C-34,-40 -37,-10 -33,12 C-34,24 -16,28 -9,19 L6,-10 Z','M8,-36 C-14,-45 -35,-30 -32,-4 C-34,8 -31,19 -21,21 C-13,17 -17,6 -14,-6 C-2,-6 12,-14 23,-8 C27,-23 20,-34 8,-36 Z'],
 set:['M0,-40 C-35,-42 -39,-12 -32,2 C-37,14 -25,24 -14,18 L4,-10 Z','M6,-40 C-18,-47 -37,-28 -32,-6 C-34,6 -25,13 -17,9 C-20,0 -16,-8 -10,-12 C-2,-20 10,-22 23,-12 C28,-27 22,-39 6,-40 Z'],
 bun:['M-20,-34 a13,12 0 1 1 -3,22 Z','M8,-35 C-14,-42 -30,-28 -23,-2 L-15,-3 C-12,-14 -4,-20 4,-23 C12,-22 18,-18 22,-11 C25,-24 18,-33 8,-35 Z'],
 part:['M0,-36 C-28,-38 -31,-10 -22,10 L-12,10 L2,-10 Z','M4,-39 C-16,-42 -29,-27 -24,-4 L-16,2 L-13,-12 C-8,-16 -7,-20 -5,-25 C5,-18 16,-21 22,-10 C29,-25 22,-38 4,-39 Z'],
 crew:['M0,-34 C-26,-36 -28,-12 -21,8 L-13,8 L2,-10 Z','M-16,-34 C-6,-40 10,-41 18,-36 C24,-31 25,-20 22,-13 C12,-23 -4,-23 -13,-13 L-15,1 L-21,-4 C-26,-20 -24,-29 -16,-34 Z']};
function neck(x,c){const sk=c.skin||SK,man=c.man;
/* neck: always in the shadow of the jaw */
 const nk=P2(man?'M-14,12 C-14,30 -16,42 -20,52 L16,52 C12,42 11,32 11,22 Z':'M-10,14 C-9,30 -11,42 -17,52 L13,52 C7,43 6,32 7,22 Z');form(x,nk,sk,1,8,2,'#8a4428');x.save();x.clip(nk);soft(x,2,28,17,'#6e2f1c',.8,1.5);x.restore();}
function backhair(x,c){const H=c.hair,HD=c.hd,sd=c.style.length*7+(c.man?3:0);if(c.style==='pony')hair(x,P2('M-2,-36 C-30,-38 -33,-10 -23,8 L2,6 Z'),H,HD,60,sd);hair(x,P2(HAIR[c.style][0]),H,HD,150,sd)}
function face(x,c,m,t,o){const sk=c.skin||SK,shut=m==='shut'||o.blink,H=c.hair,HD=c.hd,man=c.man,HP=HAIR[c.style],sd=c.style.length*7+(man?3:0);
 const jaw=P2(man?'M-17,-16 C-12,-34 17,-36 21.5,-13 C22,-8 21,-5 22,-1 C23.4,6 22.6,12 22,18 C21.6,25 19,31 13,34 C7,36.5 0,32 -5,27 C-13,20 -17,11 -18,3 Z':'M-17,-14 C-12,-32 16,-34 21,-12 C21.8,-7 20.4,-4 21.4,0 C22.6,6 21.4,11 20,16 C18.4,24 15.4,30.5 10.5,32 C5.5,33 -1,28 -6,22.5 C-13,15 -17,10 -17.5,3 Z');
 const g=x.createLinearGradient(24,-12,-20,16);g.addColorStop(0,mix(sk,'#fff0cc',.42));g.addColorStop(.42,sk);g.addColorStop(.75,mix(sk,'#9a4c2c',.5));g.addColorStop(1,mix(sk,'#5c2514',.72));x.fillStyle=g;x.fill(jaw);
 if(man||c.style==='pony'||c.style==='bun'){form(x,P2('M-13,-4 C-20,-8 -21,7 -13,9 Z'),mix(sk,'#9a4c2c',.4),1,2,-1);}
 x.save();x.clip(jaw);
 soft(x,-6,24,16,'#6e2f1c',.5,1.3,-.5);soft(x,-14,-18,18,'#5c2514',.5);soft(x,8,-26,17,'#5c2514',.4,1.6);           /* jaw, temple, under the hair */
 soft(x,2,-3.5,9,'#7a3820',.5,1.25);soft(x,17,-3.5,6.4,'#7a3820',.48);                                               /* sockets */
 soft(x,man?0:-1,11,11,man?'#b0583a':'#d2543f',man?.26:.5,1.15,-.35);if(!man)soft(x,19.5,9,5,'#d2543f',.35);
 soft(x,4.5,6,5.5,'#fff0cc',.34,1.5,-.4);soft(x,9,-17,10,'#fff3d6',.4,1.4);
 x.fillStyle='rgba(128,58,32,.42)';x.fill(P2('M9,-6 C10.5,0 9.6,6 9,10.4 C11,13 13,12.4 14.4,11.4 C13,5 12.6,-2 12,-8 Z'));      /* the shadow side of the nose */
 soft(x,14.8,2,3.6,'#fff6dc',.75,.55);soft(x,15.6,8.6,2.7,'#fff6dc',.85);x.fillStyle='rgba(98,36,20,.8)';x.fill(P2('M10.4,11.6 C12,13.6 15.6,13.4 17.6,11.4 C16,12 13,11.8 12,10.8 Z'));soft(x,13,14.6,4,'#8a4428',.42,1.2);
 const ly=man?22:20;soft(x,11,ly+6.6,4.6,'#7a3820',.52,1.3);soft(x,11,ly+(man?11:9.6),3.4,'#fff0cc',.42,1.2);if(man){soft(x,8,26,13,'#5b4a44',.3,1.2)}
 if(c.old){x.strokeStyle='rgba(120,60,40,.6)';x.lineWidth=1;x.stroke(P2('M-4,5 Q2,8 7,5 M3,13 Q1,18 3,23 M-8,-2 L-11,-4 M-8,1 L-12,2 M-2,-20 Q8,-22 18,-19'))}
 x.restore();
 /* eyes: heavy lids, dark lashes, the lit white kept small */
 const eye=(ex,w,far)=>{x.save();x.translate(ex,-2);x.lineCap='round';
  if(shut){x.fillStyle=mix(sk,'#8a4428',.3);x.fill(P2(`M${-w},0 C${-w*.5},-4.6 ${w*.6},-4.6 ${w},0 C${w*.5},3 ${-w*.5},3.4 ${-w},0 Z`));x.strokeStyle='#24100a';x.lineWidth=1.9;x.stroke(P2(`M${-w-.6},.2 Q0,4.4 ${w},.2`));if(!man){x.lineWidth=.9;x.stroke(P2(`M${-w},.6 l-2.2,1.6 M${-w*.6},1.8 l-1.4,2`))}}
  else{const dn=m==='sad'?1.1:.3,e=P2(`M${-w},.8 C${-w*.5},${-3.6+dn} ${w*.6},${-3.8+dn} ${w},-.2 C${w*.5},2.9 ${-w*.5},3.2 ${-w},.8 Z`);x.fillStyle='#e6d3bd';x.fill(e);x.save();x.clip(e);x.fillStyle=mix(c.eye,'#180d0a',.35);x.beginPath();x.arc(w*.2,-.2+dn*.5,2.9,0,7);x.fill();x.fillStyle='#120807';x.beginPath();x.arc(w*.24,-.2+dn*.5,1.5,0,7);x.fill();x.fillStyle='rgba(50,18,10,.45)';x.fillRect(-w,-4+dn,w*2,2.4);x.fillStyle='#fffbe8';x.beginPath();x.arc(w*.2+1,-1+dn,.75,0,7);x.fill();x.restore();
   x.fillStyle='#1d0c08';x.fill(P2(man?`M${-w-.6},.8 C${-w*.5},${-4.5+dn} ${w*.6},${-4.6+dn} ${w+.4},-.2 C${w*.5},${-3.3+dn} ${-w*.4},${-3.1+dn} ${-w-.6},.8 Z`:`M${-w-2.8},-1.8 C${-w*.7},${-4.4+dn} ${w*.5},${-5.6+dn} ${w+.6},-.3 C${w*.5},${-3.2+dn} ${-w*.4},${-3+dn} ${-w-.2},1.2 Z`));
   x.strokeStyle='rgba(96,38,20,.62)';x.lineWidth=.9;x.stroke(P2(`M${-w},-3.6 Q0,${-8+dn} ${w},-4`));x.lineWidth=.7;x.stroke(P2(`M${-w*.7},2.4 Q0,4 ${w*.8},1.8`))}x.restore()};
 eye(1.6,5.4);eye(16.6,3.3,1);
 x.fillStyle=mix(c.style==='crew'||c.old?HD:mix(H,HD,.72),'#1a0a06',.35,.92);const br=m==='sad'?['M-6.6,-8.4 C-2,-11.6 3,-13.6 7.6,-14.6 C4,-15.8 -2,-13.4 -6.6,-8.4 Z','M13.6,-14.4 C17,-13.6 19.4,-11.6 21,-9 C20,-12.6 17,-15.4 13.6,-14.4 Z']:m==='hot'?['M-6.6,-12.4 C-1,-13 3,-11.6 7.8,-8.4 C5,-13.6 -1,-15.8 -6.6,-12.4 Z','M13.4,-8.6 C16.6,-11.4 19,-12 21,-11.4 C19,-14.4 15.4,-13.4 13.4,-8.6 Z']:['M-7,-9.4 C-3,-13 2,-13.6 7.4,-11.6 C4,-15.6 -3,-15.6 -7,-9.4 Z','M13.6,-11.8 C16.4,-13.6 19,-12.8 21,-9.6 C20,-14.4 16.4,-15.6 13.6,-11.8 Z'];for(const b of br){const p=P2(b);x.fill(p);if(man){x.strokeStyle=x.fillStyle;x.lineWidth=1.2;x.stroke(p)}}
 /* mouth */
 const d=m==='sad'?1.2:m==='hot'?.8:0,lp=c.lip;
 if(m==='smile'){x.fillStyle='#4a120e';x.fill(P2(`M3.6,${ly-2} Q11,${ly-1} 18,${ly-2.6} Q15,${ly+5} 10,${ly+5} Q6,${ly+4} 3.6,${ly-2} Z`));x.fillStyle='#f4e6cf';x.fill(P2(`M5.4,${ly-1.4} Q11,${ly-.4} 16.6,${ly-1.8} Q14.6,${ly+2.4} 10,${ly+2.2} Q7,${ly+1.8} 5.4,${ly-1.4} Z`));x.strokeStyle=mix(lp,'#5a120c',.3);x.lineWidth=man?1.1:2;x.stroke(P2(`M3.4,${ly-2.2} Q8,${ly-3.4} 11,${ly-2.4} Q14,${ly-3.8} 18.2,${ly-2.8}`));x.strokeStyle=lp;x.lineWidth=man?1.3:2.5;x.stroke(P2(`M5,${ly+1.6} Q10,${ly+6.6} 16.4,${ly+.8}`))}
 else{x.fillStyle=mix(lp,'#4a0e0a',.42);x.fill(P2(`M4.4,${ly+d} Q8,${ly-3.2} 10.4,${ly-2.2} Q11.4,${ly-1.8} 12.4,${ly-2.4} Q14.6,${ly-3} 17.2,${ly+d-.6} Q11,${ly+1.4} 4.4,${ly+d} Z`));x.fillStyle=lp;x.fill(P2(`M5,${ly+d} Q11,${ly+1.4} 16.8,${ly+d-.5} Q14,${ly+(man?3.2:4.8)} 10.6,${ly+(man?3.2:4.8)} Q7.4,${ly+4} 5,${ly+d} Z`));x.strokeStyle='#3c0c08';x.lineWidth=.9;x.stroke(P2(`M4,${ly+d+.2} Q11,${ly+(d?.2:1.7)} 17.4,${ly+d-.5}`));if(!man)soft(x,11.6,ly+2.6,2,'#ffd9c4',.7,1.4)}
 if(c.glasses){x.strokeStyle='#3a1a0e';x.lineWidth=1.8;x.beginPath();x.ellipse(1.6,-1.4,8.2,6.8,0,0,7);x.moveTo(21.6,-1.4);x.ellipse(16.8,-1.4,4.8,6.4,0,0,7);x.moveTo(-6.6,-2.6);x.lineTo(-15,-4.6);x.stroke();x.strokeStyle='rgba(255,250,225,.65)';x.lineWidth=1.1;x.stroke(P2('M-3,-5.4 L0,-7'))}
 hair(x,P2(HP[1]),H,HD,210,sd+1);if(!man)soft(x,-2,-34,15,mix(H,'#ffe9a8',.6),.42,1.5,-.3);
 if(c.style==='pony')form(x,P2('M-24,-20 L-38,-32 L-32,-16 L-40,-6 Z'),'#caa03a',1,3,-2)}
/* a: {id,x,dir,pose,mood,outfit,walk,t,carry} drawn with its feet at a.x, FLOOR */
const phase=a=>a.moving?Math.round((a.walk||0)/(Math.PI/4))%8:-1;
function bodySprite(a,c,f,sk,pose){const ph=phase(a),k=['b',a.id,a.outfit||'',pose,ph,a.carry?1:0].join('|');return sprite(k,300,400,150,370,2,x=>body(x,{...a,moving:ph>=0,walk:ph*Math.PI/4},c,f,sk,pose),FINE)}
function headSprite(a,c,f,m){const k=['h',a.id,a.outfit||'',m,a.blink?1:0].join('|');return sprite(k,130,190,72,112,3.1,x=>head(x,a,c,f,m),FACE)}
function figure(x,a,c,f,sk,pose,m){const w=a.walk||0,man=c.man,sit=pose==='sit'?58:0,bob=a.moving?Math.abs(Math.cos(w))*3:0,br=still2?0:Math.sin((a.t||0)*1.7+a.id.charCodeAt(0))*.6;x.save();x.translate(0,sit-bob);const b=bodySprite(a,c,f,sk,pose),hd=()=>{x.translate(man?3:2,(man?-290:-277)+br);x.rotate((m==='sad'||m==='shut'?6:m==='smile'?-4:0)*D2+(pose==='hug'?.1:0));x.scale(man?.94:.88,man?.94:.88)};x.save();hd();blit(x,sprite('r|'+a.id,130,190,72,112,2.6,y=>backhair(y,c),FACE));x.restore();x.save();x.translate(0,-sit);blit(x,b);x.restore();
 hd();blit(x,headSprite(a,c,f,m));x.restore()}
const still2=matchMedia('(prefers-reduced-motion: reduce)').matches;
function warm(a){let i=0;const go=()=>{if(i>=8)return;const c=CAST[a.id],f=fit(a.id,a.outfit);bodySprite({...a,moving:1,walk:i++*Math.PI/4},c,f,c.skin||SK,'stand');setTimeout(go,30)};setTimeout(go,60)}
function person(x,a){const c=CAST[a.id],f=fit(a.id,a.outfit),sk=c.skin||SK,pose=a.pose||'stand',m=a.mood||'n';
 x.save();x.translate(a.x,(a.y||FLOOR));
 if(pose==='lie'){x.translate(0,-112);x.scale(a.dir,1);x.save();x.translate(-10,0);x.rotate(-82*D2);x.translate(0,285);x.translate(-6,0);figure(x,a,c,f,sk,'lie',m);x.restore();x.restore();return}
 if(pose==='hoist'){x.translate(8*a.dir,-262);x.scale(-a.dir,1);x.rotate(96*D2);x.scale(c.h*.94,c.h*.94);x.translate(0,168);figure(x,a,c,f,sk,'hoist',m);x.restore();return}
 x.scale(a.dir*c.h,c.h);
 if(!a.y&&pose!=='sit'){x.fillStyle='rgba(20,16,40,.28)';x.beginPath();x.ellipse(-8,2,(f.w||30)+14,8,0,0,7);x.fill()}
 figure(x,a,c,f,sk,pose,m);x.restore()}
function body(x,a,c,f,sk,pose,m){const w=a.walk||0,t=a.t||0,sw=Math.sin(w),br=Math.sin(t*1.7+(a.id.charCodeAt(0)))*1.1,sit=pose==='sit',bob=0;
 const dy=sit?58:0;x.translate(0,dy-bob);
 const man=c.man,sh=man?-250:-238,sx=man?31:23;
 /* arms: near arm in front, far arm behind */
 let A1=[8,22],A2=[14,30];
 if(a.moving){A1=[sw*24,sw*24+14];A2=[-sw*24,-sw*24+16]}
 if(sit){A1=[18,72];A2=[26,78]}
 if(pose==='hug'){A1=[52,96];A2=[62,112]}
 if(pose==='reach'){A2=[62,84]}
 if(pose==='hoist'){A1=[150,170];A2=[160,185]}
 if(pose==='haul'){A1=[100,185];A2=[70,170]}
 if(pose==='drive'){A1=[40,80];A2=[50,84]}
 if(a.carry)A1=[4,2];
 const slv=f.s,aw=man?21:15.5,up=slv||(f.cap?f.t:sk),lo=slv||sk;
 const arm=(s,ang)=>{const r=limb(x,s*sx-(s>0?3:-2),sh+12,ang[0],man?54:50,ang[1],man?50:46,aw,up,lo);hand(x,r[0],r[1],ang[1],sk,man?1.25:1);return r};
 if(pose!=='lie')arm(1,A2);
 /* legs */
 if(pose==='lie'){}else if(sit){if(man){limb(x,-6,-152,80,62,2,92,26,f.k,f.k,'pants');limb(x,4,-152,84,66,4,92,26,f.k,f.k,'pants');shoe(x,64,-58,man);shoe(x,74,-56,man)}
  else{limb(x,58,-138,6,50,2,34,17,sk,sk,1);limb(x,50,-138,2,50,-2,34,17,sk,sk,1);shoe(x,60,-54);shoe(x,50,-54);form(x,P2('M-20,-190 L16,-190 C40,-172 66,-166 76,-154 C80,-130 74,-112 68,-104 L34,-108 C20,-118 -18,-118 -26,-132 Z'),f.k,2.6,6,-4)}}
 else{const s1=a.moving?sw*22:-3,s2=a.moving?-sw*22:4,lift=v=>v<0?v*1.1-6:v*.5;
  if(man){let r=limb(x,9,-158,s2,78,lift(s2),74,29,f.k,f.k,'pants');shoe(x,r[0],r[1]+3,1);r=limb(x,-9,-158,s1,78,lift(s1),74,29,f.k,f.k,'pants');shoe(x,r[0],r[1]+3,1)}
  else{const bare=f.soft;let r=limb(x,7,-150,s2,76,lift(s2),68,18,sk,sk,1);shoe(x,r[0],r[1]+3,0,bare&&sk);r=limb(x,-7,-150,s1,76,lift(s1),68,18,sk,sk,1);shoe(x,r[0],r[1]+3,0,bare&&sk);
   const l=f.l,W=f.w,k=a.moving?sw*6:0;const p=P2(`M-17,-188 C-30,-165 ${-W+k},${-l-30} ${-W-3+k},${-l} Q${-W/2+k},${-l+9} ${k},${-l+4} Q${W/2+k},${-l+10} ${W+k},${-l} C${W-2+k},${-l-34} 26,-168 15,-188 Z`);form(x,p,f.k,2.6,9,-4,0,[-.62,-.3,.06,.38,.68].flatMap((i,n)=>[[`M${i*16},-176 Q${i*W*.75},-140 ${i*W+k},${-l+6}`,-.55,W>40?8:4],[`M${i*16+5},-172 Q${i*W*.75+8},-140 ${i*W+9+k},${-l+6}`,.32,W>40?6:3]]));
   x.save();x.clip(p);if(f.plaid){x.strokeStyle='rgba(205,170,70,.5)';x.lineWidth=2.5;for(let i=-4;i<5;i++){x.beginPath();x.moveTo(i*5,-188);x.lineTo(i*14+k,-l+10);x.stroke()}for(let i=0;i<4;i++){x.beginPath();x.moveTo(-70,-168+i*24);x.quadraticCurveTo(0,-160+i*24,70,-168+i*24);x.stroke()}}
   if(f.spots){x.fillStyle='#3f77b8';for(const[i,j]of[[-14,-140],[8,-122],[18,-150]]){x.beginPath();x.arc(i,j,5,0,7);x.fill()}}x.restore()}}
 /* neck, tucked into the collar */
 x.save();x.translate(man?3:2,man?-290:-277);x.scale(man?.94:.88,man?.94:.88);neck(x,c);x.restore();
 /* torso */
 if(man){form(x,P2('M-31,-247 C-20,-256 16,-256 30,-246 C32,-215 26,-180 24,-146 L-24,-146 C-27,-180 -34,-215 -31,-247 Z'),f.t,2.6,10,-3,0,[['M-18,-236 Q-20,-200 -14,-150',-.5,6],['M22,-232 Q24,-200 17,-156',.35,7],['M-10,-172 Q4,-164 20,-170',-.45,4]]);
  if(f.tie){x.fillStyle='#fff8e4';x.fill(P2('M-2,-253 L18,-253 L11,-206 Z'));x.fillStyle=f.tie;x.fill(P2('M7,-250 L13,-250 L14,-216 L11,-208 L8,-216 Z'));x.strokeStyle=INK;x.lineWidth=2;x.stroke(P2('M-4,-253 L11,-204 L19,-253 M11,-204 L11,-148'))}
  if(f.sash){x.fillStyle=f.sash;x.strokeStyle=INK;x.lineWidth=2;const p=P2('M-26,-168 L25,-168 L25,-150 L-25,-150 Z');x.fill(p);x.stroke(p)}
  if(a.outfit==='letter'){x.fillStyle=Y;x.font='bold 24px Georgia';x.fillText('W',-20,-208)}}
 else{const bodice=f.bare||f.cap?'M-23,-226 C-14,-214 4,-214 20,-227 C26,-214 23,-203 17,-198 C15,-192 15,-190 16,-185 L-17,-185 C-17,-196 -24,-208 -23,-226 Z':'M-24,-240 C-14,-247 10,-247 21,-240 C28,-222 25,-206 18,-199 C15,-194 15,-190 16,-185 L-17,-185 C-17,-196 -27,-212 -24,-240 Z';
  if(f.bare||f.cap)form(x,P2('M-23,-239 C-12,-247 10,-247 20,-239 L21,-220 L-22,-220 Z'),sk,2.2,7,-2,'#dc9f78');
  form(x,P2(bodice),f.t,2.6,8,-3,0,[['M12,-222 Q4,-208 8,-190',-.4,5],['M-10,-226 Q-12,-208 -8,-190',-.45,5],['M4,-226 Q14,-218 14,-210',.45,8],['M-2,-200 Q6,-196 13,-199',-.4,3]]);
  if(f.coat||f.plaid){x.strokeStyle=mix(f.t,'#24100a',.55,.8);x.lineWidth=2.4;x.stroke(P2('M-6,-245 L8,-214 L16,-243 M8,-214 L6,-187'));if(!f.soft){x.fillStyle=INK;for(const j of[-206,-196]){x.beginPath();x.arc(4,j,1.8,0,7);x.fill()}}}
  if(!f.coat){x.fillStyle=dk(f.k,.62);x.fill(P2('M-17,-190 L16,-190 L16,-184 L-17,-184 Z'))}}
 /* near arm */
 if(a.carry){const r=arm(-1,A1);x.save();x.translate(r[0],r[1]+16);form(x,P2('M-44,4 L40,4 L40,58 L-44,58 Z'),'#a9672f',2.6,8,-4);x.strokeStyle=INK;x.lineWidth=2.4;x.stroke(P2('M-12,4 L-12,-5 L10,-5 L10,4 M-28,4 L-28,58 M24,4 L24,58'));x.restore()}else if(pose!=='haul'&&pose!=='lie')arm(-1,A1);
}
function head(x,a,c,f,m){const man=c.man;x.save();
 face(x,c,m,0,a);
 if(f.pearl){x.fillStyle='#fff6dc';x.strokeStyle=INK;x.lineWidth=1;for(let i=0;i<7;i++){x.beginPath();x.arc(-9+i*3.4,40+Math.sin(i/6*3.14)*6,2.5,0,7);x.fill();x.stroke()}}
 if(f.crown){form(x,P2('M-16,-34 L-20,-56 L-8,-44 L2,-62 L10,-45 L22,-56 L18,-34 Q0,-42 -16,-34 Z'),Y,2.3,4,-2)}
 if(f.ears){form(x,P2('M-18,-34 L-20,-54 L-4,-40 Z'),'#2b2933',2.2,3,-2);form(x,P2('M6,-40 L18,-55 L20,-34 Z'),'#2b2933',2.2,3,-2)}
 if(f.ruff){form(x,P2('M-30,36 q6,-9 12,0 q6,-10 12,0 q6,-10 12,0 q6,-10 12,0 q8,-6 9,2 q-4,12 -12,10 q-22,10 -40,0 q-9,0 -5,-12 Z'),'#fffaf0',2.2,4,-3);form(x,P2('M-14,-34 L-2,-78 L16,-36 Q2,-44 -14,-34 Z'),'#fffaf0',2.3,5,-2);x.fillStyle=INK;x.beginPath();x.arc(-1,-56,4,0,7);x.fill()}
 if(f.plume){form(x,P2('M-10,-34 C-34,-60 -22,-92 -2,-98 C-8,-82 4,-80 0,-66 C10,-76 18,-66 10,-54 C6,-44 0,-38 -10,-34 Z'),Y,2.2,5,-2)}
 if(f.scarf)form(x,P2('M-22,-14 C-26,-38 0,-46 22,-32 L23,-18 C8,-26 -8,-24 -22,-14 L-38,-4 L-34,-18 Z'),RD,2.3,4,-3);
 if(f.hat||f.cap2)form(x,P2(f.hat?'M-34,-22 C-20,-28 -20,-30 -19,-40 C-16,-58 12,-58 18,-42 L20,-28 C28,-26 36,-22 36,-18 C14,-28 -14,-26 -34,-22 Z':'M-24,-22 L-24,-42 L22,-46 L24,-26 L38,-18 C16,-22 -4,-20 -24,-22 Z'),f.hat?'#5e4d38':'#27314f',2.4,5,-3);
 x.restore()}
function shoe(x,ex,ey,man,bare){form(x,P2(`M${ex-7},${ey-7} C${ex-9},${ey+3} ${ex-8},${ey+5} ${ex-6},${ey+5} L${ex+(man?21:16)},${ey+5} C${ex+(man?22:17)},${ey-1} ${ex+8},${ey-3} ${ex+6},${ey-8} Z`),bare||(man?'#4a2b1c':'#7a2a20'),2,3,-2)}

/* ---------- scenery ---------- */
const box=(x,a,b,w,h,c,lw=2.6)=>{const p=new Path2D();p.moveTo(a+wob(3),b+wob(3));p.lineTo(a+w+wob(3),b+wob(3));p.lineTo(a+w+wob(3),b+h+wob(3));p.lineTo(a+wob(3),b+h+wob(3));p.closePath();if(c){const r=x.createLinearGradient(a,b,a+w*.55,b+h);r.addColorStop(0,mix(c,'#fff0c4',.2));r.addColorStop(.4,c);r.addColorStop(1,mix(c,'#24100a',.42));x.fillStyle=r;x.fill(p)}if(lw){x.strokeStyle='rgba(36,16,10,.6)';x.lineWidth=lw*.7;x.lineJoin='round';x.stroke(p)}return p};
const flat=(x,a,b,w,h,c)=>{x.fillStyle=c;x.fillRect(a,b,w,h)};
const line=(x,s,c=INK,w=2.4)=>{x.strokeStyle=c;x.lineWidth=w;x.lineCap='round';x.stroke(P2(s))};
const shp=(x,s,c,lw=2.6)=>{const p=P2(s);x.fillStyle=c;x.fill(p);if(lw){x.save();x.clip(p);for(const k of[1,2,3.4]){const q=new Path2D();q.rect(-2000,-2000,8000,8000);q.addPath(p,new DOMMatrix([1,0,0,1,-7*k,-6*k]));x.fillStyle='rgba(36,16,10,.17)';x.fill(q,'evenodd')}const u=new Path2D();u.rect(-2000,-2000,8000,8000);u.addPath(p,new DOMMatrix([1,0,0,1,6,6]));x.fillStyle='rgba(255,240,196,.2)';x.fill(u,'evenodd');x.restore();x.strokeStyle='rgba(36,16,10,.45)';x.lineWidth=lw*.5;x.lineJoin='round';x.stroke(p)}};
/* scrubbed umber over a finished lay-in, so the light comes out of the dark */
function glaze(x,W,H,k=1){x.save();x.globalCompositeOperation='multiply';x.fillStyle=`rgba(214,184,128,${.62*k})`;x.fillRect(0,0,W,H);for(let i=0;i<W/62;i++){const a=rnd()*W,b=rnd()*H*.66;soft(x,a,b,90+rnd()*150,'#33230f',(.22+rnd()*.3)*k,1.5,rnd()*3)}const g=x.createLinearGradient(0,0,0,H);g.addColorStop(0,`rgba(38,28,14,${.72*k})`);g.addColorStop(.34,'rgba(38,28,14,0)');g.addColorStop(.86,'rgba(38,28,14,0)');g.addColorStop(1,`rgba(38,28,14,${.55*k})`);x.fillStyle=g;x.fillRect(0,0,W,H);for(const s of[0,1]){const q=x.createLinearGradient(s?W:0,0,s?W-360:360,0);q.addColorStop(0,`rgba(30,22,12,${.7*k})`);q.addColorStop(1,'rgba(30,22,12,0)');x.fillStyle=q;x.fillRect(0,0,W,H)}x.restore()}
function room(x,W,wall,wall2,floor,pat){flat(x,0,0,W,720,wall);
 x.save();x.globalAlpha=.4;if(pat==='stripe')for(let i=0;i<W;i+=44)flat(x,i,0,20,430,wall2);
 if(pat==='flower'){x.fillStyle=wall2;for(let i=20;i<W;i+=62)for(let j=(i/62|0)%2*28+30;j<430;j+=60){for(let k=0;k<5;k++){x.beginPath();x.arc(i+Math.cos(k*1.26)*6,j+Math.sin(k*1.26)*6,4.4,0,7);x.fill()}}}x.restore();
 flat(x,0,430,W,120,dk(wall,.82));for(let i=0;i<W;i+=92)box(x,i+8,444,76,92,null,1.6);box(x,-10,424,W+20,12,CR,2.2);box(x,-10,546,W+20,16,CR,2.2);
 flat(x,0,562,W,160,floor);x.strokeStyle=dk(floor,.75);x.lineWidth=2;for(let j=582;j<720;j+=26){x.beginPath();x.moveTo(0,j);x.lineTo(W,j+wob(3));x.stroke();for(let i=rnd()*200;i<W;i+=180+rnd()*120){x.beginPath();x.moveTo(i,j-26);x.lineTo(i,j);x.stroke()}}
 x.save();x.globalAlpha=.16;const g=x.createLinearGradient(0,0,0,260);g.addColorStop(0,INK);g.addColorStop(1,'transparent');x.fillStyle=g;x.fillRect(0,0,W,260);x.restore()}
function win(x,a,b,w,h,sky,cur){box(x,a-12,b-12,w+24,h+24,CR);box(x,a,b,w,h,sky);shp(x,`M${a+w*.1},${b+h} C${a+w*.3},${b+h*.5} ${a+w*.7},${b+h*.6} ${a+w},${b+h*.7} L${a+w},${b+h} Z`,'rgba(30,70,55,.55)',0);line(x,`M${a+w/2},${b} V${b+h} M${a},${b+h/2} H${a+w}`,CR,9);line(x,`M${a+w/2-5},${b} V${b+h} M${a},${b+h/2-5} H${a+w}`,INK,1.4);box(x,a-20,b+h+10,w+40,13,CR);
 if(cur){for(const s of[-1,1]){const e=s<0?a-26:a+w+26;shp(x,`M${e},${b-26} C${e-s*46},${b+h*.3} ${e-s*60},${b+h*.45} ${e-s*18},${b+h*.62} L${e-s*30},${b+h+64} L${e+s*16},${b+h+64} L${e+s*12},${b-26} Z`,cur)}box(x,a-44,b-36,w+88,14,'#8a5a2b')}}
function door(x,a,c='#7a4a28',n){box(x,a-66,236,132,326,CR);box(x,a-54,250,108,312,c);box(x,a-40,270,80,110,dk(c,.85),2);box(x,a-40,400,80,130,dk(c,.85),2);x.fillStyle=Y;x.strokeStyle=INK;x.lineWidth=2;x.beginPath();x.arc(a+40,412,6.5,0,7);x.fill();x.stroke();if(n){box(x,a-20,300,40,26,CR,1.8);x.fillStyle=INK;x.font='bold 18px Georgia';x.textAlign='center';x.fillText(n,a,319);x.textAlign='left'}}
function lamp(x,a,b,c=Y){line(x,`M${a},${b} V${b-54}`,INK,5);shp(x,`M${a-18},${b} h36 l-6,-9 h-24 Z`,'#8a5a2b');shp(x,`M${a-18},${b-96} h36 l16,46 h-68 Z`,c)}
function bed(x,a,c){shp(x,`M${a-190},620 V420 q14,-22 28,0 V620 Z`,'#7a4a28');box(x,a-176,520,350,50,'#eee4c8');shp(x,`M${a-178},524 h354 v66 q-90,16 -354,0 Z`,c);x.save();x.globalAlpha=.4;for(let i=a-150;i<a+170;i+=44)line(x,`M${i},528 q4,30 0,62`,INK,1.5);x.restore();box(x,a+164,460,22,160,'#7a4a28');shp(x,`M${a-160},522 q0,-34 44,-34 q46,0 44,34 Z`,'#fffaf0')}
/* blanket drawn over somebody lying down; a is the bed's centre */
function blanket(x,a,c){x.save();x.translate(a,0);blit(x,sprite('bl'+c,290,170,90,-450,2,y=>blanket0(y,0,c),FINE));x.restore()}
function blanket0(x,a,c){shp(x,`M${a-66},510 C${a-20},470 ${a+80},484 ${a+176},508 V592 q-120,14 -250,0 Z`,c);shp(x,`M${a-70},514 C${a-46},488 ${a-28},480 ${a-6},482 L${a-16},516 Q${a-50},526 ${a-74},530 Z`,'#fffaf0')}
function desk(x,a,w,c='#8a5a2b'){box(x,a-w/2,488,w,16,c);box(x,a-w/2+8,504,70,116,dk(c,.86));line(x,`M${a-w/2+30},540 h26 M${a-w/2+30},580 h26`,Y,4);box(x,a+w/2-22,504,13,116,c)}
function books(x,a,b,w,h){let i=a;while(i<a+w-7){const t=9+rnd()*13,k=h*(.66+rnd()*.3);const c=['#2f6b4c','#a8402f','#d9a52a','#3b4a68','#7a4a28','#8fb383','#5c3044'][rnd()*7|0];if(i+t>a+w)break;flat(x,i,b-k,t,k,c);x.strokeStyle=INK;x.lineWidth=1.5;x.strokeRect(i,b-k,t,k);flat(x,i+2,b-k*.8,t-4,3,'rgba(255,240,190,.6)');i+=t}}
function frame(x,a,b,w,h,c,f){box(x,a,b,w,h,'#8a5a2b');box(x,a+9,b+9,w-18,h-18,c,1.8);if(f)f(a+9,b+9,w-18,h-18)}
function tree(x,a,h,c){shp(x,`M${a-14},640 C${a-6},500 ${a-20},440 ${a-8},${620-h*.6} L${a+12},${620-h*.6} C${a+12},460 ${a+8},540 ${a+20},640 Z`,'#5b3a26');for(const[i,j,r]of[[-58,-.56,66],[56,-.6,70],[-20,-.74,84],[30,-.86,66]]){const px=a+i,py=620+j*h;shp(x,`M${px-r},${py} q${-r*.1},${-r*.7} ${r*.6},${-r*.75} q${r*.7},${-r*.3} ${r*1.1},${r*.25} q${r*.5},${r*.5} 0,${r*.85} q${-r*.8},${r*.4} ${-r*1.2},${r*.1} q${-r*.5},0 ${-r*.5},${-r*.45} Z`,c,2.2)}}
function streetlamp(x,a){line(x,`M${a},640 V250`,INK,9);line(x,`M${a},640 V250`,'#39454a',5);shp(x,`M${a-20},250 l8,-44 h24 l8,44 Z`,Y)}
function carbody(x,a,c){/* open side of a '53 sedan */
 shp(x,`M${a-330},560 C${a-338},500 ${a-300},470 ${a-220},462 L${a-150},330 C${a-60},306 ${a+80},306 ${a+140},332 L${a+214},458 C${a+320},462 ${a+356},490 ${a+350},560 Z`,c,3.4);
 shp(x,`M${a-190},460 L${a-134},346 C${a-60},326 ${a+70},326 ${a+126},346 L${a+186},460 Z`,'#22335c',2.6)}
function carfront(x,a,c){shp(x,`M${a-334},562 C${a-340},510 ${a-330},490 ${a-290},482 L${a+300},482 C${a+344},490 ${a+356},520 ${a+350},562 L${a+350},590 H${a-334} Z`,c,3.4);line(x,`M${a-326},520 C${a-100},506 ${a+200},506 ${a+342},520`,'#f7ecc8',6);line(x,`M${a-20},486 V586 M${a+30},506 h30`,INK,2.4);for(const i of[-210,220]){x.fillStyle=INK;x.beginPath();x.arc(a+i,592,56,0,7);x.fill();x.fillStyle='#f3ead0';x.beginPath();x.arc(a+i,592,34,0,7);x.fill();x.fillStyle='#8b8f98';x.beginPath();x.arc(a+i,592,20,0,7);x.fill()}shp(x,`M${a+322},500 q26,4 24,26 h-20 Z`,Y,2.2)}
function clock(x,a,b,r,secs){if(x.later)return x.later.push(y=>clock(y,a,b,r,secs));/* secs past ten o'clock */
 x.save();x.translate(a,b);x.fillStyle=INK;x.beginPath();x.arc(0,0,r+9,0,7);x.fill();x.fillStyle='#fbeeba';x.beginPath();x.arc(0,0,r,0,7);x.fill();x.strokeStyle=INK;for(let i=0;i<60;i++){x.lineWidth=i%5?1.2:3.6;const q=i*6*D2;x.beginPath();x.moveTo(Math.sin(q)*r*.93,-Math.cos(q)*r*.93);x.lineTo(Math.sin(q)*r*(i%5?.87:.78),-Math.cos(q)*r*(i%5?.87:.78));x.stroke()}
 const hd=(q,l,w,c)=>{x.strokeStyle=c;x.lineWidth=w;x.lineCap='round';x.beginPath();x.moveTo(-Math.sin(q)*r*.14,Math.cos(q)*r*.14);x.lineTo(Math.sin(q)*l,-Math.cos(q)*l);x.stroke()};
 const mn=secs/60;hd((10*60+mn)/720*2*Math.PI,r*.5,r*.09,INK);hd(mn/60*2*Math.PI,r*.76,r*.06,INK);hd((secs|0)%60/60*2*Math.PI,r*.84,2,RD);x.fillStyle=INK;x.beginPath();x.arc(0,0,r*.06,0,7);x.fill();x.restore()}
const DAY='#bfe0d2',DUSK='#e8a04a',NITE='#1a2c66';
const moonSky=(x,W)=>{const g=x.createLinearGradient(0,0,0,600);g.addColorStop(0,'#0f1c4c');g.addColorStop(1,'#35509a');x.fillStyle=g;x.fillRect(0,0,W,720);x.fillStyle='#f6e7b4';for(let i=0;i<W/22;i++){x.beginPath();x.arc(rnd()*W,rnd()*360,rnd()*1.7+.5,0,7);x.fill()}};

/* Each scene: W width, draw(x,W,mode) paints once; lights [x,y,r] glow at night; fore() paints over people. */
const SCENES={
porch:{W:1400,lights:[[1200,300,300],[760,380,190],[320,240,220]],draw(x,W,m){
 if(m==='day'){const g=x.createLinearGradient(0,0,0,600);g.addColorStop(0,'#f2c12e');g.addColorStop(1,'#fae7a6');x.fillStyle=g;x.fillRect(0,0,W,720)}else moonSky(x,W);
 shp(x,'M-20,560 C160,430 330,470 520,520 L520,640 L-20,640 Z',m==='day'?'#c9c46a':'#1d3a55',0);tree(x,120,520,m==='day'?'#5f9360':'#27604c');
 flat(x,0,600,W,120,m==='day'?'#7ba768':'#2d5a4a');shp(x,'M0,640 L1400,628 L1400,672 L0,676 Z','#d8c491',2);
 box(x,560,120,860,490,'#f4ecd2');for(let j=150;j<600;j+=22)line(x,`M560,${j} H1420`,'#d8cba2',1.6);shp(x,'M520,130 L980,-60 L1440,130 Z',G);
 for(const i of[690,920]){win(x,i,320,130,170,m==='day'?DAY:'#f5cf5a');box(x,i-52,310,32,196,G);box(x,i+150,310,32,196,G)};for(const i of[640,820,1010,1240])win(x,i,170,76,86,m==='day'?DAY:(i===820?'#f5cf5a':NITE));
 box(x,540,280,900,22,CR);for(const i of[570,870,1090,1320])box(x,i,300,26,310,'#fffaf0');door(x,1200,G);shp(x,'M1080,600 h240 l20,22 h-280 Z','#d9cba4');box(x,340,470,150,70,CR);line(x,'M360,540 V640 M470,540 V640',INK,7);x.fillStyle=INK;x.font='bold 24px Georgia';x.fillText('LAMBDA',362,500);x.font='18px Georgia';x.fillText('HOUSE',384,524)}},
parlor:{W:1800,lights:[[540,400,260],[980,420,340],[1480,320,240]],draw(x,W,m){const n=m!=='day';room(x,W,'#a9c08a','#9ab47b','#b5793c','stripe');
 win(x,130,150,150,220,n?NITE:DAY,'#a8402f');shp(x,'M520,620 V210 q24,-20 48,0 q30,120 14,410 Z','#8d3425');
 box(x,300,440,80,14,'#7a4a28');line(x,'M314,454 V620 M366,454 V620','#7a4a28',7);shp(x,'M316,440 q4,-24 24,-24 t24,24 Z',INK);line(x,'M314,412 q26,-14 52,0',INK,8);
 frame(x,650,150,230,170,'#f3e3b8',(a,b,w,h)=>{for(let i=0;i<8;i++)for(let j=0;j<5;j++){x.fillStyle=(i*3+j)%4?'#8a6a48':'#c8995c';x.beginPath();x.ellipse(a+16+i*26,b+18+j*29,8,11,0,0,7);x.fill()}});
 box(x,900,330,220,290,'#cdbb8e');shp(x,'M936,620 V430 q74,-60 148,0 V620 Z','#2b1a22');shp(x,'M960,618 q14,-60 34,-40 q8,-44 28,-10 q22,-20 36,50 Z',n?'#f28a2e':'#5b3a26',2);box(x,884,314,252,20,CR);clock(x,1010,274,30,0);
 box(x,1100,410,220,30,'#5c3044');shp(x,'M1096,440 h228 v28 h-228 Z',CR);line(x,'M1110,454 h200',INK,12);box(x,1106,468,210,152,'#5c3044');box(x,1150,360,110,52,CR);
 shp(x,'M660,470 q0,-34 40,-34 h120 q40,0 40,34 v90 h-200 Z','#d9a52a');shp(x,'M640,500 q20,-14 32,4 v44 h176 v-44 q14,-18 32,-4 v96 h-240 Z','#d9a52a');
 lamp(x,565,440,Y);line(x,'M565,440 V620',INK,6);
 for(let i=0;i<9;i++)box(x,1480+i*38,590-i*48,400,50,i%2?'#a56a34':'#b5793c');line(x,'M1470,470 L1830,20',INK,14);line(x,'M1470,470 L1830,20','#7a4a28',9);for(let i=0;i<9;i++)line(x,`M${1484+i*38},${590-i*48} v-112`,CR,7);box(x,1452,440,28,190,'#7a4a28')}},
lroom:{W:1560,lights:[[720,430,300]],lampAt:0,draw(x,W,m){room(x,W,'#dcd29a','#c6bd7c','#a9713c','flower');door(x,150,'#7a4a28','9');
 desk(x,520,230);books(x,430,488,80,70);lamp(x,600,488,G);box(x,545,482,50,6,'#fffaf0',1.6);box(x,500,520,60,14,'#7a4a28');line(x,'M508,534 V620 M552,534 V620','#7a4a28',7);
 box(x,660,450,130,170,'#a56a34');for(const j of[462,516,570]){box(x,670,j,110,42,'#b97c42',2);x.fillStyle=Y;x.beginPath();x.arc(725,j+20,5,0,7);x.fill()}shp(x,'M684,300 q42,-50 84,0 v130 h-84 Z','#cfe0dc',5);
 win(x,1130,150,130,190,m==='day'?DAY:m==='eve'?DUSK:NITE,'#e9dcae');bed(x,1000,'#6f9f86');bed(x,1420,'#c9634a');shp(x,'M1296,508 q-6,-30 18,-32 q30,0 26,34 Z','#c99654')}},
broom:{W:1500,lights:[[620,420,330]],draw(x,W,m){room(x,W,'#7fa588','#6f9679','#8f5a32','stripe');door(x,170,'#7a4a28','1');win(x,330,150,120,190,NITE,'#a8402f');lamp(x,620,470,'#c9634a');box(x,560,470,120,150,'#7a4a28');frame(x,720,150,130,160,Y);bed(x,1010,'#b8862c');bed(x,1360,'#7c2434');for(let i=0;i<5;i++)shp(x,`M${880+i*44},${190+wob(30)} l30,-6 l4,22 l-30,6 Z`,[RD,Y,G,CR,'#3b4a68'][i],1.8)}},
hall:{W:3000,lights:[[1480,200,230]],draw(x,W,m){room(x,W,'#9db687','#8ca876','#8f5a32','stripe');
 door(x,220,'#7a4a28','9');door(x,1000,'#7a4a28','6');door(x,1960,'#7a4a28','3');door(x,2780,'#7a4a28','1');
 for(const a of[620,1350,2380]){shp(x,`M${a-78},562 V230 q78,-60 156,0 V562 Z`,'#15132a',3);shp(x,`M${a-90},562 V216 q26,6 34,20 q-4,150 10,326 Z`,'#8d3425')}
 win(x,1660,160,130,210,NITE,'#e9dcae');box(x,2130,300,84,320,'#7a4a28');clock(x,2172,350,30,0);box(x,2148,400,48,150,'#3a2016',2);line(x,'M2172,404 V510',Y,3);x.fillStyle=Y;x.beginPath();x.arc(2172,514,13,0,7);x.fill();
 frame(x,790,190,90,120,'#d8c491');frame(x,2530,190,110,90,'#c8995c');box(x,1440,120,80,40,Y);shp(x,'M0,612 H3000 V668 H0 Z','#7c2434',0);line(x,'M0,618 H3000 M0,662 H3000',Y,2.5)}},
dance:{W:1750,lights:[[300,200,340],[875,180,460],[1420,220,330]],draw(x,W,m){room(x,W,'#2f6b4c','#3a7a58','#c8893f','stripe');
 for(let i=-1;i<12;i++)shp(x,`M${i*160},0 q80,${100+(i%2)*26} 160,0 Z`,i%2?Y:CR,2.2);box(x,560,380,560,190,'#7c2434');shp(x,'M540,370 h600 l-20,26 h-560 Z',Y);
 for(let i=0;i<5;i++){const a=620+i*106;shp(x,`M${a-22},380 v-60 q22,-22 44,0 v60 Z`,'#26222d',2);x.fillStyle='#e3b48c';x.beginPath();x.arc(a,296,15,0,7);x.fill();x.stroke();shp(x,`M${a-34},380 h68 l-6,72 h-56 Z`,CR,2.2);x.fillStyle=INK;x.font='bold 26px Georgia';x.fillText('♪',a-8,426);line(x,`M${a+6},318 L${a+34},${290+i%2*50}`,Y,8)}
 shp(x,'M840,150 a46,46 0 1 0 .1,0 Z','#f6e7b4',2.4);line(x,'M840,0 V150',INK,3);for(let i=0;i<4;i++)line(x,`M${800},${166+i*20} q40,14 80,0`,'#b89a50',1.4);
 for(let i=0;i<6;i++)shp(x,`M${1440+i*42},310 q18,-14 34,0 l4,190 h-42 Z`,['#7d6a4e',RD,'#3b4a68','#caa03a','#54301c',G][i],2.2);line(x,'M1420,300 H1710',INK,7);door(x,120,'#7a4a28')}},
office:{W:1450,lights:[],draw(x,W,m){room(x,W,'#efcf6a','#e5c256','#9b6a3a');win(x,900,140,230,230,DAY);
 box(x,330,130,290,240,'#c8995c');for(let r=0;r<4;r++)for(let c=0;c<6;c++){box(x,344+c*45,160+r*50,40,44,'#fffaf0',1.5);if((r*5+c*3)%4===0)flat(x,350+c*45,172+r*50,28,18,[RD,G,Y][(r+c)%3])}x.fillStyle=INK;x.font='bold 18px Georgia';x.fillText('OCTOBER',428,152);
 desk(x,720,420);shp(x,'M716,488 q4,-26 40,-26 t40,26 Z',INK);line(x,'M716,460 q40,-16 80,0',INK,10);box(x,590,470,70,18,CR);box(x,600,456,64,14,'#cfd9b8');door(x,1330,G);box(x,120,300,120,320,'#6b7a70');for(const j of[312,414,516]){box(x,132,j,96,92,'#7d8d82',2);line(x,`M166,${j+40} h28`,INK,5)}}},
work:{W:1500,lights:[[760,260,480]],draw(x,W,m){flat(x,0,0,W,720,'#6d6657');flat(x,0,566,W,160,'#8b7658');for(let i=0;i<W;i+=70)line(x,`M${i},0 V566`,'#5c5648',3);
 box(x,330,90,900,480,'#4d86c4');x.save();x.beginPath();x.rect(330,90,900,480);x.clip();for(const[a,b,r]of[[480,250,60],[900,190,74],[1110,320,52]])shp(x,`M${a-r},${b} q0,-${r*.8} ${r*.7},-${r*.7} q${r*.7},-${r*.5} ${r},${r*.3} q${r*.7},${r*.1} ${r*.3},${r*.5} Z`,'#fffaf0',0);shp(x,'M330,90 h150 l-30,40 l20,30 l-60,14 l-80,30 Z','#e8dcc0',0);shp(x,'M330,570 V500 q200,-60 420,-10 t480,-20 V570 Z','#6f9f5e',0);x.restore();
 line(x,'M1130,620 L1190,150 L1260,620 M1148,500 h98 M1164,390 h62 M1176,280 h34','#b5793c',11);for(const[a,c]of[[560,'#4d86c4'],[610,'#fffaf0'],[1010,Y]]){box(x,a,586,38,38,'#9aa0a0');shp(x,`M${a-2},588 q20,-9 42,0 q-20,8 -42,0 Z`,c,2)}line(x,'M760,0 V110',INK,3);shp(x,'M716,140 q44,-54 88,0 Z',G)}},
stacks:{W:1800,lights:[[1500,120,420],[420,120,300],[960,120,240]],draw(x,W,m){flat(x,0,0,W,720,'#4d5a4c');flat(x,0,590,W,130,'#6b5d48');for(let i=0;i<W;i+=300){if(i===900){flat(x,i-20,60,170,540,'#171a24');box(x,i-20,60,170,540,null,3)}else{const w=i===1500?270:262;box(x,i,56,w,550,'#6a4427',3);for(let j=0;j<5;j++){flat(x,i+10,70+j*106,w-20,96,'#2a1f1c');books(x,i+12,166+j*106,w-26,90);box(x,i+4,166+j*106,w-8,10,'#8a5a2b',2)}}}
 flat(x,0,590,W,130,'#6b5d48');for(let i=0;i<W;i+=120)line(x,`M${i},600 l-30,120`,'#5a4d3b',2);line(x,'M0,604 H1800',INK,3);for(const i of[420,960,1500]){line(x,`M${i},0 V30`,INK,3);shp(x,`M${i-30},48 q30,-36 60,0 Z`,Y)}}},
backstairs:{W:1300,lights:[[1120,360,330],[300,140,260]],draw(x,W,m){flat(x,0,0,W,720,'#8d7f5e');flat(x,0,430,W,200,'#6e7a58');flat(x,0,606,W,120,'#6b4a2e');line(x,'M0,430 H1300 M0,606 H1300',INK,3);
 for(let i=0;i<10;i++)box(x,680+i*44,590-i*50,600,52,i%2?'#8a5a2b':'#9b6a3a');line(x,'M660,470 L1130,-70',INK,13);line(x,'M660,470 L1130,-70','#5b3a26',8);for(let i=0;i<9;i++)line(x,`M${694+i*44},${590-i*50} v-116`,'#5b3a26',6);
 shp(x,'M820,620 V470 L950,340 V620 Z','#17142a');box(x,430,330,90,290,G);line(x,'M520,612 h20',Y,5);shp(x,'M70,560 l8,60 h44 l8,-60 Z','#a8402f');line(x,'M160,620 L200,330 M196,340 q-26,20 -20,50 q24,8 40,-4 Z',CR,7);shp(x,'M240,300 a14,14 0 1 1 .1,0',Y,2);line(x,'M240,190 V272',INK,3)}},
car:{W:1300,lights:[[640,400,240]],car:640,draw(x,W,m){moonSky(x,W);x.fillStyle='#f9ecb8';x.beginPath();x.arc(980,130,52,0,7);x.fill();shp(x,'M0,480 C240,420 500,470 760,446 S1160,400 1300,440 V720 H0 Z','#22406a',0);x.fillStyle=Y;for(let i=0;i<70;i++)x.fillRect(rnd()*W,452+rnd()*70,3,3);shp(x,'M0,570 C300,540 900,560 1300,548 V720 H0 Z','#233f3c',0);tree(x,130,560,'#1f4a45');carbody(x,640,'#a8402f')},fore(x){x.save();x.translate(640,0);blit(x,sprite('car',760,220,380,-450,1.8,y=>carfront(y,0,'#8f3a2a'),FINE));x.restore()}},
lot:{W:1400,lights:[[700,250,360],[1240,240,260]],draw(x,W,m){moonSky(x,W);flat(x,0,590,W,130,'#33405a');box(x,820,200,620,400,'#8b5a3c');shp(x,'M780,206 L1100,90 L1440,206 Z','#3a3145');win(x,900,330,110,130,'#f5cf5a');win(x,1290,330,110,130,'#f5cf5a');door(x,1150,G);x.fillStyle=Y;x.font='bold 30px Georgia';x.fillText('DEPOT',1100,234);streetlamp(x,700);carbody(x,280,'#3b5a6a');carfront(x,280,'#3b5a6a')},clock:[1230,150,44]},
masque:{W:1950,lights:[[340,220,360],[980,200,480],[1620,230,360]],draw(x,W,m){SCENES.parlor.draw(x,1950,'night');for(let i=-1;i<14;i++){shp(x,`M${i*150},0 q75,${80+(i%2)*30} 150,0 Z`,[RD,Y,G][(i+3)%3],2.2)}for(let i=0;i<13;i++){const a=80+i*150,b=100+(i%3)*22;line(x,`M${a},0 V${b}`,INK,2);shp(x,`M${a-22},${b} q22,-16 44,0 v34 q-22,16 -44,0 Z`,[Y,'#e2583b',CR][i%3],2.2)}}},
station:{W:1750,lights:[[1010,130,520],[420,300,260]],clock:[1010,150,74],draw(x,W,m){room(x,W,'#b7a56b','#a99658','#7d6a52');
 box(x,250,230,190,330,'#7a4a28');box(x,274,262,142,130,'#f5cf5a');for(let i=0;i<5;i++)line(x,`M${290+i*28},262 V392`,INK,3);box(x,240,392,210,18,CR);x.fillStyle=INK;x.font='bold 22px Georgia';x.fillText('TICKETS',294,254);
 box(x,520,180,210,200,'#26222d');x.fillStyle=Y;x.font='bold 17px Georgia';['TRACK  TO','  1     Peoria','  2     New York','  3     Omaha'].forEach((s,i)=>x.fillText(s,538,212+i*44));
 win(x,1400,200,190,230,NITE);streetlight(x);
 for(const b of[880,1140]){box(x,b,470,250,20,'#9b6a3a');box(x,b,520,250,16,'#9b6a3a');for(const i of[8,228])box(x,b+i,470,14,150,'#7a4a28')}door(x,1690,G);door(x,80,'#7a4a28')}},
train:{W:1300,lights:[[650,220,460]],draw(x,W,m){flat(x,0,0,W,720,'#48684f');for(const i of[110,480,850]){box(x,i-14,136,318,278,'#7a4a28');box(x,i,150,290,250,NITE)}box(x,-10,60,1320,24,'#8a5a2b');flat(x,0,600,W,120,'#4b3a35');for(const i of[60,430,800])shp(x,`M${i},620 V400 q8,-34 40,-34 h30 q22,0 22,30 V520 h210 q20,0 20,20 V620 Z`,'#a8402f')}}
};
function streetlight(x){line(x,'M1490,430 V270',INK,5);x.fillStyle=Y;x.beginPath();x.arc(1490,264,10,0,7);x.fill();shp(x,'M1420,428 q8,-30 40,-30 l10,-18 h40 l16,20 q30,0 30,28 Z','#3b5a6a',2)}

/* dancers and gawpers, in silhouette */
function couple(x,a,t,i,c){const sp=sprite('cp'+i%2,200,320,80,290,1.4,y=>form(y,P2(CPL),i%2?'#4a3a44':'#5a3a2c',1,9,-4),LOOSE);x.save();x.translate(a+Math.sin(t*1.1+i)*16,600);x.rotate(Math.sin(t*2.2+i*2)*.045);x.globalAlpha=.86;blit(x,sp);x.restore()}
const CPL=('M-34,20 L-30,-150 C-34,-205 -18,-218 -10,-220 C-24,-246 -8,-262 6,-256 C20,-250 18,-230 10,-222 C24,-218 26,-205 28,-196 C24,-226 34,-244 48,-240 C64,-234 60,-212 50,-204 C62,-200 62,-170 54,-140 C74,-100 84,-60 88,-20 L58,-16 L56,20 L46,20 L44,-14 L14,-20 L8,20 Z');
function gawp(x,a,i){const v=i%5,h=250+v*13;x.save();x.translate(a,720);blit(x,sprite('gw'+v,190,420,95,400,1.4,y=>{const c=['#2c211a','#33251e','#26231c','#38241f','#2a2620'][v];form(y,P2(`M-74,40 C-74,${-h+70} -40,${-h+44} 0,${-h+40} C40,${-h+44} 74,${-h+70} 74,40 Z`),c,1,10,-6);form(y,P2(`M0,${-h-35} a31,36 0 1 1 -.1,0 Z`),mix(c,'#6b3a20',.3),1,8,-5);if(v===0)form(y,P2(`M-26,${-h-20} L-32,${-h-62} L-8,${-h-38} L4,${-h-70} L14,${-h-38} L34,${-h-60} L26,${-h-18} Z`),'#8a6a26',1,5,-3)},LOOSE));x.restore()}

/* loose dark ground, for the cover and the chapter cards */
function ground(W,H,sd,hue=['#2c2a16','#4b4a26','#6f6433','#1a150c']){const s=mkc(W,H,1),x=s.x;seed(sd);x.fillStyle=hue[0];x.fillRect(0,0,W,H);for(let i=0;i<46;i++)soft(x,rnd()*W,rnd()*H,W*(.1+rnd()*.26),hue[1+(rnd()*3|0)],.55,1.7,rnd()*3);return s}
/* the cover: 700 x 1040 */
function cover(X0){const s=ground(1050,1560,77),x=s.x;x.scale(1.5,1.5);const W=700,H=1040;
 soft(x,400,470,330,'#8a7a3c',.6);for(let i=0;i<26;i++){x.strokeStyle=i%3?'rgba(24,18,8,.35)':'rgba(140,124,66,.35)';x.lineWidth=10+rnd()*22;x.beginPath();x.arc(420,560,210+i*17,-2.9+rnd()*.5,-.5+rnd()*.9);x.stroke()}
 /* a lit window a long way off */ x.save();x.globalAlpha=.8;x.fillStyle='#d6a83e';x.fillRect(612,560,30,44);x.fillRect(650,560,24,44);x.restore();soft(x,642,582,80,'#e0b04a',.45);
 const top=mkc(1050,1560,1);top.x.scale(1.5,1.5);const fig=(id,o,tx,ty,k,m,dir)=>{const c=CAST[id],f=fit(id,o),hd=y=>{y.translate(2,-277);y.rotate((m==='sad'?7:0)*D2);y.scale(.9,.9)},put=y=>{y.save();y.translate(tx,ty);y.scale(k*dir,k)};put(x);x.save();hd(x);backhair(x,c);x.restore();body(x,{id,moving:0},c,f,c.skin||SK,'stand');x.restore();put(top.x);hd(top.x);head(top.x,{id},c,f,m);top.x.restore()};
 soft(x,300,760,330,'#120c06',.6);fig('B','gown',478,1420,3.35,'n',-1);soft(x,330,860,190,'#120c06',.5);fig('L','skirt',236,1512,3.35,'sad',1);
 const g=x.createLinearGradient(0,820,0,H);g.addColorStop(0,'rgba(20,14,8,0)');g.addColorStop(1,'rgba(20,14,8,.75)');x.fillStyle=g;x.fillRect(0,0,W,H);
 const p=paintify(s,[[15,17,44,.5,0],[7,6,18,.5,10],[4,3,9,.5,26]],5,false);X0.drawImage(p,0,0,W,H);X0.drawImage(paintify(top,[[6,5.5,14,.4,0],[4,3,8,.4,20]],4),0,0,W,H);x.setTransform(1,0,0,1,0,0);const y=X0;
 /* faces get a last, finer look */
 y.save();y.fillStyle='#f7f0df';y.textAlign='center';y.shadowColor='rgba(16,10,4,.7)';y.shadowOffsetX=4;y.shadowOffsetY=5;y.translate(340,204);y.rotate(-.07);y.font='400 134px Yellowtail, cursive';y.fillText('What Laura',10,0);y.font='400 164px Yellowtail, cursive';y.fillText('Meant',140,134);y.restore();
 y.textAlign='center';y.fillStyle='#d8a62e';y.beginPath();y.arc(66,60,43,0,7);y.fill();y.strokeStyle='#2c1a0a';y.lineWidth=2;y.beginPath();y.arc(66,60,38,0,7);y.stroke();y.fillStyle='#2c1a0a';y.font='700 11.5px "Libre Caslon Text", Georgia, serif';y.fillText('CORNER',66,50);y.fillText('DRUG',66,64);y.fillText('ORIGINAL',66,78);
 y.fillStyle='#e8b93a';y.font='400 40px Anton, Impact, sans-serif';y.fillText('35¢',650,54);
 y.save();y.translate(566,898);y.rotate(.06);y.shadowColor='rgba(16,10,4,.6)';y.shadowOffsetX=5;y.shadowOffsetY=6;y.fillStyle='#f0cf3a';y.fillRect(-112,-104,224,208);y.shadowColor='transparent';y.fillStyle='#24140a';y.font='700 24px "Libre Caslon Text", Georgia, serif';['She said','good night.','It was not at','all what','she meant.'].forEach((l,i)=>y.fillText(l,0,-60+i*34));y.restore();y.textAlign='left';
 /* forty years on a rack */ seed(9);y.strokeStyle='rgba(255,246,220,.5)';for(const l of['M660,0 L640,70 L700,120','M0,960 L52,1040','M14,0 C20,300 10,700 16,1040','M560,0 L548,34'])  {y.lineWidth=1.2+rnd()*1.6;y.stroke(P2(l))}for(let i=0;i<120;i++){const e=rnd()<.5;y.fillStyle='rgba(240,226,190,.5)';y.fillRect(e?(rnd()<.5?rnd()*7:W-rnd()*7):rnd()*W,e?rnd()*H:(rnd()<.5?rnd()*7:H-rnd()*7),1+rnd()*4,1+rnd()*4)}y.fillStyle='rgba(20,10,4,.28)';y.fillRect(0,0,13,H)}
