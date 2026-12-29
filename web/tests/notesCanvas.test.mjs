// Run with Node >=22.6: node --experimental-strip-types --test tests/notesCanvas.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {beganAt,clone,cutStroke,displayColor,emptyDocument,endpoints,expandGroups,exportSVG,finishStroke,fit,hit,hitTop,inkElement,inkOptions,insidePolygon,lassoSelection,markBox,pagePainter,painted,paperPattern,pointsOf,removeElements,resizeElement,strokeShape,world,zoomAt} from '../src/lib/notesCanvas.ts';
import {outlinePath,pressureRadius,strokeSamples} from '../src/lib/freehand.ts';

// Node has no Path2D; the drawing tests only ask what is filled, and how.
globalThis.Path2D??=class{moveTo(){}lineTo(){}quadraticCurveTo(){}closePath(){}addPath(){}};

// Kitty's flat void colour (Q68); the canvas paper is whatever the theme's --solid-void is.
const VOID='#1b151a';

const stroke=(id='stroke')=>({id,kind:'pen',layer:'default',x:-100,y:20,w:100,h:50,color:'#344054',fill:'none',width:8,points:[[0,0,.1],[100,50,.9]]});
const rect=(id,x,y)=>({id,kind:'rect',layer:'default',x,y,w:100,h:100,color:'#344054',fill:'none',width:2});
const document=(...elements)=>({...emptyDocument(),elements});

const samples=(...rows)=>Float32Array.from(rows.flatMap(([x,y,p],i)=>[x,y,p,0,0,i*8]));
const packed=(extra={})=>inkElement({id:'packed',kind:'pen',nib:'fountain',layer:'default',color:'#e7dfef',fill:'none',width:4,...extra},[100.5,40,1],samples([0,0,.2],[-20,10,.6],[60,50,.4]),1);

test('a stroke just written is saved from its own top left, with every sample',()=>{
  const e=packed();
  assert.deepEqual([e.x,e.y,e.w,e.h],[80.5,40,80,50]);
  assert.equal(e.points,undefined);
  assert.deepEqual(pointsOf(e).map(([x,y,p])=>[x,y,Math.round(p*100)/100]),[[20,0,.2],[0,10,.6],[80,50,.4]]);
  assert.ok(JSON.stringify(e).length<300,JSON.stringify(e));
});

test('a stroke knows when it was written, and so does what is left of it, moved, stretched or cut',()=>{
  const at=1_798_438_155_263,e=packed({at});
  assert.equal(beganAt(e),at);
  assert.equal(resizeElement(e,{x:80.5,y:40,w:80,h:50},{x:0,y:0,w:160,h:25}).at,at);
  const pieces=cutStroke(e,[80.5,50,1],20);
  assert.equal(pieces.length,2);
  assert.equal(beganAt(pieces[0]),at);
  // The second piece was begun a little later than the stroke: between its second sample and its last.
  assert.ok(beganAt(pieces[1])>at+8&&beganAt(pieces[1])<at+16,`${beganAt(pieces[1])-at}`);
  assert.equal(beganAt(packed()),undefined,'a stroke from before has no time, and gets none');
});

test('packed ink is erased, picked and stretched like any other',()=>{
  const e=packed(),doc=document(e);
  assert.equal(hit(e,[120.5,68,1],3,[]),true,'the eraser misses the line');
  assert.equal(hit(e,[150,50,1],3,[]),false);
  assert.deepEqual(lassoSelection(doc,[[70,30,1],[90,30,1],[90,60,1],[70,60,1]]),['packed']);
  const wide=resizeElement(e,{x:80.5,y:40,w:80,h:50},{x:80.5,y:40,w:160,h:25});
  assert.deepEqual([wide.w,wide.h],[160,25]);
  assert.deepEqual(pointsOf(wide).map(([x,y])=>[x,y]),[[40,0],[0,5],[160,25]]);
});

test('only what changed is another thing to draw, and a connector follows what it joins',()=>{
  const a=rect('a',0,0),b=rect('b',300,0),join={...rect('join',0,0),kind:'connector',from:'a',to:'b',points:[[0,0,1],[1,1,1]]},e=packed();
  const before=painted(document(a,b,join,e)),same=painted(document(a,b,join,e)),moved=painted(document(a,{...b,y:80},join,e));
  assert.equal(before[2],same[2]);assert.equal(before[3],moved[3]);
  assert.notEqual(before[2],moved[2]);
  assert.deepEqual([moved[2].x,moved[2].y,moved[2].w,moved[2].h],[50,50,300,80]);
  assert.ok(markBox(moved[2]).w>=320,'an arrow head is cut off');
  assert.ok(markBox({...e,nib:'pencil'}).x<markBox(e).x-10,'a pencil on its side is broader than its line');
});

