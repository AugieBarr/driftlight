/* Driftlight art module: palette, scenes, sprites, icons. Everything is drawn by code. */
(function(DL){ 'use strict';

/* ---------- master palette ---------- */
var PAL={
  skyDeep:'#2f6fc4', sky:'#4d9be0', skyLight:'#8cc8f0', skyPale:'#c9e8f4', cream:'#fdf3d0',
  cloud:'#fffaf0', cloudWarm:'#f6e2c0', cloudShade:'#b9cfe6',
  leafLight:'#d4e86a', leaf:'#8fcf4a', grass:'#5fb548', green:'#3a9a4a', greenDeep:'#23784a', pine:'#17584a', shade:'#124038',
  haze:'#9fd4c8', hillFar:'#6fb6a8', hillMid:'#4a9a8a',
  pathLight:'#f3dca0', path:'#dfb878', pathShade:'#b88a58', barkLight:'#a87850', bark:'#7a5238', barkDark:'#4a3230',
  gold:'#ffd35a', amber:'#ffab3d', orange:'#f57f38', coral:'#ef6a5a', rose:'#f29bb0', peach:'#ffc9a0',
  night:'#141a3c', indigo:'#232c64', dusk:'#3a4a9a', violet:'#5b4a9a', mauve:'#8c6ab8', lilac:'#c4a8e8', moon:'#f4f0d8',
  hollow:'#1a0f2e', hollowMist:'#3a1f5c', eye:'#e8d8ff',
  ink:'#1c1830', slate:'#5f7088', stone:'#9aa8b8', snow:'#eef4fa', snowShade:'#b4cbe6', white:'#ffffff', mist:'#a9c4c0'
};

/* ---------- colour helpers ---------- */
function rgb(h){ return [parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)]; }
function hx(r,g,b){ return '#'+((1<<24)|(r<<16)|(g<<8)|b).toString(16).slice(1); }
function mix(a,b,k){ var A=rgb(a),B=rgb(b); return hx(Math.round(A[0]+(B[0]-A[0])*k),Math.round(A[1]+(B[1]-A[1])*k),Math.round(A[2]+(B[2]-A[2])*k)); }
function U(h){ var c=rgb(h); return (0xff000000|(c[2]<<16)|(c[1]<<8)|c[0])>>>0; }   // hex -> ABGR pixel
function lum(h){ var c=rgb(h).map(function(v){ v/=255; return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4); }); return .2126*c[0]+.7152*c[1]+.0722*c[2]; }
function clamp(v,a,b){ return v<a?a:v>b?b:v; }
function lerp(a,b,k){ return a+(b-a)*k; }
function blend(a,b,k){   // deep lerp over a "look" (strings are colours, numbers are numbers)
  if(typeof a==='string') return (a.charAt(0)==='#'&&typeof b==='string'&&b.charAt(0)==='#')?mix(a,b,k):(k<.5?a:b);
  if(typeof a==='number') return lerp(a,b,k);
  if(Array.isArray(a)) return a.map(function(v,i){ return blend(v,b[i]===undefined?v:b[i],k); });
  if(a&&typeof a==='object'){ var o={}; for(var q in a) o[q]=(b&&b[q]!==undefined)?blend(a[q],b[q],k):a[q]; return o; }
  return a;
}
function ext(a,b){ var o={}; for(var q in a) o[q]=a[q]; for(q in b) o[q]=b[q]; return o; }

/* ---------- tiny software rasterizer (static layers are built in a Uint32 buffer) ---------- */
var BAY=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
function Buf(w,h){ this.w=w; this.h=h; this.img=null; this.d=null; }
var pool={};
function getBuf(w,h){
  var key=w+'x'+h, b=pool[key];
  if(!b){ b=new Buf(w,h); var c=document.createElement('canvas'); c.width=w; c.height=h; b.img=c.getContext('2d').createImageData(w,h); b.d=new Uint32Array(b.img.data.buffer); pool[key]=b; }
  else b.d.fill(0);
  return b;
}
function toCanvas(b){ var c=document.createElement('canvas'); c.width=b.w; c.height=b.h; c.getContext('2d').putImageData(b.img,0,0); return c; }
Buf.prototype.p=function(x,y,c){ if(x>=0&&y>=0&&x<this.w&&y<this.h) this.d[y*this.w+x]=c; };
Buf.prototype.r=function(x,y,w,h,c){
  var x0=Math.max(0,x|0),y0=Math.max(0,y|0),x1=Math.min(this.w,(x|0)+(w|0)),y1=Math.min(this.h,(y|0)+(h|0)),d=this.d,W=this.w;
  for(var j=y0;j<y1;j++){ var o=j*W; for(var i=x0;i<x1;i++) d[o+i]=c; }
};
// disc; mode 0 solid, 1 solid with a checker-dithered rim, 2 radial dither falloff (glow / shadow), k = strength for mode 2
Buf.prototype.disc=function(cx,cy,r,c,mode,k,sq){
  cx=Math.round(cx); cy=Math.round(cy); if(r<.5){ this.p(cx,cy,c); return; }
  var d=this.d,W=this.w,H=this.h,r2=r*r,ri=Math.ceil(r),in2=(r-1.6)*(r-1.6); sq=sq||1; k=k==null?1:k;
  for(var dy=-ri;dy<=ri;dy++){ var y=cy+dy; if(y<0||y>=H) continue; var yy=dy/sq;
    for(var dx=-ri;dx<=ri;dx++){ var x=cx+dx; if(x<0||x>=W) continue; var q=dx*dx+yy*yy; if(q>r2) continue;
      if(mode===1){ if(q>in2&&r>2.5&&((x+y)&1)) continue; }
      else if(mode===2){ if((1-Math.sqrt(q)/r)*k*16<=BAY[(y&3)*4+(x&3)]) continue; }
      d[y*W+x]=c; } }
};
// only paint where the buffer already has paint (for shadows and light on land)
Buf.prototype.over=function(cx,cy,r,c,k,sq){
  cx=Math.round(cx); cy=Math.round(cy); var d=this.d,W=this.w,H=this.h,ri=Math.ceil(r); sq=sq||1;
  for(var dy=-Math.ceil(ri*sq);dy<=ri*sq;dy++){ var y=cy+dy; if(y<0||y>=H) continue; var yy=dy/sq;
    for(var dx=-ri;dx<=ri;dx++){ var x=cx+dx; if(x<0||x>=W) continue; var q=Math.sqrt(dx*dx+yy*yy); if(q>r) continue;
      if((1-q/r)*k*16<=BAY[(y&3)*4+(x&3)]) continue; if(d[y*W+x]) d[y*W+x]=c; } }
};
// a lump of overlapping discs shaded in three tones toward the light (clouds, tree crowns, bushes)
Buf.prototype.lump=function(ds,cols,lx,ly){
  var i,q;
  for(i=0;i<ds.length;i++){ q=ds[i]; this.disc(q[0],q[1],q[2],cols[2],0); }
  for(i=0;i<ds.length;i++){ q=ds[i]; this.disc(q[0]+lx*q[2]*.2,q[1]+ly*q[2]*.2,q[2]*.78,cols[1],1); }
  for(i=0;i<ds.length;i++){ q=ds[i]; if(q[2]>2) this.disc(q[0]+lx*q[2]*.42,q[1]+ly*q[2]*.42,q[2]*.46,cols[0],1); }
};

/* ---------- biome looks (A at progress 0, B at progress 1) ---------- */
var MEADOW={
  sky:['#2f6fc4','#3f86d6','#4d9be0','#8cc8f0','#c9e8f4'], orb:{y:.2,r:1,c:'#fffaf0',halo:'#fdf3d0',moon:0},
  cloud:['#fffaf0','#e4eef6','#b9cfe6'], hills:['#9fd4c8','#6fb6a8','#4a9a8a'], line:['#5fb548','#3a9a4a','#23784a'],
  ground:['#b4e060','#8fcf4a','#5fb548','#3a9a4a'], tuft:['#d4e86a','#23784a'],
  tree:['#d4e86a','#8fcf4a','#3a9a4a','#23784a'], trunk:['#a87850','#7a5238','#4a3230'],
  path:['#fdf3d0','#f3dca0','#dfb878','#b88a58'], flowers:['#fffaf0','#ffd35a','#f29bb0','#ef6a5a'],
  rock:['#c9d4d8','#9aa8b8','#5f7088'], grove:'#143a2c', stars:0, haze:'#c9e8f4', hazeK:0
};
var LOOKS={
  meadow:[MEADOW, ext(MEADOW,{sky:['#2f6fc4','#4489d8','#62a8e2','#a8d4ee','#f4ecd0'], orb:{y:.42,r:1,c:'#fffaf0',halo:'#fdf3d0',moon:0},
    cloud:['#fffaf0','#f6e6c8','#b9cfe6'], ground:['#c4e060','#98cf4a','#64b548','#3a9a4a']})],
  wood:[ext(MEADOW,{sky:['#4d8fd0','#86b8dc','#d4dcc0','#fde6a8','#ffc870'], orb:{y:.72,r:1.15,c:'#fff6d0',halo:'#ffd35a',moon:0},
    cloud:['#fff3d0','#ffc9a0','#d49a9a'], hills:['#ecc890','#bcb070','#84a058'], line:['#a8c84a','#5a9a48','#2f7848'],
    ground:['#e0dc60','#a8c84a','#6aa840','#3a8a44'], tuft:['#f0e870','#23704a'],
    tree:['#ece060','#a8c84a','#4a9a48','#23704a'], path:['#fff0c0','#f8d890','#e0b070','#b08050'],
    flowers:['#fffaf0','#ffd35a','#ffab3d','#f57f38'], grove:'#15332e', haze:'#ffd890', hazeK:.25}),
   ext(MEADOW,{sky:['#2a3a8c','#5b4a9a','#b0668a','#f09a6e','#ffc98a'], orb:{y:1.02,r:1.2,c:'#ffd8a0',halo:'#f57f38',moon:0},
    cloud:['#ffc9a0','#e08a8a','#7a5a9a'], hills:['#9a70b0','#6a5c9c','#445c88'], line:['#5a8a70','#2f6860','#1f5058'],
    ground:['#78a878','#4f8c64','#2f7058','#1f5850'], tuft:['#a8c880','#174a50'],
    tree:['#b8c870','#5a9060','#23685a','#174a50'], trunk:['#8a6058','#5a4050','#3a2c44'],
    path:['#f0d0a8','#d0a888','#a88070','#785868'], flowers:['#ffc9a0','#f29bb0','#c4a8e8','#fffaf0'],
    rock:['#a8a0c0','#7a789c','#4a4a74'], grove:'#15332e', stars:.35, haze:'#f09a6e', hazeK:.18})],
  hollow:[ext(MEADOW,{sky:['#1a2050','#232c64','#2c3a7c','#3a4a9a','#5464b0'], orb:{y:.26,r:1.2,c:'#f4f0d8',halo:'#8ca0e0',moon:1},
    cloud:['#7484c8','#4f5fa8','#34408a'], hills:['#44549c','#34448c','#283878'], line:['#2c4a84','#20386c','#182c58'],
    ground:['#34648c','#2a547e','#22446e','#1a345c'], tuft:['#5c8cb0','#162850'],
    tree:['#5c8cb0','#2f5888','#1f3c6c','#172c58'], trunk:['#4a4a84','#2e2c60','#1c1c44'],
    path:['#a8acd8','#8086c0','#5c62a0','#3f4480'], flowers:['#c4a8e8','#8cc8f0','#f4f0d8','#c4a8e8'],
    rock:['#7c88c0','#4f5a98','#2c3470'], grove:'#141a3c', stars:1, haze:'#5464b0', hazeK:.15}),
   ext(MEADOW,{sky:['#17143e','#201a54','#2c2470','#3f3288','#5b4a9a'], orb:{y:.5,r:1.2,c:'#f4f0d8',halo:'#8c7ad0',moon:1},
    cloud:['#6a60b0','#473f90','#2c2870'], hills:['#44408c','#34307c','#28286c'], line:['#283c78','#1e2e64','#172452'],
    ground:['#2c5080','#244270','#1d3662','#182a52'], tuft:['#5078a8','#141f48'],
    tree:['#5078a8','#2a4a80','#1c3264','#162450'], trunk:['#46407c','#2c2658','#1a1840'],
    path:['#a09cd0','#7872b4','#565094','#3c3874'], flowers:['#c4a8e8','#8cc8f0','#f4f0d8','#c4a8e8'],
    rock:['#7478b4','#4a4c8c','#2a2c64'], grove:'#141a3c', stars:1, haze:'#5b4a9a', hazeK:.2})],
  dawn:[ext(MEADOW,{sky:['#5a6ab8','#9a8ac8','#f2a8b0','#ffc9a0','#ffe6a0'], orb:{y:.9,r:1.5,c:'#fff8d8',halo:'#ffd35a',moon:0},
    cloud:['#ffe8c4','#f8a8a8','#b888c0'], hills:['#d0a4c4','#a88cb8','#8088a8'], line:['#8cb480','#5a9478','#3a7868'],
    ground:['#d4dc94','#a4cc7c','#70b06c','#4a9468'], tuft:['#f8ec98','#2f7460'],
    tree:['#f8e48c','#a4cc7c','#4f9868','#2f7460'], trunk:['#b88868','#84584c','#543844'],
    path:['#fff4d8','#f8dcb4','#e4b494','#b88878'], flowers:['#fffaf0','#f29bb0','#ffd35a','#ffc9a0'],
    rock:['#e0c8d0','#a8a0b8','#6c6c90'], grove:'#182c48', haze:'#ffd8b0', hazeK:.35})],
  rain:[ext(MEADOW,{sky:['#5f7c8a','#7a989e','#94b0ac','#b0c6ba','#c8d8c8'], orb:{y:.3,r:1.3,c:'#dce8e0',halo:'#c8d8c8',moon:0},
    cloud:['#e0e8e4','#b8c8c6','#8a9ea6'], hills:['#a4bcb4','#84a49c','#648c84'], line:['#6c9c7c','#4a7c68','#345f58'],
    ground:['#84b480','#64a06c','#4a8860','#357858'], tuft:['#a4d08c','#1f5448'],
    tree:['#98c488','#5f9c6c','#3a7a5c','#245c50'], trunk:['#746860','#4c4448','#342f3a'],
    path:['#d4c8a4','#b0a48c','#8c8278','#686064'], flowers:['#c4a8e8','#fffaf0','#8cc8f0','#f29bb0'],
    rock:['#b4c0c0','#84949c','#54646f'], grove:'#12302f', haze:'#c8d8c8', hazeK:.4})],
  snow:[ext(MEADOW,{sky:['#7a9ad0','#9ab4e0','#bcd0ec','#dce6f4','#f8ecd8'], orb:{y:.6,r:1.1,c:'#fffaf0',halo:'#fdf3d0',moon:0},
    cloud:['#ffffff','#e4ecf6','#b4cbe6'], hills:['#dce6f4','#c0d2ea','#a0bade'], line:['#eef4fa','#5a8a94','#34647c'],
    ground:['#ffffff','#f4f8fc','#e0ecf8','#c4d8ee'], tuft:['#ffffff','#9cb8dc'],
    tree:['#f4f8fc','#4c8c88','#2c6670','#1c4a5c'], trunk:['#8a7478','#5c4c5c','#3c3048'],
    path:['#f4e8d0','#dcccb8','#bcaca4','#948894'], flowers:['#ef6a5a','#ef6a5a','#ffd35a','#ef6a5a'],
    rock:['#f4f8fc','#9aa8c0','#5f7088'], grove:'#16284a', haze:'#f8ecd8', hazeK:.3})]
};
var TRAITS={   // what grows and what falls in each biome
  meadow:{trees:'round', ceil:0, clouds:'cumulus', mote:'pollen', flowers:1, name:'Meadow'},
  wood:{trees:'tall', ceil:1, clouds:'cumulus', mote:'leaf', flowers:.5, name:'Golden wood'},
  hollow:{trees:'tall', ceil:.55, clouds:'wisp', mote:'firefly', flowers:.3, name:'The Hollow'},
  dawn:{trees:'round', ceil:0, clouds:'streak', mote:'dew', flowers:.8, name:'Dawn'},
  rain:{trees:'willow', ceil:0, clouds:'stratus', mote:'rain', flowers:.4, name:'Rain grove'},
  snow:{trees:'conifer', ceil:0, clouds:'cumulus', mote:'snow', flowers:.25, name:'First snow'}
};
var BIOMES=['meadow','wood','hollow','dawn','rain','snow'], BIOME_INFO={};
BIOMES.forEach(function(b){ BIOME_INFO[b]={name:TRAITS[b].name, groveColor:LOOKS[b][0].grove}; });
function lookFor(biome,progress){ var L=LOOKS[biome]||LOOKS.meadow; return L.length>1?blend(L[0],L[1],clamp(progress||0,0,1)):L[0]; }

