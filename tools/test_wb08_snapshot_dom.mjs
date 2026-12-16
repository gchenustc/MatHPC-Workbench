import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const executablePath=process.env.WB08_CHROMIUM;
const require=createRequire(import.meta.url);
const web=fileURLToPath(new URL('../web/',import.meta.url));
async function open(t){
    const {chromium}=require('playwright');
    const browser=await chromium.launch({headless:true,executablePath});
    t.after(()=>browser.close());
    const page=await browser.newPage({viewport:{width:390,height:808}});
    const errors=[];
    page.setDefaultTimeout(4500);
    page.on('pageerror',e=>errors.push(e.message));
    const head=fs.readFileSync(path.join(web,'index.html'),'utf8').split('<script src="interface/symbols.js">')[0];
    await page.route('**/*',route=>{
        const url=new URL(route.request().url());
        if(url.origin!=='http://preview.invalid'){errors.push('unexpected request origin');return route.abort();}
        if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:head+'<body><main></main></body></html>'});
        const file=path.resolve(web,'.'+url.pathname);
        if(!file.startsWith(web)||!/\.(?:css|m?js|woff2)$/.test(file)||!fs.existsSync(file))return route.abort();
        return route.fulfill({contentType:file.endsWith('.css')?'text/css':file.endsWith('.woff2')?'font/woff2':'text/javascript',body:fs.readFileSync(file)});
    });
    await page.goto('http://preview.invalid/');
    const q=key=>page.locator('[data-rs=ig-'+key+']');
    const awaitState=state=>page.locator('[data-rs=ig-snapshot][data-state='+state+']').waitFor({state:'attached'});
    const locale=language=>page.evaluate(lang=>{
        document.documentElement.lang=lang;
        window.dispatchEvent(new Event('rdt-language-change'));
    },language);
    const bounds=async()=>{
        const b=await q('snapshot').evaluate(n=>{
            const r=n.getBoundingClientRect();return {left:r.left,right:r.right,viewport:innerWidth,content:n.scrollWidth,client:n.clientWidth};
        });
        assert.ok(b.left>=0&&b.right<=b.viewport+1&&b.content<=b.client+1,JSON.stringify(b));
    };
    return {page,q,awaitState,locale,bounds,errors};
}
const skip=executablePath?false:'Set WB08_CHROMIUM to a compatible Chromium executable; Playwright is a test-only driver';
const f=(name,text)=>({name,text});