test('zoom and pan do not change document contents or erase world coordinates',()=>{
  const doc=document(stroke());
  const original=clone(doc);
  const view={x:350,y:-200,zoom:.5};
  const p=[-50,45,1];
  const screen=[p[0]*view.zoom+view.x,p[1]*view.zoom+view.y];
  assert.deepEqual(world(...screen,view),p);
  assert.equal(hit(doc.elements[0],world(...screen,view),4/view.zoom,doc.elements),true);
  const zoomed=zoomAt(view,...screen,4);
  assert.deepEqual(world(...screen,zoomed),p);
  assert.deepEqual(doc,original);
  assert.equal(hit(doc.elements[0],[200,300,1],1,doc.elements),false);
});

test('stroke finalization preserves pressure, reverse directions, and negative world positions',()=>{
  const input={...stroke(),x:20,y:30,points:[[0,0,.2],[-40,-70,.8],[-20,10,.6]]};
  const e=finishStroke(input);
  assert.equal(e.x,-20);assert.equal(e.y,-40);assert.equal(e.w,40);assert.equal(e.h,80);
  assert.deepEqual(e.points,[[40,70,.2],[0,0,.8],[20,80,.6]]);
  assert.equal(input.points[1][0],-40);
});

test('lasso and hit testing operate in world coordinates and respect locked/hidden layers',()=>{
  const doc=document(rect('selected',-100,-100),rect('outside',400,400));
  doc.layers.push({id:'locked',name:'Reference',visible:true,locked:true});
  doc.elements.push({...rect('locked-item',-100,-100),layer:'locked'});
  const polygon=[[-150,-150,1],[100,-150,1],[100,100,1],[-150,100,1]];
  assert.deepEqual(lassoSelection(doc,polygon),['selected']);
  assert.equal(hitTop(doc,[-50,-50,1],3)?.id,'selected');
  doc.layers[0].visible=false;
  assert.deepEqual(lassoSelection(doc,polygon),[]);
  assert.equal(hitTop(doc,[-50,-50,1],3),undefined);
});

test('group selection, resizing, and connectors survive JSON reload',()=>{
  const a={...rect('a',10,20),group:'g'};
  const b={...rect('b',210,220),group:'g'};
  const connector={...rect('join',0,0),kind:'connector',from:'a',to:'b',points:[[0,0,1],[1,1,1]]};
  const doc=document(a,b,connector);
  assert.deepEqual(expandGroups(doc,['a']),['a','b']);
  const resized=resizeElement(a,{x:10,y:20,w:300,h:300},{x:10,y:20,w:600,h:150});
  assert.deepEqual([resized.x,resized.y,resized.w,resized.h],[10,20,200,50]);
  const reloaded=JSON.parse(JSON.stringify(doc));
  assert.deepEqual(endpoints(reloaded.elements[2],reloaded.elements),[[60,70,1],[260,270,1]]);
  reloaded.elements[0].x+=100;
  assert.deepEqual(endpoints(reloaded.elements[2],reloaded.elements)[0],[160,70,1]);
  assert.deepEqual(removeElements(doc,new Set(['a'])).elements.map(e=>e.id),['b']);
});

test('fit handles empty pages, point strokes, and widely spaced drawings within zoom limits',()=>{
  assert.deepEqual(fit([],1000,800),{x:0,y:0,zoom:1});
  const fitted=fit([rect('a',-5000,-4000),rect('b',6000,7000)],1000,800);
  assert.ok(fitted.zoom>=.05&&fitted.zoom<=1);
  assert.equal(fit([rect('small',0,0)],1000,800).zoom,1,'a small drawing is not blown up');
  const point=fit([{...stroke(),w:0,h:0}],1000,800);
  assert.ok(Number.isFinite(point.x)&&Number.isFinite(point.y));
  assert.equal(zoomAt({x:0,y:0,zoom:19},0,0,10).zoom,20);
  assert.equal(zoomAt({x:0,y:0,zoom:.1},0,0,.001).zoom,.05);
});