/* ---------- scene building ---------- */
var lastT=0, lastScene=null, stageCtx=null, frameId=0, walkAt={id:-1,x:0,y:0,f:0,o:null}, ghostAt={id:-1,x:0,y:0,f:0,o:null}, spiritAt={id:-1,who:'',x:0,y:0,t:0,o:null};
function pathDims(g){ var k=clamp(g.W/320,.7,1.15); return {m0:Math.round(24*k), m1:Math.round(14*k), b1:Math.max(4,Math.round(6*k)), ex:g.W*.46, ey:Math.round(g.H*.52)}; }
function branchY(g,d){ return g.forkY+(g.H*.52-g.forkY)*clamp(d/(g.W*.46),0,1); }

function buildSky(sc){
  var g=sc.geo, L=sc.look, W=g.W, hh=g.hy+3, b=getBuf(W,hh), d=b.d, s=L.sky.map(U), n=s.length-1, x, y, i;
  for(y=0;y<hh;y++){ var p=clamp(y/g.hy,0,.999)*n, k=p|0, fr=clamp((p-k-.2)/.6,0,1)*16, o=y*W;
    for(x=0;x<W;x++) d[o+x]=fr>BAY[(y&3)*4+(x&3)]?s[k+1]:s[k]; }
  if(L.stars>.05){ var sc1=U('#f4f0d8'), sc2=U(mix(L.sky[2],'#c4a8e8',.6)); for(i=0;i<sc.stars.length;i++){ var st=sc.stars[i]; if(st.b>L.stars) continue; b.p((st.x*W)|0,(st.y*g.hy*.92)|0,st.b<L.stars*.4?sc1:sc2); } }
  var orb=L.orb, ox=Math.round(W*(sc.sunSide>0?.85:.15)), oy=Math.round(g.hy*orb.y), r=Math.max(4,Math.round(g.H*.042*orb.r));
  b.disc(ox,oy,r*3.4,U(mix(L.sky[3],orb.halo,.55)),2,.5); b.disc(ox,oy,r*2,U(mix(L.sky[3],orb.halo,.9)),2,.8); b.disc(ox,oy,r,U(orb.c),0);
  if(orb.moon){ var mc=U(mix(orb.c,L.sky[3],.3)); b.disc(ox-r*.3,oy-r*.25,r*.28,mc,0); b.disc(ox+r*.35,oy+r*.3,r*.2,mc,0); b.p(ox+((r*.4)|0),oy-((r*.5)|0),mc); }
  sc.orb={x:ox,y:oy,r:r};
  return toCanvas(b);
}

function cloudShape(rng,W,H,kind,big){
  var tf=kind==='cumulus'?1:kind==='stratus'?.6:kind==='streak'?.36:.34;
  var w=Math.round(W*(big?(.3+rng()*.22):(.12+rng()*.12))*(kind==='stratus'?1.5:kind==='streak'?1.3:1)), h=Math.max(5,Math.round(Math.min(w*.62,H*(big?.26:.1))*tf)), ds=[], n=3+((w/(kind==='cumulus'?9:4.5))|0), i;
  for(i=0;i<n;i++){ var u=(i+.5)/n, arch=Math.sin(u*Math.PI), r=Math.max(2,h*(.2+.3*arch)*(.8+rng()*.4)); ds.push([r+u*(w-2*r), h-r*(.55+rng()*.3), r]); }
  if(kind==='cumulus') for(i=0;i<2+((w/28)|0);i++){ var u2=.25+rng()*.5, r2=h*(.2+rng()*.16); ds.push([u2*w, h-h*(.45+rng()*.28)-r2*.2+r2*.5, r2]); }
  return {ds:ds,w:w,h:h};
}
function renderCloud(c,cols,flat){
  var b=getBuf(c.w,c.h); b.lump(c.ds,cols,-.6*c.dir,-1);
  var sh=cols[2]; if(flat) for(var x=0;x<c.w;x++) if(b.d[(c.h-1)*c.w+x]){ if(x&1) b.d[(c.h-1)*c.w+x]=0; else b.d[(c.h-1)*c.w+x]=sh; }
  return toCanvas(b);
}
function buildClouds(sc,prev,rng){
  var g=sc.geo, tr=sc.traits, list, i, same=prev&&prev.geo.W===g.W&&prev.geo.H===g.H&&prev.traits.clouds===tr.clouds;
  if(same){ list=prev.clouds.map(function(c){ return ext(c,{}); });
    // swap one cloud that is off screen for a new shape so the sky slowly changes
    for(i=0;i<list.length;i++){ var c=list[i], px=cloudX(c,g.W,lastT); if(px<-c.w||px>g.W){ var ns=cloudShape(rng,g.W,g.H,tr.clouds,c.big); c.ds=ns.ds; c.w=ns.w; c.h=ns.h; break; } }
  } else {
    list=[]; var n=tr.clouds==='stratus'?7:tr.clouds==='wisp'?4:5;
    for(i=0;i<n;i++){ var big=i<(tr.clouds==='stratus'?4:2), s=cloudShape(rng,g.W,g.H,tr.clouds,big);
      list.push({ds:s.ds,w:s.w,h:s.h,big:big,x0:rng()*(g.W+s.w),yk:big?(.62+rng()*.34):(.12+rng()*.42),sp:(big?1.1:2.2)*(.7+rng()*.6)*(tr.clouds==='stratus'?1.6:1),dir:sc.sunSide}); }
    list.sort(function(a,b){ return (a.big?1:0)-(b.big?1:0); });
  }
  var cols=sc.look.cloud.map(U);
  for(i=0;i<list.length;i++){ list[i].cv=renderCloud(list[i],cols,tr.clouds==='cumulus'); list[i].y=Math.round(g.hy*list[i].yk)-list[i].h+2; if(tr.clouds==='stratus') list[i].y=Math.round(g.hy*list[i].yk*.6)-4; }
  return list;
}
function cloudX(c,W,t){ var span=W+c.w+24, x=(c.x0+c.sp*t)%span; if(x<0) x+=span; return Math.round(x-c.w-12); }

function hillY(h,x,g){ return g.hy-g.H*h.base-g.H*h.amp*(Math.sin(x*h.f1/g.W+h.p1)*.6+Math.sin(x*h.f2/g.W+h.p2)*.4+1)*.5; }

function buildLand(sc,rng){
  var g=sc.geo, L=sc.look, tr=sc.traits, W=g.W, H=g.H, cx=g.cx, hy=g.hy, b=getBuf(W,H), d=b.d, x, y, i, o, pd=pathDims(g);
  var sun=sc.sunSide, lx=sun>0?.8:-.8;
  // far hills, hazier with distance
  for(i=0;i<sc.hills.length;i++){ var hl=sc.hills[i], col=U(L.hills[i]), rim=U(mix(L.hills[i],L.sky[4],.45)), hz=U(mix(L.hills[i],L.sky[4],.5));
    for(x=0;x<W;x++){ var top=Math.round(hillY(hl,x,g)); for(y=Math.max(0,top);y<hy+3;y++){ var dd=y-top; d[y*W+x]=dd===0?rim:((hy-y)<5&&i<2&&BAY[(y&3)*4+(x&3)]<(5-(hy-y))*3)?hz:col; } } }
  // tree line on the horizon
  var lc=L.line.map(U); for(i=0;i<sc.line.length;i++){ var q=sc.line[i]; b.lump([[q.x*W,hy-q.r*.3,q.r],[q.x*W+q.r*.8,hy,q.r*.7]],lc,lx,-1); }
  // ground: banded ramp, light far, rich near
  var gc=L.ground.map(U), gn=gc.length-1;
  for(y=hy;y<H;y++){ var p=Math.pow((y-hy)/(H-hy),.75)*gn*.999, k=p|0, fr=clamp((p-k-.25)/.5,0,1)*16; o=y*W;
    for(x=0;x<W;x++) d[o+x]=fr>BAY[(y&3)*4+(x&3)]?gc[k+1]:gc[k]; }
  // sunlit and shaded patches
  for(i=0;i<sc.patches.length;i++){ var pt=sc.patches[i], py=hy+pt.y*(H-hy), gi=clamp(Math.floor(Math.pow(pt.y,.75)*gn),0,gn);
    b.over(pt.x*W,py,W*pt.r,gc[pt.lit?Math.max(0,gi-1):Math.min(gn,gi+1)],pt.lit?.75:.6,.22); }
  // grass tufts and flowers
  var th=U(L.tuft[0]), tl=U(L.tuft[1]), fl=L.flowers.map(U), fc=U(mix(L.flowers[1],'#ffffff',.2));
  for(i=0;i<sc.tufts.length;i++){ var t=sc.tufts[i]; x=(t.x*W)|0; y=(hy+3+t.y*(H-hy-3))|0; var near=t.y>.45;
    if(t.k<.5){ b.p(x,y,tl); b.p(x,y-1,th); if(near){ b.p(x+1,y,th); b.p(x-1,y-1,tl); if(t.k<.2) b.p(x+1,y-2,th); } }
    else if(t.k<.5+.5*tr.flowers){ var f=fl[(t.k*97|0)%fl.length]; if(near){ b.p(x,y,tl); b.p(x,y-1,f); b.p(x-1,y-2,f); b.p(x+1,y-2,f); b.p(x,y-3,f); b.p(x,y-2,fc); } else { b.p(x,y,f); if(t.k>.8) b.p(x+1,y,f); } }
    else b.p(x,y,th); }
  b.over(cx-lx*g.R*.45,g.sy+g.R+8,g.R*1.9,U(mix(L.ground[3],L.grove,.5)),1,.17);
  // the path: main run then the two branches
  var pc=L.path.map(U), s, w, n;
  for(var side=-1;side<=1;side+=2){
    n=Math.max(pd.ex,g.forkY-pd.ey)|0;
    for(var pass=0;pass<3;pass++) for(i=0;i<=n;i++){ s=i/n; w=lerp(pd.m1,pd.b1,s); x=cx+side*pd.ex*s; y=Math.round(lerp(g.forkY,pd.ey,s));
      if(pass===0) b.r(Math.round(x-w/2)-1,y+1,Math.round(w)+2,2,pc[3]);
      else if(pass===1) b.r(Math.round(x-w/2),y,Math.round(w),2,pc[2]);
      else if((i+((i/7)|0))%3!==0) b.r(Math.round(x-w/4+side),y,Math.max(1,Math.round(w/2.4)),1,pc[1]); }
  }
  for(y=g.forkY-1;y<H;y++){ w=lerp(pd.m1,pd.m0,clamp((y-g.forkY)/(H-g.forkY),0,1)); var x0=Math.round(cx-w/2), ww=Math.round(w);
    b.r(x0-1,y,ww+2,1,pc[3]); b.r(x0,y,ww,1,pc[2]);
    for(x=x0+2;x<x0+ww-2;x++){ var e=Math.abs(x-cx)/(w/2); if((1-e)*20>BAY[(y&3)*4+(x&3)]+3) d[y*W+x]=pc[1]; } }
  for(i=0;i<sc.pebbles.length;i++){ var pb=sc.pebbles[i]; y=Math.round(lerp(g.forkY+2,H-2,pb.y)); w=lerp(pd.m1,pd.m0,pb.y)-4; x=Math.round(cx+(pb.x-.5)*w);
    b.p(x,y,pb.k<.5?pc[0]:pc[3]); if(pb.k<.25) b.p(x+1,y,pc[0]); else if(pb.k>.8) b.p(x+1,y,pc[3]); }
  if(tr.mote==='rain'){ var pu=U(mix(L.sky[3],'#8cc8f0',.4)), pu2=U(L.sky[4]); for(i=0;i<3;i++){ var pb2=sc.pebbles[i]; y=Math.round(lerp(g.forkY+6,H-5,pb2.y)); x=Math.round(cx+(pb2.x-.5)*8); b.disc(x,y,3.4+pb2.k*3,pu,0,1,.4); b.r(x-1,y-1,3,1,pu2); } }
  buildTrees(sc,b,rng,lx);
  buildGreat(sc,b,rng,lx);
  return toCanvas(b);
}