test('WB08 component: F07 A/B, F08 filter/find, B04 locale and keyboard boundaries',{skip},async t=>{
    const {page,q,awaitState,locale,bounds,errors}=await open(t);
    await page.evaluate(async()=>{
        const {mountInputSnapshot}=await import('/structure/input-guide.mjs');
        const parent=document.createElement('section');
        parent.style.cssText='position:fixed;left:8px;top:10px;width:300px';
        document.body.append(parent);
        window.owner=new AbortController();
        window.work=mountInputSnapshot({parent,engine:'cp2k',signal:owner.signal});
        window.delegated=0;
        for(const e of ['click','input','change'])parent.addEventListener(e,()=>delegated++);
    });
    const source=Array.from({length:75},(_,i)=>'old-'+i+'\n').join('');
    const generated=Array.from({length:75},(_,i)=>([1,70].includes(i)?'<i>find[+]</i> ':'new ') +i+'\n').join('');
    const a=[f('many',source),f('old','former\n'),f('kept','keep\n'),f('oversize','old')];
    const b=[f('many','B marker\n'),f('kept','keep\n')];
    const c=[f('many',generated),f('new','created\n'),f('kept','keep\n'),f('oversize','x'.repeat(65537))];
    const set=values=>page.evaluate(input=>work.update(input),values);
    const select=async(kind,names)=>{
        await q('diff-filter').selectOption(kind);
        assert.deepEqual(await q('diff-file').locator('option').evaluateAll(nodes=>nodes.map(n=>n.value)),names);
    };
    const fingerprint=()=>q('diff').locator('[data-match=true] code mark').textContent();
    await set(a);await awaitState('ready');await q('pin').focus();await q('pin').press('Space');await awaitState('pinned');
    assert.equal(await q('slot-a').getAttribute('data-pinned'),'true');
    assert.ok(await q('compare').evaluate(x=>x===document.activeElement));
    await set(b);await q('slot-b').click();await awaitState('ready');await q('pin').click();
    assert.equal(await q('slot-b').getAttribute('data-pinned'),'true');
    await set(c);await q('compare').click();await awaitState('changed');
    assert.ok((await q('diff').innerText()).includes('B marker'));
    await q('slot-a').click();await awaitState('pinned');assert.equal(await q('diff').innerText(),'');
    await q('compare').click();await awaitState('changed');
    assert.ok((await q('diff').innerText()).includes('old-0'));await bounds();
    assert.match(await q('pin').innerText(),/固定/);

    await q('diff-next').focus();await q('diff-next').press('Enter');
    assert.equal(await q('diff-page').textContent(),'61–120 / 150');
    await locale('en');
    assert.equal(await q('diff-page').textContent(),'61–120 / 150');
    assert.match(await q('pin').innerText(),/Pin snapshot/);
    await q('diff-next').press('Enter');
    assert.equal(await q('diff-page').textContent(),'121–150 / 150');
    assert.ok(await q('diff-prev').evaluate(x=>x===document.activeElement));
    await q('diff-prev').press('Enter');await q('diff-prev').press('Enter');
    assert.ok(await q('diff-next').evaluate(x=>x===document.activeElement));

    await select('added',['new']);await select('removed',['old']);await select('same',['kept']);
    assert.match(await q('diff-summary').innerText(),/Identical/);
    await select('changed',['many','oversize']);await q('diff-file').selectOption('oversize');
    assert.match(await q('diff-summary').innerText(),/search unavailable/);
    assert.ok(await q('diff-query').isDisabled());assert.equal(await q('diff').locator('code').count(),0);
    await q('diff-file').selectOption('many');await q('diff-query').fill('find[+]');
    assert.equal(await q('diff-match-status').innerText(),'Matching line 1 / 2');
    assert.equal(await fingerprint(),'find[+]');
    assert.equal(await q('diff').locator('code i').count(),0);
    assert.equal(await q('diff-page').textContent(),'61–120 / 150');
    await q('diff-query').press('Enter');assert.equal(await q('diff-page').textContent(),'121–150 / 150');
    await q('diff-query').press('Shift+Enter');assert.equal(await q('diff-page').textContent(),'61–120 / 150');
    await locale('zh-CN');assert.match(await q('diff-match-status').innerText(),/匹配行 1 \/ 2/);await bounds();
    await q('diff-query').fill('(.*)+$');assert.match(await q('diff-match-status').innerText(),/未找到/);
    await q('diff-match-clear').click();assert.equal(await q('diff-query').inputValue(),'');
    assert.equal(await q('diff').locator('mark').count(),0);
    assert.ok(await q('diff-query').evaluate(x=>x===document.activeElement));

    await q('diff-file').selectOption('oversize');
    // A host may invalidate in its language handler. Never display old rows
    // while invalid, or restore them against newly generated different text.
    await page.evaluate(()=>window.addEventListener('rdt-language-change',()=>work.update(null),{once:true}));
    await locale('en');await awaitState('stale');assert.ok(await q('compare').isDisabled());
    assert.equal(await q('diff').locator('code').count(),0);
    await set([f('many','new generation\n'),f('kept','keep\n'),f('oversize','different')]);await awaitState('pinned');
    assert.equal(await q('diff').locator('code').count(),0);
    await q('compare').click();assert.equal(await q('diff-file').inputValue(),'oversize');
    assert.match(await q('diff').innerText(),/different/);
    await locale('zh-CN');
    await set(null);await awaitState('stale');
    await set([f('huge','x'.repeat(2_000_001))]);await awaitState('over-limit');
    assert.ok(await q('compare').isDisabled());assert.equal(await q('slot-b').getAttribute('data-pinned'),'true');
    await set([f('many',generated),f('kept','keep\n'),f('oversize','x')]);await q('compare').click();
    await select('added',[]);assert.match(await q('diff-summary').innerText(),/没有符合/);
    await q('clear').click();await awaitState('ready');assert.equal(await q('diff-filter').inputValue(),'all');
    assert.equal(await q('slot-b').getAttribute('data-pinned'),'true');
    await q('slot-b').click();await awaitState('pinned');await q('compare').click();
    assert.ok((await q('diff').innerText()).includes('B marker'));
    assert.equal(await page.evaluate(()=>delegated),0);
    await page.evaluate(()=>{owner.abort();work.update([{name:'x',text:'x'}]);});
    assert.equal(await q('snapshot').count(),0);
    assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0]);
    assert.deepEqual(errors,[]);
});