test('undo/redo snapshots are independent JSON documents and include layers and pressure',()=>{
  const before=document(stroke());
  const after=clone(before);after.layers[0].locked=true;after.elements.push(rect('next',100,100));
  const undo=clone(before),redo=clone(after);
  assert.deepEqual(undo,before);assert.deepEqual(redo,after);
  redo.elements[0].points[0][2]=.8;
  assert.equal(before.elements[0].points[0][2],.1);
  assert.equal(after.elements[0].points[0][2],.1);
  assert.equal(clone(new Proxy(before,{})).elements[0].id,'stroke');
});

test('SVG export contains real pressure geometry and escaped text, not executable content',async()=>{
  const text={...rect('text',40,70),kind:'text',text:'<script>alert("x")</script> & recall',fontSize:20,w:800};
  const doc=document(stroke(),text);
  const svg=await exportSVG(doc,VOID);
  assert.ok(svg.startsWith('<svg '));
  assert.ok(svg.includes(`<path d="${outlinePath(strokeShape(stroke()),-100,20)}" fill="${displayColor('#344054')}"/>`),'the pressure outline is not exported');
  assert.ok(svg.includes('&lt;script&gt;'));
  assert.ok(svg.includes('&amp; recall'));
  assert.equal(svg.includes('<script>'),false);
  assert.ok(svg.includes('<tspan'));
});

test('dark ink from earlier notes stays legible on the dark paper while sticky text keeps its colour',async()=>{
  const luminance=hex=>{const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b;};
  for(const dark of ['#344054','#000000','#1d3a8a']) assert.ok(luminance(displayColor(dark))>luminance(VOID)+.3,dark);
  assert.equal(displayColor('#e7dfef'),'#e7dfef');
  assert.equal(displayColor('#fff2a8'),'#fff2a8');
  const sticky={...rect('sticky',0,0),kind:'sticky',text:'recall',fill:'#fff2a8'};
  const svg=await exportSVG(document(stroke(),sticky),VOID);
  assert.equal(svg.includes('fill="#344054"/>'),false,'dark ink is exported unreadable');
  assert.ok(svg.includes('fill="#344054">'),'sticky text keeps its dark colour on the light sticky');
});

test('a page is clean by default: no grid or dots unless the user picks a paper pattern',()=>{
  assert.equal(paperPattern(emptyDocument()),'blank');
  assert.equal(paperPattern({...emptyDocument(),grid:true}),'blank','the legacy grid flag still draws dots');
  for(const pattern of ['lined','grid','dotted','cornell']) assert.equal(paperPattern({...emptyDocument(),background:pattern}),pattern);
});

test('the canvas and its exports are painted in the theme void colour, flat and nothing else',async()=>{
  const calls=[];
  const ctx=new Proxy({},{get:(target,key)=>key in target?target[key]:(...args)=>calls.push([key,target.fillStyle,...args]),set:(target,key,value)=>{target[key]=value;return true;}});
  pagePainter({...emptyDocument(),grid:true},new Map(),'#f5e8ee',VOID).ground(ctx,{x:0,y:0,zoom:1},400,300);
  assert.deepEqual(calls,[['fillRect',VOID,0,0,400,300]]);
  const svg=await exportSVG(document(stroke()),VOID);
  assert.ok(svg.includes(`fill="${VOID}"`),'the export background is not the theme void');
});

// Ink: smoothed variable-width strokes (perfect-freehand style), shared by the canvas and SVG export.
const pen=(points,extra={})=>({id:'ink',kind:'pen',layer:'default',x:0,y:0,w:0,h:0,color:'#e7dfef',fill:'none',width:6,points,...extra});
const line=(n,step,pressure)=>Array.from({length:n},(_,i)=>[i*step,0,typeof pressure==='function'?pressure(i/(n-1)):pressure]);
const middle=(samples)=>samples[Math.floor(samples.length/2)].r;
const recorder=()=>{
  const calls=[];
  const ctx=new Proxy({},{get:(target,key)=>key in target?target[key]:(...args)=>calls.push([key,target.globalAlpha??1,...args]),set:(target,key,value)=>{target[key]=value;return true;}});
  return {calls,ctx};
};