/* ---------- trees ---------- */
function crown(b,rng,x,y,cr,cols,lx,n){
  var ds=[[x,y,cr*.8]], i; for(i=0;i<n;i++){ var a=rng()*6.283, q=cr*(.35+rng()*.4); ds.push([x+Math.cos(a)*q*1.15, y+Math.sin(a)*q*.75, cr*(.45+rng()*.3)]); }
  b.lump(ds,[cols[1],cols[2],cols[3]],lx,-1);
  for(i=0;i<ds.length;i++) if(ds[i][2]>2.5&&rng()<.75) b.disc(ds[i][0]+lx*ds[i][2]*.5, ds[i][1]-ds[i][2]*.52, ds[i][2]*.3, cols[0],1);
  return ds;
}
function trunkCol(b,x,y0,y1,tw,tc,lx,lean){
  for(var y=Math.max(0,y0|0);y<y1;y++){ var xx=Math.round(x+lean*(y1-y)-tw/2); b.r(xx,y,tw,1,tc[1]);
    if(tw>=2) b.p(lx>0?xx:xx+tw-1,y,tc[2]); if(tw>=3) b.p(lx>0?xx+tw-1:xx,y,tc[0]); if(tw>=5&&((y*5+xx)%9<2)) b.p(xx+(tw>>1),y,tc[2]); }
}
function drawTree(b,rng,kind,x,base,h,cols,tc,lx,shadow){
  x=Math.round(x); base=Math.round(base); var i, tw=Math.max(1,Math.round(h*.085));
  if(shadow) b.over(x-lx*h*.18,base+1,h*.34,shadow,.8,.22);
  if(kind==='conifer'){
    b.r(x-(tw>>1),base-Math.round(h*.14),Math.max(1,tw),Math.round(h*.14),tc[1]);
    var top=base-h, bh=h*.9, tiers=h>26?4:3;
    for(var t=0;t<tiers;t++){ var y0=top+bh*t/tiers*.86, th=bh/tiers*1.3, wb=h*.2*(1+t*.55);
      for(i=0;i<th;i++){ var hw=Math.max(.6,wb*(i+1)/th), yy=Math.round(y0+i), xl=Math.round(x-hw), w=Math.max(1,Math.round(hw*2));
        b.r(xl,yy,w,1,cols[2]); b.r(lx>0?xl+(w>>1):xl,yy,(w+1)>>1,1,cols[1]); if(i>th-2) b.r(xl,yy,w,1,cols[3]);
        if(i<th*.42) b.r(lx>0?Math.round(x-hw*.2):xl,yy,Math.max(1,Math.round(hw*1.2)),1,cols[0]); } }
    return;
  }
  if(kind==='tall'){
    trunkCol(b,x,-1,base,tw,tc,lx,(rng()-.5)*.06);
    b.p(x-tw,base-1,tc[2]); b.p(x+tw,base-1,tc[1]);
    for(i=0;i<2;i++){ var by=base-h*(.35+rng()*.5), s=rng()<.5?-1:1, bl=3+rng()*h*.08; b.r(s>0?x:x-bl,by,bl,1,tc[2]); crown(b,rng,x+s*bl,by-2,2.5+h*.035,cols,lx,2); }
    return;
  }
  trunkCol(b,x,base-h*.56,base,Math.max(2,tw),tc,lx,0);
  var cy=base-h*.68, cr=h*.33, ds=crown(b,rng,x,cy,cr,cols,lx,5+((h/14)|0));
  if(kind==='willow') for(i=0;i<ds.length*3;i++){ var q=ds[i%ds.length], sx=Math.round(q[0]+(rng()-.5)*q[2]*1.8), sy=Math.round(q[1]+q[2]*.5), len=Math.round(h*(.14+rng()*.24));
    for(var j=0;j<len;j++) if(j<len-2||(j&1)) b.p(sx,sy+j,(i&1)?cols[2]:(j<len*.5?cols[1]:cols[3])); }
}
function buildTrees(sc,b,rng,lx){
  var g=sc.geo, L=sc.look, tr=sc.traits, W=g.W, H=g.H, cx=g.cx, hy=g.hy, kind=tr.trees, i, list=[], pd=pathDims(g);
  var hz=function(c,k){ return U(mix(c,L.haze,k)); }, shadow=U(mix(L.ground[3],L.grove,.4));
  // ceiling of leaves in the tall woods
  if(tr.ceil>0){ var cc=[hz(L.tree[1],.2),hz(L.tree[2],.15),hz(L.tree[3],.1)], ds=[];
    for(var x=-6;x<W+8;x+=6+rng()*8){ if(rng()<.22*(1.4-tr.ceil)) { x+=10; continue; } var r=H*(.05+rng()*.06)*(.6+tr.ceil*.5); ds.push([x,r*(.1+rng()*.5)-2,r]); }
    b.lump(ds,cc,lx,1); }
  // far row along the horizon, then a nearer row tucked above the branches
  for(var s=-1;s<=1;s+=2){
    var nf=kind==='tall'?5:3+((rng()*3)|0);
    for(i=0;i<nf;i++){ var d=g.R*.9+rng()*(W*.5-g.R*.9+6); list.push({x:cx+s*d,base:hy+2+rng()*H*.035,h:H*(kind==='tall'?.3:.13+rng()*.09),k:.5}); }
    var nm=kind==='tall'?3:1+((rng()*2.4)|0);
    for(i=0;i<nm;i++){ var d2=W*(.27+rng()*.25), top=hy+H*.05, lim=branchY(g,d2)-lerp(pd.m1,pd.b1,d2/pd.ex)/2-3; if(lim<top) continue;
      list.push({x:cx+s*d2,base:lerp(top,lim,.3+rng()*.7),h:H*(.25+rng()*.14),k:.2}); }
  }
  list.sort(function(a,c){ return a.base-c.base; });
  for(i=0;i<list.length;i++){ var t=list[i], cols=L.tree.map(function(c){ return hz(c,t.k); }), tc=L.trunk.map(function(c){ return hz(c,t.k); });
    drawTree(b,rng,kind,t.x,t.base,t.h,cols,tc,lx,t.k<.3?shadow:0); }
  // light shafts through the trunks while the sun is up
  if(kind==='tall'&&!L.orb.moon&&L.orb.y<.95){ var sh=U(mix(L.sky[4],'#ffffff',.35)), sl=lx>0?-.55:.55;
    for(i=0;i<4;i++){ var x0=W*(lx>0?(.55+i*.16):(.45-i*.16))+rng()*10, bw=4+rng()*7;
      for(var y=0;y<H*.9;y++) for(var q=0;q<bw;q++){ var xx=Math.round(x0+y*sl+q); if(xx>=0&&xx<W&&BAY[(y&3)*4+(xx&3)]<2&&b.d[y*W+xx]) b.d[y*W+xx]=sh; } } }
  // rocks and lantern posts
  var rc=L.rock.map(U);
  for(i=0;i<2+((rng()*3)|0);i++){ var rd=pd.m0/2+8+rng()*(W*.5-pd.m0/2-8), rs=rng()<.5?-1:1, ry=Math.round(lerp(Math.max(branchY(g,rd)+10,H*.6),H-4,rng())), rr=2+rng()*2.5, rx=Math.round(cx+rs*rd);
    b.disc(rx,ry,rr,rc[2],0,1,.7); b.disc(rx-lx,ry-1,rr*.72,rc[1],0,1,.7); b.p(rx-Math.round(lx),ry-Math.round(rr*.5),rc[0]); }
  sc.lamps=[];
  if(sc.biome==='snow') for(s=-1;s<=1;s+=2){ var ld=Math.min(W*.44,Math.max(W*.3,g.R*1.78)), lxp=Math.round(cx+s*ld), lyp=Math.round(branchY(g,ld)-7);
    b.over(lxp,lyp-8,15,U('#ffd9a0'),.85,1); b.over(lxp,lyp-8,8,U('#ffe9b8'),1,1);
    b.r(lxp,lyp-8,1,9,U(L.trunk[2])); b.r(lxp-1,lyp-11,3,3,U('#ffab3d')); b.p(lxp,lyp-10,U('#fffaf0')); b.r(lxp-1,lyp-12,3,1,U(L.trunk[2])); sc.lamps.push([lxp,lyp-10]); }
}

/* the great tree: its canopy and two root-trunks frame the flat shade where the swarm lives */
function buildGreat(sc,b,rng,lx){
  var g=sc.geo, L=sc.look, W=g.W, cx=g.cx, sy=g.sy, R=g.R, pd=pathDims(g), i, x, y;
  var cols=L.tree.map(U), tc=L.trunk.map(U), grove=U(L.grove), deep=U(mix(L.tree[3],L.grove,.6)), R3=R+3;
  // on short canvases (H under about 170) the base stops above the hat of a walker standing at the fork
  var cap=g.forkY-12, kh=sy+R+5-cap, keep=kh>0?b.d.slice((cap+1)*W,(cap+1+kh)*W):null;
  b.disc(cx,sy,R+4,deep,0); if(keep) b.d.set(keep,(cap+1)*W);
  // canopy
  var ds=[], a;
  for(a=-112;a<=112;a+=19+rng()*9){ var th=(a+(rng()-.5)*8)*Math.PI/180, e=Math.abs(a)>92?.8:1, dd=R*(1.0+rng()*.16)+3, r=R*(.4+rng()*.15)*e; ds.push([cx+Math.sin(th)*dd, sy-Math.cos(th)*dd*.94, r]); }
  b.lump(ds,[cols[1],cols[2],cols[3]],lx,-1);
  for(i=0;i<ds.length;i++){ var q=ds[i]; b.disc(q[0]+lx*q[2]*.46,q[1]-q[2]*.5,q[2]*.3,cols[0],1); if(rng()<.6) b.disc(q[0]-lx*q[2]*.2,q[1]-q[2]*.7,q[2]*.16,cols[0],1); }
  for(i=0;i<12;i++){ th=(rng()*230-115)*Math.PI/180; dd=R*(1.42+rng()*.22); crown(b,rng,cx+Math.sin(th)*dd,sy-Math.cos(th)*dd*.94,2+rng()*R*.06,cols,lx,1); }
  var floorY=function(d){ return Math.min(sy+R+5, cap, branchY(g,d)-lerp(pd.m1,pd.b1,clamp(d/pd.ex,0,1))/2-2); };
  for(y=Math.round(sy-R*.38);y<=sy+R+6;y++){ var dy=y-sy, inner=Math.abs(dy)<R3?Math.sqrt(R3*R3-dy*dy):0, fl=Math.max(0,(dy-R*.35)/(R*.65)), outer=R3+R*.26+R*.24*fl*fl, ib=Math.max(inner,outer-R*.36-R*.1*fl);
    for(var d=Math.floor(inner);d<=outer;d++) for(var s=-1;s<=1;s+=2){ x=cx+s*d; if(x<0||x>=W||y>floorY(d)) continue;
      if(y===Math.floor(floorY(d))&&((x+y)&1)&&d<ib) continue;
      var c=grove; if(d>=ib){ var u=(d-ib)/(outer-ib+.01), lit=s*lx>0; c=lit?(u>.62?tc[0]:u<.22?tc[2]:tc[1]):(u>.86?tc[1]:u<.5?tc[2]:tc[1]); if(((x*7+(y>>2)*5)%11)===0) c=tc[2]; if(lit&&u>.62&&((x*3+y)%7===0)) c=tc[1]; }
      b.d[y*W+x]=c; } }
  for(s=-1;s<=1;s+=2){ var fd=R3+R*.4, fy=Math.round(floorY(fd)); b.disc(cx+s*fd,fy,R*.09,tc[s*lx>0?1:2],0,1,.6); b.disc(cx+s*(fd-R*.3),fy+1+R*.04,R*.07,tc[2],0,1,.6); }
  for(s=-1;s<=1;s+=2) for(i=0;i<3;i++) crown(b,rng,cx+s*(R*1.05+rng()*R*.3),sy-R*.34+rng()*R*.16,R*.1+rng()*R*.06,cols,lx,2);
  // shade deepens toward the stage, then the flat stage itself
  for(y=Math.max(0,sy-R-9);y<sy;y++) for(x=Math.max(0,cx-R-9);x<Math.min(W,cx+R+10);x++){ var qq=Math.sqrt((x-cx)*(x-cx)+(y-sy)*(y-sy)); if(qq<=R+9&&(qq<=R+5||(R+9-qq)*4>BAY[(y&3)*4+(x&3)])) b.d[y*W+x]=deep; }
  b.disc(cx,sy,R+2.6,grove,0);
}