for(const engine of ['cp2k','vasp','lammps'])test('WB08 390px real '+engine+' editor, bilingual/independent slots/invalidations',{skip},async t=>{
    const {page,q,awaitState,locale,bounds,errors}=await open(t);
    await page.evaluate(async engine=>{
        document.documentElement.lang='zh-CN';
        const frame={cell:[[10,0,0],[0,10,0],[0,0,10]],pbc:[true,true,true],units:'angstrom',
            atoms:[{id:1,element:'Si',mass:28.085,position:[1,1,1]},{id:2,element:'Si',mass:28.085,position:[2,2,2]}]};
        const api={archive:()=>{throw Error('archive unexpected');}};
        const args={frame,api,parent:document.body,doc:document,sourceName:'Si',source:'Si',constraintBasis:'lattice',basis:'lattice',precision:6};
        if(engine==='cp2k')(await import('/structure/cp2k-builder-view.mjs')).openCp2kBuilder(args);
        if(engine==='vasp')(await import('/structure/vasp-project-view.mjs')).showVaspProject(args);
        if(engine==='lammps')(await import('/structure/lammps-project-view.mjs')).showLammpsProject(args);
        window.wbField=engine==='cp2k'?[...document.querySelectorAll('.cp2k-builder label')]
            .find(node=>node.firstElementChild.textContent==='CUTOFF（Ry）')?.control:
            document.querySelector(engine==='vasp'?'[data-rs=vg-encut]':'[data-rs=lg-epsilon]');
    },engine);
    const set=value=>page.evaluate(v=>{wbField.value=v;wbField.dispatchEvent(new Event('input',{bubbles:true}));},value);
    const one=engine==='lammps'?'0.237':'736',two=engine==='lammps'?'0.567':'846';
    await awaitState('ready');await bounds();await q('pin').click();
    await set(one);await awaitState('pinned');await q('slot-b').click();await q('pin').click();
    await set('-1');await awaitState('stale');assert.ok(await q('compare').isDisabled());
    assert.equal(await q('diff').locator('code').count(),0);
    await set(two);await awaitState('pinned');await q('compare').click();await awaitState('changed');
    assert.ok(await q('diff').getByText(one,{exact:false}).count()>0);
    await q('diff-query').fill(two);
    assert.equal(await q('diff').locator('mark').textContent(),two);
    await locale('en');await awaitState('changed');
    assert.match(await q('diff-match-status').innerText(),/Matching line/);
    assert.equal(await q('diff-query').inputValue(),two);
    await q('diff').scrollIntoViewIfNeeded();
    assert.ok(await q('diff').evaluate(n=>{
        const r=n.getBoundingClientRect();return n.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    }));
    await bounds();
    await q('slot-a').click();await q('compare').click();await awaitState('changed');
    assert.equal(await q('diff').getByText(one,{exact:false}).count(),0);
    await q('clear').click();await awaitState('ready');
    assert.equal(await q('slot-b').getAttribute('data-pinned'),'true');
    await page.evaluate(()=>document.querySelector('dialog[open]').close());
    await q('snapshot').waitFor({state:'detached'});
    assert.deepEqual(errors,[]);
});