test('a pen stroke is one closed, smooth outline around its line, traced with curves',()=>{
  const points=Array.from({length:60},(_,i)=>[i*4,Math.sin(i/6)*30,.3+.5*Math.sin(i/20)]);
  const e=pen(points);
  const shape=strokeShape(e);
  assert.ok(shape.length>points.length*2-2,'the outline does not run down both sides');
  const path=outlinePath(shape);
  assert.match(path,/^M[\d.\- ]+(Q[\d.\- ]+)+Z$/,'the outline is not one closed run of quadratic curves');
  assert.equal(path.match(/Q/g).length,shape.length);
  for(const p of points.slice(3,-3)) assert.ok(insidePolygon(p,shape),`centre ${p} is outside the outline`);
  const {calls,ctx}=recorder();
  pagePainter(document(e),new Map(),'#f5e8ee',VOID).draw(ctx,e,1);
  const names=calls.map(([name])=>name);
  assert.equal(names.filter(name=>name==='fill').length,1,'one stroke is not one fill');
  assert.equal(names.includes('stroke'),false,'a stroke at its own size is more than its outline');
});

test('far out a line is drawn a pixel wide through its middle, so it never falls into dots',()=>{
  for(const e of [pen(line(30,4,.4)),packed()]) for(const zoom of [.05,.24,.6]){
    const widths=[],{ctx}=recorder();
    const seen=new Proxy(ctx,{get:(target,key)=>key==='stroke'?()=>widths.push(target.lineWidth*zoom):target[key],set:(target,key,value)=>{target[key]=value;return true;}});
    pagePainter(document(e),new Map(),'#f5e8ee',VOID).draw(seen,e,zoom);
    assert.equal(widths.length,1,`nothing holds the line together at ${zoom}`);
    assert.ok(widths[0]>=.99,`the line is ${widths[0]} px wide at ${zoom}`);
  }
});

test('harder pressure draws a wider line and both ends taper to a point',()=>{
  const light=strokeSamples(line(40,3,.2),inkOptions(pen([])));
  const heavy=strokeSamples(line(40,3,.9),inkOptions(pen([])));
  assert.ok(middle(heavy)>middle(light)*1.5,`heavy ${middle(heavy)} is not wider than light ${middle(light)}`);
  const samples=strokeSamples(line(40,3,.6),inkOptions(pen([])));
  assert.ok(samples[0].r<middle(samples)*.4,'the start does not taper');
  assert.ok(samples.at(-1).r<middle(samples)*.4,'the end does not taper');
  const live=strokeSamples(line(40,3,.6),{...inkOptions(pen([])),finished:false});
  assert.ok(live.at(-1).r>middle(live)*.8,'a live stroke tapers under the pen before it lifts');
});

test('a tap draws a round dot sized by its pressure',()=>{
  const dot=strokeShape(pen([[0,0,.8]]));
  assert.ok(dot.length>=12);
  const radii=dot.map(([x,y])=>Math.hypot(x,y));
  assert.ok(Math.min(...radii)>1 && Math.max(...radii)-Math.min(...radii)<1e-6,'the tap is not a round dot');
  assert.ok(Math.min(...strokeShape(pen([[0,0,1]])).map(([x,y])=>Math.hypot(x,y)))>Math.min(...strokeShape(pen([[0,0,.1]])).map(([x,y])=>Math.hypot(x,y))));
  // A dot that slid a pixel or two (the i's dot) keeps its body instead of tapering away.
  const tick=strokeSamples([[0,0,.6],[1.5,1,.62]],inkOptions(pen([]))).map(s=>s.r);
  assert.ok(Math.min(...tick)>pressureRadius(6,.6,.6)*.7,`the dot tapered to ${Math.min(...tick)}`);
  const {calls,ctx}=recorder(),tap=pen([[10,10,.5]]);
  pagePainter(document(tap),new Map(),'#f5e8ee',VOID).draw(ctx,tap,1);
  assert.equal(calls.filter(([name])=>name==='fill').length,1,'the dot is not filled');
});

test('a mouse (constant pressure) gets its width from speed: slow is wider than fast',()=>{
  const slow=Array.from({length:80},(_,i)=>[i*.8,0,.5]);
  const fast=Array.from({length:12},(_,i)=>[64+(i+1)*24,0,.5]);
  const samples=strokeSamples([...slow,...fast],{...inkOptions(pen([])),taper:0});
  const at=(from,to)=>{const picked=samples.filter(s=>s.x>=from&&s.x<=to);return picked.reduce((sum,s)=>sum+s.r,0)/picked.length;};
  assert.ok(at(30,60)>at(200,330)*1.3,`slow ${at(30,60)} vs fast ${at(200,330)}`);
  const radii=samples.map(s=>s.r);
  assert.ok(Math.max(...radii)-Math.min(...radii)>.5,'mouse ink is still one flat width');
});