function buildFront(sc,rng){
  var g=sc.geo, L=sc.look, tr=sc.traits, W=g.W, H=g.H, cx=g.cx, b=getBuf(W,H), i, x, lx=sc.sunSide>0?.8:-.8, pd=pathDims(g);
  var dk=[mix(L.tree[1],L.tree[2],.5),L.tree[2],L.tree[3],mix(L.tree[3],L.grove,.5)].map(U), tc=[L.trunk[1],L.trunk[2],mix(L.trunk[2],L.grove,.5)].map(U);
  if(sc.biome==='snow') dk[0]=U(L.tree[0]);
  var sides=sc.frontSides;
  for(var s=-1;s<=1;s+=2){ if(!(sides&(s<0?1:2))) continue; var ex=s<0?0:W-1;
    if(tr.trees==='conifer'){ var fh=Math.min(H*.72,W*.4); drawTree(b,rng,'conifer',ex+s*fh*.1,H+5,fh,dk,tc,lx,0); continue; }
    var tw=Math.max(5,Math.round(W*.03)); trunkCol(b,ex-s*(tw*.3),-1,H,tw+2,tc,lx,-s*.03);
    if(tr.trees==='tall'){ crown(b,rng,ex-s*4,H*.04,H*.11,dk,lx,5); continue; }
    var ds=crown(b,rng,ex-s*W*.03,H*.07,Math.min(H*.2,W*.17),dk,lx,7);
    if(tr.trees==='willow') for(i=0;i<16;i++){ var q=ds[i%ds.length], sx=Math.round(q[0]+(rng()-.5)*q[2]*2), syy=Math.round(q[1]+q[2]*.4), len=Math.round(H*(.1+rng()*.2)); for(var j=0;j<len;j++) if(j<len-2||(j&1)) b.p(sx,syy+j,dk[1+(i&1)]); }
  }
  // bushes and tall grass along the bottom edge, clear of the path
  var clearL=cx-pd.m0/2-7, clearR=cx+pd.m0/2+7;
  for(i=0;i<4;i++){ var left=i<2, bx=left?rng()*Math.min(clearL-10,W*.26):W-rng()*Math.min(W-clearR-10,W*.26), br=H*(.035+rng()*.04); crown(b,rng,bx,H-br*.2,br,dk,lx,3); }
  var g1=U(L.tuft[0]), g2=U(L.tuft[1]), g3=dk[1];
  for(x=0;x<W;x++){ if(x>clearL&&x<clearR) continue; var hh=((Math.sin(x*1.7+sc.seed)*.5+.5)*4+rng()*4)|0; if(hh<2) continue; b.r(x,H-hh,1,hh,(x&3)===0?g1:(x&1)?g2:g3); if((x&3)===0) b.p(x,H-hh-1,g1); }
  // nothing in front of the stage
  var R2=(g.R+3.5)*(g.R+3.5);
  for(var y=Math.max(0,g.sy-g.R-4);y<=Math.min(H-1,g.sy+g.R+4);y++) for(x=Math.max(0,cx-g.R-4);x<=Math.min(W-1,cx+g.R+4);x++) if((x-cx)*(x-cx)+(y-g.sy)*(y-g.sy)<=R2) b.d[y*W+x]=0;
  return toCanvas(b);
}

function makeScene(biome,geo,rng,prev,progress){
  if(!LOOKS[biome]) biome='meadow'; rng=rng||Math.random;
  var g={W:geo.W|0,H:geo.H|0,cx:geo.cx|0,hy:geo.hy|0,sy:geo.sy|0,R:geo.R|0,forkY:geo.forkY|0,ty0:geo.ty0|0}, i;
  var same=prev&&prev.geo&&prev.geo.W===g.W&&prev.geo.H===g.H;
  var sc={biome:biome,geo:g,traits:TRAITS[biome],look:lookFor(biome,progress),progress:progress||0,seed:rng()*100};
  sc.groveColor=sc.look.grove;
  sc.sunSide=same?prev.sunSide:(rng()<.5?-1:1);
  sc.stars=same?prev.stars:arr(60,function(){ return {x:rng(),y:rng(),b:rng(),ph:rng()*6.28}; });
  sc.hills=same?prev.hills.map(function(h){ return ext(h,{p1:h.p1+.22,p2:h.p2+.35}); }):[0,1,2].map(function(k){ return {base:.085-k*.035,amp:.1-k*.02,f1:3+rng()*3+k*2,f2:8+rng()*6+k*3,p1:rng()*6.28,p2:rng()*6.28}; });
  sc.line=arr(Math.round(g.W/7),function(k){ return {x:(k+rng())*7/g.W,r:2+rng()*g.H*.022}; });
  sc.patches=arr(9,function(k){ return {x:rng(),y:.1+rng()*.9,r:.08+rng()*.16,lit:k%3!==0}; });
  sc.tufts=arr(Math.round(g.W*(g.H-g.hy)/150),function(){ return {x:rng(),y:Math.pow(rng(),.8),k:rng()}; });
  sc.pebbles=arr(16,function(){ return {x:rng(),y:rng(),k:rng()}; });
  sc.frontSides=sc.traits.trees==='tall'?3:(1+((rng()*3)|0));
  sc.motes=arr(56,function(){ return {x:rng(),y:rng(),ph:rng()*6.28,sp:.5+rng()}; });
  sc.sky=buildSky(sc);
  sc.clouds=buildClouds(sc,prev,rng);
  sc.land=buildLand(sc,rng);
  sc.front=buildFront(sc,rng);
  var gb=getBuf(2*g.R+7,2*g.R+7); gb.disc(g.R+3,g.R+3,g.R+2.6,U(sc.groveColor),0); sc.groveCv=toCanvas(gb);
  sc.pc=sc.look.path; sc.dawnCv=null; lastScene=sc;
  return sc;
}
function arr(n,f){ var a=[]; for(var i=0;i<n;i++) a.push(f(i)); return a; }

/* ---------- per-frame drawing ---------- */
var rawPrev=0, msVotes=0, msMode=false;
function secs(t){   // t is seconds; tolerate a caller that passes milliseconds
  t=+t||0; var dt=t-rawPrev; rawPrev=t;
  if(dt>3&&dt<120) msVotes=Math.min(8,msVotes+1); else if(dt>0&&dt<.5) msVotes=Math.max(0,msVotes-2);
  if(msVotes>=6) msMode=true; else if(msVotes===0) msMode=false;
  return msMode?t/1000:t;
}
function slow(){ return DL.reduced?.35:1; }
function road(ctx,g,side,grow,col,wk,dy){
  var pd=pathDims(g), n=Math.max(pd.ex,g.forkY-pd.ey)|0; ctx.fillStyle=col;
  for(var i=0;i<=n;i++){ var s=i/n, w=lerp(pd.m1,pd.b1,s)*wk+grow, x=g.cx+side*pd.ex*s, y=Math.round(lerp(g.forkY,pd.ey,s))+(dy||0); ctx.fillRect(Math.round(x-w/2),y,Math.max(1,Math.round(w)),2); }
}
function drawBack(ctx,sc,t,fx){
  if(!sc) return; fx=fx||{}; t=secs(t); lastT=t; lastScene=sc; stageCtx=ctx; frameId++;
  var g=sc.geo, W=g.W, H=g.H, i, L=sc.look, dawn=clamp(fx.dawn||0,0,1), ts=t*slow();
  ctx.globalAlpha=1; ctx.globalCompositeOperation='source-over';
  ctx.drawImage(sc.sky,0,0);
  if(dawn>0&&sc.biome!=='dawn'){ if(!sc.dawnCv) sc.dawnCv=buildSky({geo:g,look:lookFor('dawn',0),stars:sc.stars,sunSide:sc.sunSide}); ctx.globalAlpha=dawn; ctx.drawImage(sc.dawnCv,0,0); ctx.globalAlpha=1; }
  if(L.stars>.3&&dawn<.6&&!DL.reduced){ ctx.fillStyle='#ffffff'; for(i=0;i<10;i++){ var st=sc.stars[i]; if(Math.sin(t*(1+st.b*2)+st.ph)>.55) ctx.fillRect((st.x*W)|0,(st.y*g.hy*.9)|0,1,1); } }
  for(i=0;i<sc.clouds.length;i++){ var c=sc.clouds[i]; ctx.drawImage(c.cv,cloudX(c,W,ts),c.y); }
  ctx.drawImage(sc.land,0,0);
  if(dawn>0&&sc.biome!=='dawn'){ ctx.globalAlpha=dawn*.2; ctx.fillStyle='#ffb48c'; ctx.fillRect(0,0,W,H); ctx.globalAlpha=1; }
  // grass shimmer and lantern flicker
  if(!DL.reduced){ ctx.fillStyle=L.tuft[0]; var pd=pathDims(g);
    for(i=0;i<16;i++){ var tf=sc.tufts[i], x=(tf.x*W)|0, y=(g.hy+3+tf.y*(H-g.hy-3))|0, d=Math.abs(x-g.cx);
      if(Math.sin(t*1.3+i*2.1)<.5||(d<pd.m0/2+3&&y>g.forkY-3)||Math.abs(y-branchY(g,d))<8||(d<g.R*1.7&&y<g.sy+g.R+9)) continue; ctx.fillRect(x+1,y-2,1,1); }
    for(i=0;i<sc.lamps.length;i++) if(Math.sin(t*7+i*3)>.2){ ctx.fillStyle='#ffffff'; ctx.fillRect(sc.lamps[i][0],sc.lamps[i][1],1,1); } }
  // feedback on the chosen branch
  if(fx.ok!=null&&fx.chosen){ var side=fx.chosen<0?-1:1;
    if(fx.ok){ var pu=DL.reduced?.8:.75+.25*Math.sin(t*9);
      ctx.globalCompositeOperation='lighter'; ctx.globalAlpha=.22*pu; road(ctx,g,side,10,'#ff9a30',1,-1); ctx.globalAlpha=.3*pu; road(ctx,g,side,4,'#ffb347',1,0);
      ctx.globalCompositeOperation='source-over'; ctx.globalAlpha=1; road(ctx,g,side,0,'#ffe9a0',1,0); road(ctx,g,side,0,'#fffaf0',.45,0);
      var pd2=pathDims(g); ctx.fillStyle='#ffffff';
      for(i=0;i<7;i++){ var s=DL.reduced?(i+.5)/7:((t*.9+i/7)%1), sx=Math.round(g.cx+side*pd2.ex*s+Math.sin(i*5.3)*3), sy2=Math.round(lerp(g.forkY,pd2.ey,s)-2-(i%3)*2-s*3); ctx.fillRect(sx,sy2,1,1); if(i%2===0){ ctx.fillRect(sx-1,sy2,3,1); ctx.fillRect(sx,sy2-1,1,3); } }
    } else {
      ctx.globalAlpha=.3; road(ctx,g,side,8,'#1c2c50',1,0); ctx.globalAlpha=1;
      road(ctx,g,side,2,'#243a58',1,1); road(ctx,g,side,0,'#3a5a78',1,0); road(ctx,g,side,0,'#4f7694',.4,0);
    } }
  var fv=clamp(fx.fever||0,0,1);
  if(fv>0){ ctx.globalCompositeOperation='lighter'; ctx.globalAlpha=fv*(DL.reduced?.07:.07+.025*Math.sin(t*3)); ctx.fillStyle='#ffb84a'; ctx.fillRect(0,0,W,H); ctx.globalCompositeOperation='source-over'; ctx.globalAlpha=1; }
  ctx.drawImage(sc.groveCv,g.cx-g.R-3,g.sy-g.R-3);   // the stage stays flat whatever happened above
}

