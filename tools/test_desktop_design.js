const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const web=file=>path.join(__dirname,'..','web',file);
const source=file=>fs.readFileSync(web(file),'utf8');
const bytes=file=>fs.readFileSync(web(file));

function symbols(){
    const window={},head=[];
    const document={head:{append:n=>head.push(n)},createElement:tag=>({tag})};
    vm.runInNewContext(source('interface/symbols.js'),{window,document});
    return {...window.rdtSymbols,css:head.find(n=>n.tag==='style').textContent};
}

test('the desktop and scientific action icons resolve locally, with text fallbacks for unknown keys',async()=>{
    const {names,glyph,css,logo}=symbols();
    assert.ok(names.length>=70);
    assert.equal(new Set(names).size,names.length);
    assert.match(decodeURIComponent(logo),/^data:image\/svg\+xml,<svg/);
    assert.doesNotMatch(css,/https:\/\//);
    assert.equal(glyph('invalid" action'),'');
    assert.equal(glyph('constructor'),'');
    for (const name of names){
        assert.ok(glyph(name).includes('data-glyph="'+name+'"'));
        assert.ok(css.includes('[data-glyph="'+name+'"]{--rdt-glyph:url("data:image/svg+xml,'));
    }
    for(const file of ['index.html','interface/preferences.js','interface/shell.js','structure/local-workspace.mjs']){
        for (const [,key] of source(file).matchAll(/(?:data-glyph=["']|glyph\(['"])(\w+)["']/g))assert.ok(names.includes(key),file+' / '+key);
    }
    const {actionIcon}=await import('../web/structure/analysis-ui.mjs');
    for(const key of ['open-frame','多算例汇总','导出 .inp','save-figure','scan','plot','close','review']){
        const control={textContent:'source',dataset:{}};
        assert.equal(actionIcon(control,key),control);
        assert.equal(control.textContent,'source');assert.ok(names.includes(control.dataset.glyph),key);
    }
    assert.equal(actionIcon({dataset:{}},'my file.xyz').dataset.glyph,undefined);
});

test('Windows app, tray and shortcut share the same pixel sizes and embedded PNG frames',()=>{
    const ico=bytes('interface/mathpc.ico'),dims=[16,20,24,32,40,48,64,96,128,256];
    assert.equal(ico.readUInt32LE(0),65536);
    assert.equal(ico.readUInt16LE(4),dims.length);
    let offset=6+16*dims.length;
    dims.forEach((size,i)=>{
        const at=6+i*16;
        assert.equal(ico[at]||256,size);
        assert.equal(ico[at+1]||256,size);
        assert.equal(ico.readUInt16LE(at+6),32);
        assert.equal(ico.readUInt32LE(at+12),offset);
        const length=ico.readUInt32LE(at+8),png=ico.subarray(offset,offset+length);
        assert.equal(png.readUInt32BE(0),0x89504e47);
        assert.equal(png.readUInt32BE(16),size);assert.equal(png.readUInt32BE(20),size);
        if(i===0)assert.deepEqual(png,bytes('interface/tray.png'));
        if(size===256)assert.deepEqual(png,bytes('interface/mathpc.png'));
        offset+=length;
    });
    assert.equal(ico.length,offset);
});

test('English renders whole dynamic descriptors before numeric metric fallback',async()=>{
    const window={addEventListener(){}};
    const catalog=JSON.parse(source('i18n/en.json'));
    const fetch=async url=>{assert.equal(url,'/i18n/en.json');return {ok:true,json:async()=>catalog};};
    vm.runInNewContext(source('i18n/locale.js'),{window,fetch});
    const tr=await window.rdtLocale.englishLookup();
    for(const [zh,en] of [
        ['每节点 16 核 · 共 32 核','16 cores per node · 32 cores total'],
        ['第 2 段','Segment 2'],['常见间隔 10 步','Typical step interval 10'],
        ['第 1 / 1 帧 · 4 个原子 · Å','Frame 1 / 1 · 4 atoms · Å'],
        ['32 分 0 秒','32m 0s'],
        ['最新第 156 步','Latest step 156'],['第 5 步为时间零点','Time zero at step 5'],
        ['已记录收敛 · 2 次','Convergence recorded · 2 iterations'],
        ['34 B · 已读取 0 B—34 B · 11/15 06:13 更新','34 B · Loaded 0 B–34 B · Updated 11/15 06:13'],
        ['其余 5 个文件','Show remaining files (5)'],
        ['费米能 -1.0243 eV','Fermi energy -1.0243 eV'],
        ['EIGENVAL · Ω · H₂O','EIGENVAL · Ω · H₂O'],
        ['#0 · step_125/能量.dat','#0 · step_125/能量.dat']
    ])assert.equal(tr(zh),en,zh);
    for(const translation of [...Object.values(catalog.strings),...catalog.templates.map(pair=>pair[1])]){
        assert.doesNotMatch(translation,/%s|\.{12,}|Cut the noodles|overcalculation|Clitori-/i);
    }
});

test('widening a plot preserves content and honors modal and composition Escape',async()=>{
    const {plotWidthControl}=await import('../web/structure/analysis-ui.mjs');
    const states=new Set(),attributes={},root={content:{step:23},classList:{
        toggle:(name,on)=>on?states.add(name):states.delete(name),contains:key=>states.has(key)
    },ownerDocument:{createElement:()=>({dataset:{},setAttribute:(k,v)=>attributes[k]=v,focus(){this.focused=true;}})},
    addEventListener(type,fn){this[type]=fn;}};
    const control=plotWidthControl(root,{append:b=>{root.button=b;}},(_,en)=>en);
    assert.equal(control,root.button);assert.equal(attributes['aria-pressed'],'false');
    const initial=root.content;
    control.onclick();
    assert.ok(states.has('rdt-plot-wide'));assert.equal(control.textContent,'Show sidebar');
    const esc={key:'Escape',preventDefault(){this.defaultPrevented=true;},target:{closest:()=>null}};
    root.keydown({...esc,target:{closest:()=>true}});
    root.keydown({...esc,isComposing:true});
    root.keydown({...esc,defaultPrevented:true});
    assert.ok(states.has('rdt-plot-wide'));
    root.keydown(esc);
    assert.equal(control.textContent,'Widen plot');assert.equal(attributes['aria-pressed'],'false');
    assert.ok(esc.defaultPrevented && control.focused);assert.equal(root.content,initial);
});

test('narrow plots distinguish small energy differences at a large offset, including fractional display scales',async t=>{
    const {paintOutcarPlot}=await import('../web/structure/vasp-output-plot.mjs');
    const {devicePixelRatio,getComputedStyle}=globalThis;
    t.after(()=>{
        for(const [k,v] of Object.entries({devicePixelRatio,getComputedStyle})){
            if (v===undefined)delete globalThis[k];else globalThis[k]=v;
        }
    });
    globalThis.devicePixelRatio=1.5;
    globalThis.getComputedStyle=()=>({getPropertyValue:()=>''});
    const calls=[];
    const context=new Proxy({
        measureText:s=>({width:7*s.length}),
        fillText(s,x,y,limit){calls.push([s,x,y,limit,this.textAlign]);}
    },{get:(target,key)=>target[key]??(()=>{})});
    const canvas={clientWidth:361,clientHeight:251,getContext:()=>context};
    const rows=Array.from({length:12},(_,i)=>({step:80000001+i,value:-123456.789023+i*.00000031}));
    const layout=paintOutcarPlot(canvas,{rows,active:80000001,axis:{label:'Time',value:r=>r.step},
        curves:[{color:'blue',value:r=>r.value}]});
    assert.equal(canvas.width,542);assert.equal(canvas.height,377);
    const labels=calls.filter(c=>c[4]==='right').map(c=>c[0]);
    assert.equal(labels.length,5);assert.equal(new Set(labels).size,5);
    assert.ok(labels.every(s=>Math.abs(Number(s)+123456.789023)<.00001));
    assert.equal(layout.xmin,rows[0].step);assert.equal(layout.xmax,rows.at(-1).step);
    assert.ok(calls.every(([,x,y,limit])=>x>=0 && y>=0 && x<361 && y<251 && limit>0));
});

test('comparison keeps source lines, handles mixed endings and observes the existing work limit',()=>{
    const window={};
    vm.runInNewContext(source('interface/reader.js'),{window});
    const {diffLines}=window.rdtReader;
    const from='A\r\nB\nC\rD\n',to='A\nB2\nC\nD\n<script>test</script>\n';
    const rows=diffLines(from,to);
    assert.deepEqual(Array.from(rows,r=>r.mark),[' ','-','+',' ',' ','+',' ']);
    assert.equal(rows.filter(r=>r.old).map(r=>r.text).join('\n'),from.replace(/\r\n?/g,'\n'));
    assert.equal(rows.filter(r=>r.now).map(r=>r.text).join('\n'),to);
    assert.equal(diffLines('x\n'.repeat(500),'x'),null);
    assert.equal(diffLines('x\n'.repeat(450),'y\n'.repeat(450)),null);
});

test('quick plots keep gaps and resolve repeated X positions by the clicked Y value',async()=>{
    const {readerRows,nearestSample}=await import('../web/structure/reader-charts.mjs');
    const data=[[1,0],[2,null],[3,10],[3,-5],[4,-3]];
    const bounds={xmin:1,xmax:4,ymin:-5,ymax:10,left:50,top:10,w:300,h:150};
    assert.deepEqual(readerRows(data,0,0,1),data);
    assert.deepEqual(readerRows(data,0,4,2),data.slice(-2));
    assert.equal(nearestSample(data,0,1,bounds,250,10),2);
    assert.equal(nearestSample(data,0,1,bounds,250,160),3);
    assert.notEqual(nearestSample(data,0,1,bounds,150,110),1);
    assert.equal(nearestSample([[7,null]],0,1,bounds,150,110),-1);
});