test('a highlighter is flat: one uniform width, translucent, filled once so it never darkens itself',()=>{
  const points=Array.from({length:50},(_,i)=>[i*3,Math.sin(i/4)*20,.1+.8*(i%7)/7]);
  const marker=pen(points,{kind:'highlighter',width:16});
  const radii=strokeSamples(points,inkOptions(marker)).map(s=>s.r);
  assert.ok(Math.max(...radii)-Math.min(...radii)<1e-9,'the highlighter width varies');
  assert.equal(radii[0],8);
  const {calls,ctx}=recorder();
  pagePainter(document(marker),new Map(),'#f5e8ee',VOID).draw(ctx,marker,1);
  const fills=calls.filter(([name])=>name==='fill');
  assert.equal(fills.length,1,'the highlighter overlaps itself');
  assert.ok(fills[0][1]<.6,'the highlighter is opaque');
});

test('SVG export fills the same smooth outline the canvas draws',async()=>{
  const e={...pen(line(30,4,t=>.2+.7*t)),x:15,y:-8};
  const svg=await exportSVG(document(e),VOID);
  assert.ok(svg.includes(`d="${outlinePath(strokeShape(e),e.x,e.y)}"`),'the export does not match the canvas outline');
  assert.equal(/<path d="M [\d.-]+ [\d.-]+ L/.test(svg),false,'the export still draws straight segments');
});

test('the dotted paper is an infinite dot grid that pans and scales with the view and fades when zoomed far out',()=>{
  const dots=(view)=>{const {calls,ctx}=recorder();pagePainter({...emptyDocument(),background:'dotted'},new Map(),'#f5e8ee',VOID).ground(ctx,view,400,300);return calls.filter(([name])=>name==='arc');};
  const near=dots({x:10,y:5,zoom:1});
  assert.ok(near.length>150,'no dot grid at 100%');
  assert.deepEqual(near[0].slice(2,4),[10,5],'the grid does not pan with the view');
  assert.equal(near[1][3]-near[0][3],25);
  const twice=dots({x:0,y:0,zoom:2});
  assert.equal(twice[1][3]-twice[0][3],50,'the grid does not scale with zoom');
  const far=dots({x:0,y:0,zoom:.3});
  assert.ok(far.length<near.length*1.5,'zoomed out the grid turns to noise');
  assert.deepEqual(dots({x:0,y:0,zoom:.08}),[],'the grid still shows when zoomed far out');
});

test('on a light theme pale ink from a dark page turns dark, while a vivid highlighter keeps its colour',async()=>{
  const PAPER='#ebeae5';
  const luminance=hex=>{const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255).map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*b;};
  for(const pale of ['#e7dfef','#ffffff','#fff2a8']) assert.ok(luminance(displayColor(pale,PAPER))<luminance(PAPER)-.4,pale);
  assert.equal(displayColor('#344054',PAPER),'#344054','dark ink already reads on light paper');
  const marker=pen([[0,0,.5],[40,0,.5]],{kind:'highlighter',color:'#fff2a8',width:16});
  const svg=await exportSVG(document(pen([[0,0,.5],[40,10,.5]]),marker),PAPER);
  assert.ok(svg.includes(`fill="${displayColor('#e7dfef',PAPER)}"/>`),'pale ink is exported unreadable on light paper');
  assert.ok(svg.includes('fill="#fff2a8" fill-opacity'),'the highlighter changed colour');
  const pale=await exportSVG(document({...marker,color:'#ffffff'}),PAPER);
  assert.equal(pale.includes('fill="#ffffff" fill-opacity'),false,'a white highlighter vanishes on light paper');
});

test('a fast stroke with few samples (no coalesced events, as on WebKitGTK) is drawn as a curve, not a polyline',()=>{
  // Eight samples around a circle of radius 100: a polyline would cut each arc along its chord.
  const ring=Array.from({length:9},(_,i)=>{const a=i/8*Math.PI*1.5;return [Math.cos(a)*100,Math.sin(a)*100,.5];});
  const samples=strokeSamples(ring,{...inkOptions(pen([])),streamline:0});
  assert.ok(samples.length>ring.length*8,'the gaps between samples were not filled in');
  const between=samples.filter(s=>s.d>40&&s.d<220);
  const radii=between.map(s=>Math.hypot(s.x,s.y));
  assert.ok(Math.min(...radii)>97,`the line cuts inside the circle (${Math.min(...radii).toFixed(1)}): straight chords`);
});