var tops=null;
function drawFront(ctx,sc,t,fx){
  if(!sc) return; fx=fx||{}; t=secs(t); lastT=t;
  var g=sc.geo, W=g.W, H=g.H, cx=g.cx, i, m, x, y, R4=(g.R+4)*(g.R+4), kind=sc.traits.mote, ts=t*slow();
  var out=function(px,py){ return (px-cx)*(px-cx)+(py-g.sy)*(py-g.sy)>R4; };
  ctx.globalAlpha=1; ctx.globalCompositeOperation='source-over';
  ctx.drawImage(sc.front,0,0);
  if(kind==='rain'){ ctx.fillStyle='rgba(226,238,244,.6)';
    for(i=0;i<56;i++){ m=sc.motes[i]; y=((m.y*H+ts*(170+70*m.sp))%(H+8))|0; x=(((m.x*(W+50)-y*.22-ts*14)%(W+50))+W+50)%(W+50)|0; if(out(x,y)&&out(x,y-4)){ ctx.fillRect(x,y-2,1,3); ctx.fillRect(x+1,y-4,1,2); } }
    ctx.fillStyle='rgba(226,238,244,.5)'; for(i=0;i<6;i++){ m=sc.motes[i]; var ph=(ts*1.4+m.ph)%1, rx=(cx+(m.x-.5)*W*.9)|0, ry=(g.forkY+m.y*(H-g.forkY)*.9+4)|0, rw=(1+ph*4)|0; if(ph<.7){ ctx.fillRect(rx-rw,ry,2,1); ctx.fillRect(rx+rw-1,ry,2,1); } }
  } else if(kind==='snow'){ ctx.fillStyle='#ffffff';
    for(i=0;i<52;i++){ m=sc.motes[i]; y=((m.y*H+ts*(9+9*m.sp))%H)|0; x=((((m.x*W+Math.sin(ts*.7*m.sp+m.ph)*6)%W)+W)%W)|0; if(out(x,y)) ctx.fillRect(x,y,i%5===0?2:1,i%5===0?2:1); }
  } else if(kind==='firefly'){
    for(i=0;i<18;i++){ m=sc.motes[i]; if(Math.sin(ts*1.3*m.sp+m.ph)<-.25) continue; x=(m.x*W+Math.sin(ts*.5*m.sp+m.ph)*9)|0; y=(g.hy*.7+m.y*(H-g.hy*.7)+Math.cos(ts*.4*m.sp+m.ph*2)*6)|0;
      if(out(x,y)&&out(x-2,y)&&out(x+2,y)&&out(x,y+2)&&out(x,y-2)){ ctx.fillStyle='rgba(200,240,120,.3)'; ctx.fillRect(x-1,y,3,1); ctx.fillRect(x,y-1,1,3); ctx.fillStyle='#f0ffb0'; ctx.fillRect(x,y,1,1); } }
  } else if(kind==='leaf'){
    for(i=0;i<10;i++){ m=sc.motes[i]; y=((m.y*H+ts*(11+8*m.sp))%H)|0; x=((((m.x*W+Math.sin(ts*.9*m.sp+m.ph)*10+ts*5)%W)+W)%W)|0; if(out(x,y)&&out(x+1,y)){ ctx.fillStyle=i%3===0?'#f57f38':i%3===1?'#ffd35a':'#ffab3d'; ctx.fillRect(x,y,(Math.sin(ts*3+m.ph)>0)?2:1,1); } }
  } else if(kind==='pollen'||kind==='dew'){ ctx.fillStyle=kind==='dew'?'#ffffff':'#fffaf0';
    for(i=0;i<14;i++){ m=sc.motes[i]; if(kind==='dew'){ if(Math.sin(ts*1.6*m.sp+m.ph)<.35) continue; x=(m.x*W)|0; y=(g.hy+6+m.y*(H-g.hy-8))|0; }
      else { y=(H-((m.y*H+ts*(3+3*m.sp))%H))|0; x=((((m.x*W+Math.sin(ts*.6*m.sp+m.ph)*8+ts*2)%W)+W)%W)|0; }
      if(out(x,y)) ctx.fillRect(x,y,1,1); }
  }
  var fv=clamp(fx.fever||0,0,1);
  if(fv>0&&!DL.reduced){ ctx.fillStyle='#ffe9a0'; for(i=20;i<20+Math.round(fv*14);i++){ m=sc.motes[i]; y=(H-((m.y*H+t*(22+14*m.sp))%H))|0; x=(m.x*W+Math.sin(t*2+m.ph)*3)|0; if(out(x,y)&&Math.sin(t*6+m.ph)>-.3) ctx.fillRect(x,y,1,1); } }
  // the Hollow: a tide of violet mist with pale eyes, rising from the bottom edge
  if(fx.threat!=null){
    var th=clamp(fx.threat,0,1), hh=4+th*(H*.4-4), cap=Math.ceil(H*.6), n=(W>>1)+1, tw=DL.reduced?t*.3:t, Rr=g.R+4;
    if(!tops||tops.length<n) tops=new Int16Array(n+8);
    for(i=0;i<n;i++){ x=i*2; var wv=(Math.sin(x*.11+tw*1.6)*2.2+Math.sin(x*.043-tw*1.1)*3.2)*Math.min(1,hh/12)+Math.pow(Math.max(0,Math.sin(x*.19+tw*.7+Math.sin(x*.05)*2)),6)*hh*.3;
      y=Math.round(H-hh-wv); if(y<cap) y=cap; var dx=Math.abs(x+1-cx)-1; if(dx<Rr){ var lim=Math.ceil(g.sy+Math.sqrt(Rr*Rr-dx*dx))+1; if(y<lim) y=lim; } tops[i]=y; }
    ctx.fillStyle='rgba(91,58,154,.4)'; for(i=0;i<n;i++){ y=tops[i]-3-((i*7)%4); var dx2=Math.abs(i*2+1-cx)-1, lim2=dx2<Rr?Math.ceil(g.sy+Math.sqrt(Rr*Rr-dx2*dx2))+1:0; if(y<lim2) y=lim2; if(y<cap-4) y=cap-4; if(y<tops[i]) ctx.fillRect(i*2,y,2,tops[i]-y); }
    ctx.fillStyle='#2a1746'; for(i=0;i<n;i++) if(tops[i]<H) ctx.fillRect(i*2,tops[i],2,H-tops[i]);
    ctx.fillStyle='#6a48b0'; for(i=0;i<n;i++) if(tops[i]<H) ctx.fillRect(i*2,tops[i],2,1);
    ctx.fillStyle='#1a0f2e'; for(i=0;i<n;i++){ y=tops[i]+3+((hh*.3)|0)+((i*5)%3); if(y<H) ctx.fillRect(i*2,y,2,H-y); }
    ctx.fillStyle='#3a1f5c'; for(i=0;i<12;i++){ m=sc.motes[i+30]; x=(((m.x*W+tw*(6+6*m.sp))%W)|0)&~1; y=(H-hh*(.1+.7*m.y))|0; if(y>tops[x>>1]+2) ctx.fillRect(x,y,4+((m.sp*5)|0),1); }
    if(hh>11){ var ne=2+Math.round(th*7);
      for(i=0;i<ne;i++){ m=sc.motes[i+42]; if(!DL.reduced&&Math.sin(t*.9+i*1.7)<-.86) continue; x=(W*.05+((i*.618+.13)%1)*W*.86+Math.sin(tw*.4+i)*4)|0; y=(H-hh*(.3+.42*m.y)+Math.sin(tw*1.3+i*2)*1.5)|0;
        if(y<tops[x>>1]+4||y<tops[(x+4)>>1]+4||y>H-2) continue; var big=m.sp>1;
        ctx.fillStyle='rgba(196,168,232,.22)'; ctx.fillRect(x-1,y-1,big?8:6,3); ctx.fillStyle='#e8d8ff'; ctx.fillRect(x,y,big?2:1,1); ctx.fillRect(x+(big?4:3),y,big?2:1,1); } }
    // the lantern keeps its bearer in sight: while it glows, the walker shows through the mist
    var so=spiritAt.o; if(spiritAt.id===frameId&&so&&spiritAt.y>tops[clamp(spiritAt.x>>1,0,n-1)]-2){ drawSpirit(ctx,spiritAt.who,spiritAt.x,spiritAt.y,spiritAt.t,ext(so,{_again:1})); }
    var go=ghostAt.o; if(ghostAt.id===frameId&&go&&ghostAt.y>tops[clamp(ghostAt.x>>1,0,n-1)]-2){ drawWalker(ctx,ghostAt.x,ghostAt.y,ghostAt.f,{moving:go.moving,lantern:go.lantern,alpha:go.alpha,ghost:true,_again:1}); }
    var wo=walkAt.o; if(walkAt.id===frameId&&wo&&(wo.glow==null||wo.glow>0)&&walkAt.y>tops[clamp(walkAt.x>>1,0,n-1)]-2){ drawWalker(ctx,walkAt.x,walkAt.y,walkAt.f,{moving:wo.moving,cloak:wo.cloak,lantern:wo.lantern,glow:wo.glow,_again:1}); }
  }
}

/* ---------- sprites ---------- */
PAL.rust='#c4552e'; PAL.jade='#74d6a4'; PAL.poppy='#e2483c'; PAL.wine='#9c2f44';
PAL.ghost='#dcecff'; PAL.ghostShade='#a9c3ee'; PAL.ghostLine='#5672c4';
var SP={d:PAL.leaf,D:PAL.pine,j:PAL.jade,R:PAL.poppy,x:PAL.wine,k:PAL.ink,w:PAL.cream,W:PAL.white,y:PAL.gold,a:PAL.amber,o:PAL.orange,O:PAL.rust,b:PAL.bark,B:PAL.barkDark,t:PAL.path,T:PAL.pathLight,
  u:PAL.pathShade,g:PAL.stone,G:PAL.slate,p:PAL.rose,n:PAL.indigo,l:PAL.grass,L:PAL.greenDeep,s:PAL.snowShade,m:PAL.moon,r:PAL.coral,e:PAL.violet,f:PAL.peach,v:PAL.lilac};
function rowsCanvas(rows,pal){ var h=rows.length,w=rows[0].length,c=document.createElement('canvas'); c.width=w; c.height=h; var x=c.getContext('2d');
  for(var j=0;j<h;j++) for(var i=0;i<w;i++){ var col=pal[rows[j].charAt(i)]; if(col){ x.fillStyle=col; x.fillRect(i,j,1,1); } } return c; }
function rowsSVG(rows,pal,scale,flat){
  var h=rows.length,w=0,s='',j,i; for(j=0;j<h;j++) w=Math.max(w,rows[j].length); scale=scale||1;
  for(j=0;j<h;j++){ var r=rows[j]; for(i=0;i<r.length;){ var ch=r.charAt(i), col=pal[ch], n=1; while(i+n<r.length&&r.charAt(i+n)===ch) n++; if(col&&flat){ while(i+n<r.length&&pal[r.charAt(i+n)]) n++; }
      if(col) s+='<rect x="'+i+'" y="'+j+'" width="'+n+'" height="1" fill="'+(flat||col)+'"/>'; i+=n; } }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+w+' '+h+'" width="'+w*scale+'" height="'+h*scale+'" shape-rendering="crispEdges" style="image-rendering:pixelated" aria-hidden="true" focusable="false">'+s+'</svg>';
}

var CLOAKS=[
  {id:'poppy',name:'Poppy',swatch:'#ef6a5a',c:'#ef6a5a',C:'#c4552e',s:'#fdf3d0'},
  {id:'moss',name:'Moss',swatch:'#5fb548',c:'#5fb548',C:'#23784a',s:'#ffd35a'},
  {id:'sky',name:'Clear sky',swatch:'#4d9be0',c:'#4d9be0',C:'#2f6fc4',s:'#fdf3d0'},
  {id:'honey',name:'Honey',swatch:'#ffd35a',c:'#ffd35a',C:'#ffab3d',s:'#ef6a5a'},
  {id:'plum',name:'Plum',swatch:'#8c6ab8',c:'#8c6ab8',C:'#5b4a9a',s:'#f29bb0'},
  {id:'snow',name:'First snow',swatch:'#eef4fa',c:'#eef4fa',C:'#b4cbe6',s:'#4d9be0'},
  {id:'night',name:'Deep night',swatch:'#232c64',c:'#3a4a9a',C:'#232c64',s:'#ffd35a'}
];
var LANTERNS=[
  {id:'amber',name:'Amber lamp',swatch:'#ffab3d',L:'#4a3230',y:'#ffd35a',W:'#fffaf0',glow:'#ff9a40',rows:['LLL','yWy','yWy','LLL']},
  {id:'firefly',name:'Firefly jar',swatch:'#d4e86a',L:'#9aa8b8',y:'#d4e86a',W:'#fffaf0',glow:'#b4e060',rows:['.L.','yWy','yyW','LLL']},
  {id:'paper',name:'Paper lantern',swatch:'#ef6a5a',L:'#4a3230',y:'#ef6a5a',W:'#ffd35a',glow:'#ff7a50',rows:['.L.','yyy','yWy','.y.']},
  {id:'moon',name:'Moonstone',swatch:'#b9cfe6',L:'#5f7088',y:'#b9cfe6',W:'#ffffff',glow:'#8cc8f0',rows:['.L.','yWy','WWy','.y.']},
  {id:'rose',name:'Rose glass',swatch:'#f29bb0',L:'#8c6ab8',y:'#f29bb0',W:'#fffaf0',glow:'#ff8cb0',rows:['LLL','yWy','yWy','.L.']},
  {id:'star',name:'Caught star',swatch:'#fff0b0',L:'#ffd35a',y:'#ffd35a',W:'#ffffff',glow:'#fff0b0',rows:['.y.','yWy','.y.','...']}
];
function byId(list,id){ for(var i=0;i<list.length;i++) if(list[i].id===id) return list[i]; return list[0]; }
var WALK_TOP=[
  '.....TT......','....TTTt.....','...bbbbbb....','.TTTTTTtttt..','..uuuuuuuu...','...cfffef....','...sssssS....',
  '..cccccCCcc..','.ccccccCC.l..','.ccccccCC###.','.ccccccCC###.','..cccccCC###.','..cccccCC###.'];
var WALK_LEGS=[['...kk.kk.....','...kk.kk.....'],['...kk.kk.....','..kk....kk...']];
function walkerRows(lan,frame){ var rows=WALK_TOP.map(function(r,j){ return j>=9?r.replace('###',lan.rows[j-9]):r; }); return rows.concat(WALK_LEGS[frame?1:0]); }
function walkerPal(cl,lan){ return {T:'#f3dca0',t:'#dfb878',u:'#b88a58',b:cl.s,f:'#ffc9a0',e:'#1c1830',s:cl.s,S:mix(cl.s,'#1c1830',.25),c:cl.c,C:cl.C,k:'#4a3230',l:lan.L,L:lan.L,y:lan.y,W:lan.W}; }
var walkCache={};
function walkerSprite(cloak,lantern,frame){ var cl=byId(CLOAKS,cloak), lan=byId(LANTERNS,lantern), key=cl.id+'|'+lan.id+'|'+(frame?1:0);
  return walkCache[key]||(walkCache[key]=rowsCanvas(walkerRows(lan,frame),walkerPal(cl,lan))); }
function glowDisc(ctx,x,y,r){   // additive disc that never touches the stage
  var sc=lastScene, g=sc&&sc.geo, R=g?g.R+3:0; r=Math.round(r);
  for(var dy=-r;dy<=r;dy++){ var w=Math.floor(Math.sqrt(r*r-dy*dy)), yy=y+dy, x0=x-w, x1=x+w+1;
    if(g&&Math.abs(yy-g.sy)<R){ var q=Math.ceil(Math.sqrt(R*R-(yy-g.sy)*(yy-g.sy))), a=g.cx-q, b=g.cx+q+1;
      if(a<x1&&b>x0){ if(x0<a) ctx.fillRect(x0,yy,a-x0,1); if(x1>b) ctx.fillRect(b,yy,x1-b,1); continue; } }
    ctx.fillRect(x0,yy,x1-x0,1); }
}
/* sprites never paint the stage: on the game canvas they are drawn row by row around it */
function stageCut(ctx,yy){   // the columns [a,b) of row yy that belong to the stage, or null
  var g=lastScene&&ctx===stageCtx?lastScene.geo:null; if(!g) return null;
  var R=g.R+3, dy=yy-g.sy; if(dy<=-R||dy>=R) return null;
  var q=Math.ceil(Math.sqrt(R*R-dy*dy)); return [g.cx-q,g.cx+q+1];
}
function blitClear(ctx,cv,x,y){
  var g=lastScene&&ctx===stageCtx?lastScene.geo:null, w=cv.width, h=cv.height;
  if(!g||x>g.cx+g.R+4||x+w<g.cx-g.R-4||y>g.sy+g.R+4||y+h<g.sy-g.R-4){ ctx.drawImage(cv,x,y); return; }
  for(var j=0;j<h;j++){ var c=stageCut(ctx,y+j);
    if(!c||c[0]>=x+w||c[1]<=x){ ctx.drawImage(cv,0,j,w,1,x,y+j,w,1); continue; }
    if(c[0]>x) ctx.drawImage(cv,0,j,c[0]-x,1,x,y+j,c[0]-x,1);
    if(c[1]<x+w) ctx.drawImage(cv,c[1]-x,j,x+w-c[1],1,c[1],y+j,x+w-c[1],1); }
}
function dotClear(ctx,x,y,w,h){ for(var j=0;j<h;j++){ var c=stageCut(ctx,y+j); if(!c||c[0]>=x+w||c[1]<=x) ctx.fillRect(x,y+j,w,1); } }
/* the ghost: the same traveller as a pale spirit double, ringed in cold blue so it reads on snow as well as at night */
var GHOST={T:'#ffffff',t:'#e6f0ff',u:PAL.ghostShade,b:'#8fb0e8',f:'#f4f9ff',e:PAL.ghostLine,s:'#ffffff',S:'#c4d8f6',c:PAL.ghost,C:PAL.ghostShade,k:PAL.ghostShade,
  l:'#8fb0e8',L:'#8fb0e8',y:'#e6f4ff',W:'#ffffff',X:PAL.ghostLine};
function ringRows(rows,pal,ch){   // pad by one cell and ring every painted cell with ch
  var h=rows.length, w=rows[0].length, out=[], on=function(i,j){ return j>=0&&j<h&&i>=0&&i<w&&!!pal[rows[j].charAt(i)]; };
  for(var j=-1;j<=h;j++){ var s=''; for(var i=-1;i<=w;i++) s+=on(i,j)?rows[j].charAt(i):(on(i-1,j)||on(i+1,j)||on(i,j-1)||on(i,j+1))?ch:'.'; out.push(s); }
  return out;
}
function ghostRows(lan,frame){ return ringRows(walkerRows(lan,frame),GHOST,'X'); }
function ghostSprite(lantern,frame){ var lan=byId(LANTERNS,lantern), key='ghost|'+lan.id+'|'+(frame?1:0);
  return walkCache[key]||(walkCache[key]=rowsCanvas(ghostRows(lan,frame),GHOST)); }
function drawGhost(ctx,x,y,f,o){
  var ga=ctx.globalAlpha; if(!(ga>=0)) ga=1;
  var a=(o.alpha==null?.8:clamp(+o.alpha||0,0,1))*(DL.reduced?1:.94+.06*Math.sin(lastT*2.3));
  ctx.globalCompositeOperation='lighter'; ctx.fillStyle='#8cc8f0';
  ctx.globalAlpha=ga*.05; glowDisc(ctx,x,y-7,10); ctx.globalAlpha=ga*.07; glowDisc(ctx,x,y-7,6);
  ctx.globalCompositeOperation='source-over'; ctx.globalAlpha=ga*a;
  blitClear(ctx,ghostSprite(o.lantern,f),x-7,y-16);
  ctx.globalAlpha=ga;
}
function drawWalker(ctx,x,y,frame,o){
  o=o||{}; x=Math.round(x); y=Math.round(y);
  if(o.ghost){ if(!o._again){ ghostAt.id=frameId; ghostAt.x=x; ghostAt.y=y; ghostAt.f=frame; ghostAt.o=o; } drawGhost(ctx,x,y,o.moving?((frame|0)&1):0,o); return; }
  var lan=byId(LANTERNS,o.lantern), gl=o.glow==null?1:clamp(o.glow,0,1); if(!o._again){ walkAt.id=frameId; walkAt.x=x; walkAt.y=y; walkAt.f=frame; walkAt.o=o; }
  var f=o.moving?((frame|0)&1):0, lx=x+4, ly=y-5;
  if(gl>0){ var r=7+gl*12+(DL.reduced?0:Math.sin(lastT*9)*.7);
    ctx.globalCompositeOperation='lighter'; ctx.fillStyle=lan.glow;
    ctx.globalAlpha=.07+.04*gl; glowDisc(ctx,lx,ly,r); ctx.globalAlpha=.1+.05*gl; glowDisc(ctx,lx,ly,r*.6); ctx.globalAlpha=.14+.08*gl; glowDisc(ctx,lx,ly,r*.28);
    ctx.globalAlpha=1; ctx.globalCompositeOperation='source-over'; }
  ctx.fillStyle='rgba(20,26,60,.28)'; dotClear(ctx,x-4,y-1,8,1); dotClear(ctx,x-3,y,6,1);
  blitClear(ctx,walkerSprite(o.cloak,o.lantern,f),x-6,y-15);
}
// the 4th argument is optional: true or {ghost:true} gives the spirit double (two cells larger each way, for its ring)
function walkerSVG(cloak,lantern,scale,opt){ var cl=byId(CLOAKS,cloak), lan=byId(LANTERNS,lantern);
  if(opt===true||(opt&&opt.ghost)) return rowsSVG(ghostRows(lan,0),GHOST,scale||4).replace('<svg ','<svg opacity=".85" ');
  return rowsSVG(walkerRows(lan,0),walkerPal(cl,lan),scale||4); }

/* ---------- creature portraits (16 x 16) ---------- */
function mirror(half){ return half.map(function(r){ r=(r+'........').slice(0,8); return r+r.split('').reverse().join(''); }); }
function fix(rows,list){ rows=rows.slice(); list.forEach(function(q){ rows[q[1]]=rows[q[1]].slice(0,q[0])+q[2]+rows[q[1]].slice(q[0]+1); }); return rows; }
var BEASTS={
  OWL:fix(mirror(['........','.kk.....','.kbkkkkk','.kbbbbbb','kbbtTTtb','kbtTyyTt','kbTykkyT','kbTykkyT','kbtTyyTo','kbbtTTto','kbtbttTT','kBbtbTTT','kBbbtTbT','.kBbbtTT','..kkBbby','....kkkk']),[[4,6,'W'],[10,6,'W']]),
  CAT:mirror(['........','.kk.....','kGgk....','kGpgk...','kGpggkkk','kgggGgGg','kggggggg','kgyyyggg','kgykyggg','kgyyygwp','kggggwww','.kggggwk','.kkggggw','...kkggg','.....kkk','........']),
  TORTOISE:mirror(['........','....kkkk','..kkllLl','.kllLllL','kllLlllL','kLLllLLl','kllLlLll','kkllLkkk','.kkktttt','..ktkttt','..kttttt','.kkktttk','kttkTTTT','kttkkkkk','.kk.....','........']),
  STAG:mirror(['.t...t..','.t..t...','.tt.t...','..ttt...','...tt...','kk..tkkk','kbkkkbbb','kpbbbbbb','.kkbbbbb','..kbkbbb','..kbkbbb','..kbbbbb','...kbbTT','...kbTTT','....kTTk','.....kkk']),
  OTTER:mirror(['........','........','...kkkkk','.kkbbbbb','kbkbbbbb','kkbbbbbb','.kbbkbbb','.kbbbbbb','kbbTTTTk','kbTuTTTk','.kTTTkkT','.kbTTTTT','..kbTTTT','.kbbbTTT','kbbbbTTT','kkkkkkkk']),
  HERON:['................','......kkkk......','.kkkkknnnsk.....','......ksskwyyyy.','......kssswaaa..','......kssskk....','.......kssk.....','......kssk......','....kkssk.......','..kkssssGk......','.kssssGGGGk.....','.ksssGGGGGk.....','kGsGGGGnnk......','.kkkkGGkk.......','......y..y......','.....yy.yy......'],
  FOX:mirror(['........','.kk.....','.kBk....','.kowk...','.koowkkk','.koooOoo','kooooooo','koookooo','kwoooooo','kwwwoooo','.kwwwwoo','..kwwwwo','...kwwww','....kwkk','.....kkk','........']),
  HARE:mirror(['...kk...','..ktpk..','..ktpk..','..ktpk..','..ktpk..','..kttkkk','.ktttttt','kttttttt','ktttkttt','ktttkttt','kwwttttp','.kwwwwww','..kwwwwk','...kkwww','.....kkk','........']),
  SPARROW:mirror(['........','........','....kkkk','..kkbbbb','.kbbbBBb','.kbwwwbb','kbwwkwwb','kbwBwwwy','kbbwwwBa','kbtbwwBB','kbttTTTB','kBbtTTTT','.kBtTTTT','..kkTTTT','....kkyk','.....yy.']),
  // the two legends: a wood dragon in profile, an ember bird rising
  DRAGON:['..y...a.........','..ay..ya........','...ay.ya........','....aya..kk.....','....kyakkddkkk..','...kjkdLLdllddk.','..kjjkdykllllLlk','.kjjkllllllllllk',
    '..kjkLlTTTTTTkky','.kjjkLLkkkkkk..y','..kkklLyk......y','.kakLlTyk.....y.','..kkLldTk...yy..','.kakLldyTk..a...','..kkLLldTyk.....','...kkkkkkkk.....'],
  PHOENIX:mirror(['.....y.y','.....a.a','k.....aR','Rk...kRR','aRk.kRRR','yaRkkRkR','kyaRkpRy','kyoaRkRa','.kyoaRRR','..kyoaRo','...kkRoo','....kRoa','....kRoy','...kRaRy','...kakRa','....k.ky'])
};
function creatureSVG(id,scale,o){ var rows=BEASTS[id]||['................']; o=o||{}; return rowsSVG(rows,SP,scale||4,o.silhouette?(o.color||PAL.ink):0); }

/* ---------- icons ---------- */
var MEDAL=['rr...rr','.rr.rr.','..rrr..','.mmmmm.','mmMMMmm','mMMhMMm','mMhMMMm','mmMMMmm','.mmmmm.'];
var FLAME=['...o...','..oo...','..oao..','.oaao..','.oayao.','oayyyao','oayWyao','.oayao.','..ooo..'];
var STAR=['....y....','...yyy...','...yWy...','yyyyWyyyy','.yyWWWyy.','..yyyyy..','..yyayy..','.yya.ayy.','.aa...aa.'];
var ICONS={
  jar:{r:['.bbbbb.','..bbb..','.g...g.','g..y..g','g.y.W.g','g...y.g','g.y...g','gW..y.g','.ggggg.']},
  flame:{r:FLAME}, flameOut:{r:FLAME,p:{o:PAL.slate,a:PAL.stone,y:PAL.stone,W:PAL.snowShade}},
  star:{r:STAR}, starOff:{r:STAR,p:{y:PAL.slate,W:PAL.slate,a:PAL.slate}},
  medalBronze:{r:MEDAL,p:{r:PAL.coral,m:'#a8603a',M:'#d48a54',h:'#f3c08a'}},
  medalSilver:{r:MEDAL,p:{r:PAL.sky,m:PAL.slate,M:PAL.cloudShade,h:PAL.white}},
  medalGold:{r:MEDAL,p:{r:PAL.coral,m:PAL.amber,M:PAL.gold,h:PAL.cloud}},
  medalMoon:{r:['rr...rr','.rr.rr.','..rrr..','.mmmmm.','mmhhMmm','mhhMMMm','mhhMMMm','mmhhMmm','.mmmmm.'],p:{r:PAL.dusk,m:PAL.violet,M:PAL.mauve,h:PAL.moon}},
  lock:{r:['..ggg..','.g...g.','.g...g.','GGGGGGG','GgggggG','GggkggG','GggkggG','GgggggG','GGGGGGG']},
  check:{r:['........l','.......ll','......ll.','l....ll..','ll..ll...','.llll....','..ll.....']},
  lantern:{r:['..bbb..','..b.b..','.bbbbb.','.byyyb.','.byWyb.','.byWyb.','.byyyb.','.bbbbb.','..bbb..']},
  leaf:{r:['....lll.','..llLll.','.lllLll.','.llLlll.','llLllll.','lLllll..','Llll....','b.......']},
  sun:{r:['....y....','.y.....y.','...yyy...','..yyWyy..','y.yWWWy.y','..yyWyy..','...yyy...','.y.....y.','....y....']},
  moon:{r:['..mmm...','.mms....','mms.....','mms.....','mms.....','mmms...m','.mmmmmm.','..mmmm..']},
  note:{r:['..yyyyy','..yyyyy','..y...y','..y...y','..y...y','.yy..yy','yyy.yyy','yy..yy.']},
  noteOff:{r:['..GGGGr','..GGGrG','..G.r.G','..Gr..G','..r...G','.rG..GG','rGG.GGG','GG..GG.']},
  arrowL:{r:['...a...','..aa...','.aaaaaa','aaaaaaa','.aaaaaa','..aa...','...a...']},
  arrowR:{r:['...a...','...aa..','aaaaaa.','aaaaaaa','aaaaaa.','...aa..','...a...']},
  eye:{r:['..kkkkk..','.kvvevvk.','kvveeevvk','.kvvevvk.','..kkkkk..']}
};
// 2.1 additions
ICONS.shadow={r:['...ddd...','..dhhhd..','.ddhhhdd.','dhhhhhhhd','.dhnhnhd.','.dhhhhhd.','dhhhhhhsd','dhhhhhssd','dhshhsshd','.d.dd.dd.'],p:{h:PAL.ghost,s:PAL.ghostShade,d:PAL.ghostLine}};
ICONS.maker={r:['..rrrr...','.rrfrrrr.','rrfrrrrrO','rrrryrrrO','rrryWyrOO','rrrryrrOO','.rrrrrrOO','.rrrrOOO.','..OOO.OO.'],p:{}};
ICONS.gem={r:['..QQQQQ..','.QWQqQqz.','QQQqqqqzz','qqqqqqzzz','.qqQqqzz.','..qqQzz..','...qzz...','....z....'],
  p:{q:PAL.sky,Q:PAL.skyLight,z:PAL.skyDeep},tint:function(c){ return {q:c,Q:mix(c,'#ffffff',.5),z:mix(c,PAL.ink,.38),W:mix(c,'#ffffff',.9)}; }};
ICONS.save={r:['.LLLLLLL.','LllllllLw','LlyyyylLw','LllllllLw','LlyyrrlLw','LlllrrlLw','LLLLrrLLw','.wwwrrww.','....r.r..'],p:{}};
function hex6(c){ c=String(c||''); return /^#[0-9a-f]{6}$/i.test(c)?c:/^#[0-9a-f]{3}$/i.test(c)?'#'+c.charAt(1)+c.charAt(1)+c.charAt(2)+c.charAt(2)+c.charAt(3)+c.charAt(3):''; }
// o.color paints the icon flat in that colour; the gem keeps its facets and is tinted instead
function icon(name,scale,o){ var ic=ICONS[name]; if(!ic) return ''; o=o||{};
  var pal=ic.p?ext(SP,ic.p):SP, flat=o.color||0;
  if(flat&&ic.tint&&hex6(flat)){ pal=ext(pal,ic.tint(hex6(flat))); flat=0; }
  return rowsSVG(ic.r,pal,scale||2,flat); }

/* ---------- legends in flight: small in-scene sprites, built once per frame and cached ---------- */
function Grid(w,h){ this.w=w; this.h=h; this.c=new Array(w*h); }
Grid.prototype.s=function(x,y,c){ x=Math.round(x); y=Math.round(y); if(x>=0&&y>=0&&x<this.w&&y<this.h) this.c[y*this.w+x]=c; };
Grid.prototype.g=function(x,y){ return (x>=0&&y>=0&&x<this.w&&y<this.h)?this.c[y*this.w+x]:undefined; };
Grid.prototype.stamp=function(rows,pal,x,y){ for(var j=0;j<rows.length;j++) for(var i=0;i<rows[j].length;i++){ var c=pal[rows[j].charAt(i)]; if(c) this.s(x+i,y+j,c); } };
Grid.prototype.rim=function(col){ var add=[], x, y; for(y=0;y<this.h;y++) for(x=0;x<this.w;x++) if(!this.g(x,y)&&(this.g(x-1,y)||this.g(x+1,y)||this.g(x,y-1)||this.g(x,y+1))) add.push(y*this.w+x); for(x=0;x<add.length;x++) this.c[add[x]]=col; };
Grid.prototype.canvas=function(flip,k){ var c=document.createElement('canvas'), w=this.w, h=this.h; c.width=w*k; c.height=h*k; var q=c.getContext('2d');
  for(var y=0;y<h;y++) for(var x=0;x<w;x++){ var col=this.c[y*w+x]; if(col){ q.fillStyle=col; q.fillRect((flip?w-1-x:x)*k,y*k,k,k); } } return c; };

var DRAGON_HEAD=['..a..a......','..ya.ya.....','...yay......','..LdddlL....','.jLdWDllll..','jjLlllllldl.','.jjLLwwwww.y','..j......y..'];
function dragonGrid(fr){   // a long body riding a travelling wave, head to the right
  var G=new Grid(34,17), ph=fr/4*6.2832, x, i;
  var mid=function(x){ return 9+Math.sin(x*.45-ph)*(2.5-1.3*x/24); };
  for(x=1;x<=24;x++){ var th=x<3?1:x<6?2:x<10?3:x<=19?4:3, cols=th===1?['l']:th===2?['l','y']:th===3?['d','l','y']:['d','l','L','y'], top=Math.round(mid(x)-th/2);
    for(i=0;i<th;i++){ var ch=cols[i]; if(ch==='y'&&((x>>1)&1)) ch='a'; G.s(x,top+i,SP[ch]); }
    if(x>=5&&x<=22&&x%3===0) G.s(x,top-1,SP.a);
    if(x===10||x===19){ G.s(x,top+th,SP.L); G.s(x-1,top+th+1,SP.L); G.s(x-2,top+th+1,SP.a); } }
  var ty=Math.round(mid(1)); G.s(0,ty,SP.y); G.s(0,ty-1,SP.a); G.s(1,ty+1,SP.a); G.s(1,ty-1,SP.y);
  G.stamp(DRAGON_HEAD,SP,22,Math.round(mid(24))-5);
  G.rim(PAL.shade); return G;
}
function tri(G,a,b,c,fn){   // filled triangle; fn(px,py) picks the colour
  var x0=Math.floor(Math.min(a[0],b[0],c[0])), x1=Math.ceil(Math.max(a[0],b[0],c[0])), y0=Math.floor(Math.min(a[1],b[1],c[1])), y1=Math.ceil(Math.max(a[1],b[1],c[1]));
  var e=function(p,q,x,y){ return (q[0]-p[0])*(y-p[1])-(q[1]-p[1])*(x-p[0]); }, s=e(a,b,c[0],c[1])<0?-1:1;
  for(var y=y0;y<=y1;y++) for(var x=x0;x<=x1;x++) if(e(a,b,x,y)*s>=-.01&&e(b,c,x,y)*s>=-.01&&e(c,a,x,y)*s>=-.01) G.s(x,y,fn(x,y));
}
var PHOENIX_HEAD=['.........','yy.......','..aayR...','...rRRR..','.yaRRkRyy','..RRpRRa.','...RRR...'];
function phoenixGrid(fr){   // fr 0 wings up, 1 swept level, 2 down; head to the right
  var G=new Grid(32,25), i, s, x, y, c, cy=12, ramp=[PAL.poppy,PAL.orange,PAL.amber,PAL.gold], dark=[PAL.wine,PAL.rust,PAL.orange,PAL.amber];
  for(s=-1;s<=1;s++){ var len=s?10:14; for(i=0;i<len;i++){ x=15-i; y=cy+s*(1+i*.24)+Math.sin(i*.6+fr*1.6+s*1.3)*(.3+i*.07); c=i>=len-1?PAL.cream:ramp[Math.min(3,(i/len*3.6)|0)]; G.s(x,y,c); if(!s&&i<6) G.s(x,y+1,i<3?PAL.rust:c); } }
  // a broad wing swept back from the shoulder: root chord along the body, tip, and a trailing point behind
  var shape=[[[15,-12],[10,-5]],[[9,-5],[11,-2]],[[15,11],[10,5]]][fr];
  var wing=function(dx,k,cols){ var sg=fr===2?1:-1, A=[21+dx,cy+sg], D=[15+dx,cy+sg], B=[A[0]+(shape[0][0]-21)*k,cy+shape[0][1]*k], C=[A[0]+(shape[1][0]-21)*k,cy+shape[1][1]*k], L=Math.sqrt((B[0]-A[0])*(B[0]-A[0])+(B[1]-A[1])*(B[1]-A[1]));
    var fn=function(px,py){ var u=Math.sqrt((px-A[0]+2)*(px-A[0]+2)+(py-A[1])*(py-A[1]))/L; return cols[u<.36?0:u<.6?1:u<.82?2:3]; };
    tri(G,A,B,D,fn); tri(G,D,B,C,fn); };
  wing(2,.8,dark);
  for(y=-2;y<=2;y++) for(x=-5;x<=5;x++) if(x*x/19+y*y/5.6<=1) G.s(19+x,cy+y,y>=2?PAL.amber:y===1?PAL.orange:y===-2?PAL.coral:PAL.poppy);
  G.s(23,cy-1,PAL.poppy); G.s(23,cy-2,PAL.poppy); G.s(22,cy-2,PAL.coral);
  G.stamp(PHOENIX_HEAD,SP,20,cy-8);
  wing(0,1,ramp);
  G.rim(mix(PAL.wine,PAL.ink,.35)); return G;
}
var LEGEND={
  DRAGON:{w:34,h:17,fps:7,seq:[0,1,2,3],grid:dragonGrid},
  PHOENIX:{w:32,h:25,fps:8,seq:[0,1,2,1],grid:phoenixGrid,embers:1}
};
var legCache={};
function legendSprite(id,fr,flip,k){ var key=id+fr+(flip?'f':'n')+k; return legCache[key]||(legCache[key]=LEGEND[id].grid(fr).canvas(flip,k)); }
var EMBER=[PAL.gold,PAL.amber,PAL.orange,PAL.poppy];
// (x,y) is the centre of the sprite, t is seconds. o = {flip, alpha:0..1, scale:1..6}. The sprite faces right unless flipped.
function drawLegend(ctx,id,x,y,t,o){
  var L=LEGEND[id]; if(!L||!ctx) return; o=o||{};
  var a=o.alpha==null?1:clamp(+o.alpha||0,0,1); if(a<=0) return;
  var k=clamp(Math.round(o.scale||1),1,6), ts=(msMode?(+t||0)/1000:(+t||0))*slow(), flip=!!o.flip, n=L.seq.length;
  var fr=L.seq[((Math.floor(ts*L.fps)%n)+n)%n], cv=legendSprite(id,fr,flip,k), x0=Math.round(x-cv.width/2), y0=Math.round(y-cv.height/2);
  var ga=ctx.globalAlpha; if(!(ga>=0)) ga=1;
  if(L.embers){ var dir=flip?1:-1, ex=Math.round(x)+dir*12*k, ey=Math.round(y)+1*k;
    for(var i=0;i<6;i++){ var u=DL.reduced?(i+.5)/6:(((ts*1.5+i*.37)%1)+1)%1; ctx.globalAlpha=ga*a*(1-u*.8); ctx.fillStyle=EMBER[Math.min(3,(u*4)|0)];
      dotClear(ctx,ex+Math.round(dir*u*11)*k,ey+Math.round(Math.sin(i*2.4+u*4)*2.4+u*3)*k,k,k); } }
  ctx.globalAlpha=ga*a; blitClear(ctx,cv,x0,y0); ctx.globalAlpha=ga;
}

/* ---------- spirits: small full-body creatures with an aura in their tier colour (the shadow racer) ---------- */
function padRows(rows){ var w=0, i; for(i=0;i<rows.length;i++) w=Math.max(w,rows[i].length); return rows.map(function(r){ while(r.length<w) r+='.'; return r; }); }
function steps(top,a,b){ return [padRows(top.concat(a)),padRows(top.concat(b))]; }      // one body, two sets of legs
function hops(a,b){ return [padRows(['.'].concat(a)),padRows((b||a).concat(['.']))]; }     // the second frame is a hop one pixel up
// every spirit faces right; rows end where the feet meet the ground
var SPIRITS={
  CAT:steps(['g','g.......g..g','g.......gggg','.g......gygy','.g.....ggwpw','.gggggggggg','.gGgGggggg','.ggggggggw'],['.g.g....g.g','.G.G....G.G'],['..gg.....gg','..GG.....GG']),
  OWL:hops(['.b.....b','.bbbbbbb','bbTTbTTbb','bTykbkyTb','bbTTaTTbb','bBtTTTtBb','bBbtTtbBb','bBBtttBBb','.BbbbbbB','..a...a'],
           ['.b.....b','.bbbbbbb','bbTTbTTbb','bTykbkyTb','BbTTaTTbB','BBtTTTtBB','BBbtTtbBB','.BbtttbB','..bbbbb','..a...a']),
  TORTOISE:steps(['...lllll','..ldllldl','.llLlLlLl..tt','.lldLlLdlltkt','tLLLLLLLLLtt','.TTTTTTTTT'],['.tt....tt'],['..tt..tt']),
  OTTER:steps(['..........b.b','.........bbbbb','.........bbkbT','b...bbbbbbbbTk','bb.bbbbbbbbTT','.bbbbbbbbTTT','..bbbbbbbbb'],['...bb...bb','...B....B'],['..bb.....bb','..B......B']),
  STAG:steps(['.........t.t','........tt.tt','.........ttt','.........bbb','.........bkbb','........bbbbk','.T.....bbb','.bbbbbbbbb','.bbbbbbbbb','.bbTTTTbb'],['.b.b...b.b','.b.b...b.b','.B.B...B.B'],['..bb...bb','.b.b...b.b','.B..B.B..B']),
  HERON:steps(['.....nn','...nnswyyy','.....sw.a','.....s','.....s','....ss','..sssGs','.ssGGGs','sssGGGs','.nGGss'],['...y.y','...y.y','..yy.yy'],['...y.yy','...y','..yy']),
  HARE:hops(['.......t.t','.......t.t','.......tpt','.......ttt','......ttkt','......ttttp','..tttttttt','.ttttttttt','wttttttttt','.tttTTtt.t','.tt....t.t','.ttt...tt'],
            ['.......t.t','.......t.t','.......tpt','.......ttt','......ttkt','......ttttp','..tttttttt','.ttttttttt','wtttttttttt','.ttTTTt..tt','tt','t']),
  FOX:steps(['...........o.o','...........ooo','..........ookoo','.w........oooowk','ww.......ooowww','woo...ooooooww','.ooooooooooow','..oooooooooo','..ooooooooo'],['..oo.o..o.o','..B..B..B.B'],['...oo....oo','...BB....BB']),
  SPARROW:hops(['....bbb','...bbkbay','...bwwb','.BBbTTT','BBBtTTT','.BBtTT','B..TT','...y.y'],['....bbb','...bbkbay','.B.bwwb','BBBbTTT','.BBtTTT','..BtTT','...TT','...y.y']),
  DRAGON:[padRows(['...........a.a','.y..........yy','yl.........dddd','l.........jdkdll','l........jjdllly','ll...ddd.jlll..y','.lldlllldll','..llyyyylll','...yy..yyy','..l.l...l.l','..y.y...y.y']),
          padRows(['...........a.a','............yy','.y.........dddd','yl........jdkdll','l........jjdllly','l.....ddd.jlll.y','ll.ddllllll','.lllyyyylll','..yyy..yyy','...ll....ll','...yy....yy'])],
  PHOENIX:hops(['......y.y','.....ya.a','.....RRR','....RRkRyy','....RRpRa','.yaRRRRR','yaoRoaRR','.yaooaR','...RRR','...y.y'],
               ['yy....y.y','yaa..ya.a','.aoo.RRR','..aoRRkRyy','...RRRpRa','..RRRRRR','.aoRoaR','ya.ooa','...RRR','...y.y'])
};
var SPIRIT_IDS=Object.keys(SPIRITS), SPAL={}, spiritCache={};
(function(){ for(var q in SP) SPAL[q]=mix(SP[q],'#ffffff',.2); SPAL.k=mix(PAL.ink,PAL.dusk,.35); })();
// aura levels: 0 and 1 are the resting pulse, 2..5 the commit flare from fading to full
function spiritGrid(id,fr,color,lvl,pad){
  var rows=SPIRITS[id][fr?1:0], h=rows.length, w=rows[0].length, G=new Grid(w+2*pad,h+2*pad), x, y, i, cells=[];
  G.stamp(rows,SPAL,pad,pad);
  for(y=0;y<G.h;y++) for(x=0;x<G.w;x++) if(G.g(x,y)) cells.push(x,y);
  // resting: a pale rim, a ring of the tier colour, and on the pulse a sparse outer ring; flaring: the rings widen and whiten
  var hot=mix(color,'#ffffff',.85), light=mix(color,'#ffffff',.5), fl=lvl>=2?lvl-1:0, r=fl?2.4+fl*1.15:2.3;
  for(y=0;y<G.h;y++) for(x=0;x<G.w;x++){ if(G.g(x,y)) continue; var d2=1e9; for(i=0;i<cells.length;i+=2){ var q=(cells[i]-x)*(cells[i]-x)+(cells[i+1]-y)*(cells[i+1]-y); if(q<d2) d2=q; }
    var d=Math.sqrt(d2), c=null;
    if(d<=1) c=fl>=2?hot:light;
    else if(d<=r) c=fl>=3&&d<=2.3?hot:fl>=2&&d<=r-2.2?light:color;
    else if(d<=r+1.05&&(fl||lvl===1)&&!((x+y)&1)) c=color;
    if(c) G.c[y*G.w+x]=c; }
  return G;
}
Grid.prototype.svg=function(k){ var s='', x, y, n; for(y=0;y<this.h;y++) for(x=0;x<this.w;x+=n){ var c=this.c[y*this.w+x]; n=1; if(!c) continue; while(x+n<this.w&&this.c[y*this.w+x+n]===c) n++; s+='<rect x="'+x+'" y="'+y+'" width="'+n+'" height="1" fill="'+c+'"/>'; }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+this.w+' '+this.h+'" width="'+this.w*k+'" height="'+this.h*k+'" shape-rendering="crispEdges" style="image-rendering:pixelated" aria-hidden="true" focusable="false">'+s+'</svg>'; };
var SPIRIT_PAD=8, AURA='#a9c3ee';
function isSpirit(id){ return typeof id==='string'&&Object.prototype.hasOwnProperty.call(SPIRITS,id); }
// (x,y) is where the feet meet the ground. o = {color:'#rrggbb', flare:0..1, moving, frame, flip, alpha}
function drawSpirit(ctx,id,x,y,t,o){
  if(!ctx) return; o=o||{}; x=Math.round(x); y=Math.round(y);
  var ga=ctx.globalAlpha, gc=ctx.globalCompositeOperation, fs=ctx.fillStyle; if(!(ga>=0)) ga=1;
  var a=o.alpha==null?1:clamp(+o.alpha||0,0,1), ts=msMode?(+t||0)/1000:(+t||0), fr=o.moving?(o.frame==null?Math.floor(ts*6):o.frame|0)&1:0;
  if(!isSpirit(id)){ ctx.globalCompositeOperation='source-over'; drawWalker(ctx,x,y,fr,{ghost:true,moving:!!o.moving,alpha:a*.8,_again:o._again}); ctx.globalAlpha=ga; ctx.globalCompositeOperation=gc||'source-over'; return; }
  if(a<=0) return;
  if(!o._again){ spiritAt.id=frameId; spiritAt.who=id; spiritAt.x=x; spiritAt.y=y; spiritAt.t=t; spiritAt.o=o; }
  var color=hex6(o.color)||AURA, fl=clamp(+o.flare||0,0,1), lvl=fl>.02?2+Math.min(3,(fl*4)|0):(DL.reduced?1:(Math.floor(ts*2.2)&1)), flip=!!o.flip;
  var key=id+(fr?'b':'a')+(flip?'f':'n')+color+lvl, cv=spiritCache[key]||(spiritCache[key]=spiritGrid(id,fr,color,lvl,SPIRIT_PAD).canvas(flip,1));
  var w=cv.width-2*SPIRIT_PAD, h=cv.height-2*SPIRIT_PAD, x0=x-(w>>1)-SPIRIT_PAD, y0=y-h-SPIRIT_PAD;
  ctx.globalCompositeOperation='source-over'; ctx.globalAlpha=ga*a*.94;
  blitClear(ctx,cv,x0,y0);
  if(fl>.02){ var cx=x, cy=y-(h>>1), hot=mix(color,'#ffffff',.7), R=(Math.max(w,h)>>1)+4+(1-fl)*7; ctx.fillStyle=hot; ctx.globalAlpha=ga*a*Math.min(1,fl*1.4);
    for(var i=0;i<7;i++){ var an=i*.898+.4, sx=Math.round(cx+Math.cos(an)*R*1.1), sy=Math.round(cy+Math.sin(an)*R*.85-(1-fl)*3); dotClear(ctx,sx,sy,1,1); if(i%3===0&&fl>.5){ dotClear(ctx,sx-1,sy,3,1); dotClear(ctx,sx,sy-1,1,3); } } }
  ctx.globalAlpha=ga; ctx.globalCompositeOperation=gc||'source-over'; ctx.fillStyle=fs;
}
// the same spirit, standing, with a resting aura; an unknown id gives the ghost traveller
function spiritSVG(id,scale,o){ o=o||{}; if(!isSpirit(id)) return walkerSVG(null,null,scale||4,true); return spiritGrid(id,0,hex6(o.color)||AURA,1,4).svg(scale||4); }

/* ---------- public API ---------- */
function pub(list){ return list.map(function(q){ return {id:q.id,name:q.name,swatch:q.swatch}; }); }
DL.art={
  PAL:PAL, BIOMES:BIOMES, BIOME_INFO:BIOME_INFO,
  makeScene:makeScene, drawBack:drawBack, drawWalker:drawWalker, drawFront:drawFront,
  CLOAKS:pub(CLOAKS), LANTERNS:pub(LANTERNS),
  creatureSVG:creatureSVG, icon:icon,
  drawSpirit:drawSpirit, spiritSVG:spiritSVG, SPIRIT_IDS:SPIRIT_IDS,
  drawLegend:drawLegend, LEGEND_SIZE:{DRAGON:{w:LEGEND.DRAGON.w,h:LEGEND.DRAGON.h},PHOENIX:{w:LEGEND.PHOENIX.w,h:LEGEND.PHOENIX.h}},
  // additions beyond the contract
  ICON_NAMES:Object.keys(ICONS), CREATURE_IDS:Object.keys(BEASTS), walkerSVG:walkerSVG, luminance:lum
};

})(window.DL = window.DL || {});
