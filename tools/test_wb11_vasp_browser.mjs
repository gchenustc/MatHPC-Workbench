import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {readFile,mkdtemp,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {wb11StrainFixture} from './test_wb11_vasp_audits.mjs';

const edge=process.argv[2]||process.env.RDT_CHROMIUM;
const parent=process.env.RDT_CHROMIUM_PROFILE_PARENT;
const web=fileURLToPath(new URL('../web/',import.meta.url));
const browser=promisify(execFile);
const script=String.raw`
import {mountVaspSpinAudit,mountVaspStrainAudit} from '/structure/vasp-wb11-audit-view.mjs';
const fail=(label,v)=>{if(!v)throw Error(label);};
const load=await (await fetch('/fixture.json')).json();
const spin=mountVaspSpinAudit(document.body),strain=mountVaspStrainAudit(document.body);
const panel=(v)=>{document.body.append(v.panel);v.panel.querySelector('summary').click();return v.panel;};
const a=panel(spin),b=panel(strain);
const narrow=(p)=>Math.ceil(p.getBoundingClientRect().width)<=document.documentElement.clientWidth &&
    p.scrollWidth<=p.clientWidth+2;
const put=(p,i,name,data)=>{
    const node=p.querySelectorAll('input[type=file]')[i];
    const dt=new DataTransfer();dt.items.add(new File([data],name,{type:'text/plain'}));
    node.files=dt.files;node.dispatchEvent(new Event('change',{bubbles:true}));
};
const checkbox=p=>p.querySelector('input[type=checkbox]');
const button=p=>p.querySelector('button');
const pending=async (p,re)=>{
    for(let i=0;i<120;i++){
        if(re.test(p.querySelector('.vasp-wb11-result').textContent))return;
        await new Promise(r=>setTimeout(r,20));
    }
    throw Error('result: '+p.textContent);
};
const language=(lang)=>{document.documentElement.lang=lang;window.dispatchEvent(new Event('rdt-language-change'));};
try{
    fail('spin starts at Chinese labels',a.querySelector('summary').textContent==='自旋读数检查');
    put(a,0,'INCAR','LSORBIT=T\n');
    put(a,1,'OUTCAR','vasp.5.4.4.18Apr17\nISPIN=1\nLNONCOLLINEAR=T\nLSORBIT=T\n');
    put(a,2,'DOSCAR',load.dos);
    button(a).click();await pending(a,/不能比较/);
    checkbox(a).click();button(a).click();await pending(a,/通道数相符/);
    fail('no unexplained spin arrows',!a.querySelector('.vasp-wb11-result').textContent.includes('共线自旋极化（↑／↓）'));
    fail('total-only DOSCAR: projection comparison explicitly unavailable',a.textContent.includes('投影不可比较'));
    language('en');fail('retains and translates spin state',a.textContent.includes('The check makes no')&&a.textContent.includes('flags and selected file channel count agree')&&a.textContent.includes('Projection comparison unavailable'));
    const spinType=a.querySelector('select');
    put(a,0,'INCAR','LNONCOLLINEAR=T\n');
    put(a,1,'OUTCAR','vasp.5.4.4.18Apr17\nISPIN=1\nLNONCOLLINEAR=T\nLSORBIT=F\n');
    spinType.value='EIGENVAL';spinType.dispatchEvent(new Event('change',{bubbles:true}));
    put(a,2,'EIGENVAL',load.eigenval);
    checkbox(a).click();button(a).click();await pending(a,/flags and selected file channel count agree/);
    fail('noncollinear EIGENVAL keeps energy evidence but not projection comparison',a.textContent.includes('Noncollinear spinor') && a.textContent.includes('Projection comparison unavailable') && !a.textContent.includes('Identified projection components'));
    spinType.value='PROCAR';spinType.dispatchEvent(new Event('change',{bubbles:true}));
    put(a,2,'PROCAR',load.truncatedProcar);
    checkbox(a).click();button(a).click();await pending(a,/flags and selected file channel count agree/);
    fail('truncated PROCAR does not claim a verified one-table projection',a.textContent.includes('Projection comparison unavailable') && !a.textContent.includes('Identified projection components'));
    put(b,0,'WORKFLOW.txt',load.workflow);
    put(b,1,'零支.OUTCAR',load.files['01-zero']);
    put(b,2,'负支.OUTCAR',load.files['02-minus']);
    const component=b.querySelector('select');component.value='xz';
    checkbox(b).click();button(b).click();await pending(b,/Insufficient comparable evidence/);
    fail('negative case reason',b.textContent.includes('Missing branch OUTCAR'));
    put(b,3,'正支.OUTCAR',load.files['03-plus']);
    fail('stale result removed and requires renewed confirmation',!b.textContent.includes('Missing branch OUTCAR')&&button(b).disabled);
    checkbox(b).click();button(b).click();await pending(b,/Central slope: 200 GPa/);
    component.focus();language('zh-CN');
    fail('live translation preserves selection and focus',component.value==='xz'&&document.activeElement===component &&
        b.textContent.includes('中心斜率：200 GPa'));
    const metrics=[innerWidth,...[a,b].map(p=>p.clientWidth+'/'+p.scrollWidth)].join('; ');
    fail('both evidence panels fit the viewport: '+metrics,innerWidth===390&&narrow(a)&&narrow(b)&&!document.querySelector('dialog'));
    parent.document.querySelector('#receipt').textContent=metrics+'; spin conflict, verified SOC, unknown projections, missing strain, 200 GPa, zh/en and retained focus.';
    parent.document.title='WB11-VASP-AUDITS-PASS';
}catch(error){parent.document.title='WB11-VASP-AUDITS-FAIL';parent.document.querySelector('#receipt').textContent=error.stack+'\n'+document.body.innerText;}
`;
test('Edge: actual WB-11 local evidence controls, Chinese/English at 390 px, fixture files only',{skip:!edge},async()=>{
    assert.ok(parent,'Set RDT_CHROMIUM_PROFILE_PARENT to the isolated WB11 role directory');
    const profile=await mkdtemp(path.join(path.resolve(parent),'wb11-vasp-edge-'));
    const v=await wb11StrainFixture(),fixture=JSON.stringify({
        workflow:v.workflow,files:Object.fromEntries(await Promise.all(Object.entries(v.files).map(async([k,f])=>[k,await f.text()]))),
        dos:'1 1 1 0\n1 1 1 1 1\n1\nSynthetic DOSCAR\nSynthetic DOSCAR\n3 -3 3 -1 1\n-3 .1 .2\n0 .5 .6\n3 1.2 1.7\n',
        eigenval:'1 1 1 1\n1\n1\n1\nSynthetic EIGENVAL\n2 1 1\n\n0 0 0 1\n1 -1 1\n',
        truncatedProcar:'PROCAR lm decomposed\n# of k-points: 1 # of bands: 1 # of ions: 1\nk-point 1 : 0 0 0 weight = 1\nband 1 # energy -1 # occ. 1\nion s tot\n1 .4 .4\ntot .4 .4\nion s tot\n1 .2 .2\n'
    });
    const html='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
        '<title>WB11-VASP-AUDITS-PENDING</title><link rel="stylesheet" href="/structure/vasp-output.css"><body><script type="module" src="/audit.mjs"></script></body></html>';
    const srv=createServer(async(req,res)=>{
        try{
            if(req.url==='/')return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end('<!doctype html><title>WB11-VASP-AUDITS-PENDING</title><iframe width="390" height="740" src="/screen" style="border:0" title="Synthetic 390 px test viewport"></iframe><pre id="receipt"></pre>');
            if(req.url==='/screen')return res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html);
            if(req.url==='/audit.mjs')return res.writeHead(200,{'Content-Type':'text/javascript; charset=utf-8'}).end(script);
            if(req.url==='/fixture.json')return res.writeHead(200,{'Content-Type':'application/json; charset=utf-8'}).end(fixture);
            if(!/^\/structure\/[a-z0-9._-]+\.(?:mjs|css)$/i.test(req.url))return res.writeHead(404).end();
            const bytes=await readFile(path.join(web,req.url.slice(1)));
            res.writeHead(200,{'Content-Type':req.url.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8'}).end(bytes);
        }catch{res.writeHead(404).end();}
    });
    await new Promise((resolve,reject)=>{srv.once('error',reject);srv.listen(0,'127.0.0.1',resolve);});
    try{
        const {stdout}=await browser(edge,['--headless','--disable-gpu','--no-first-run','--disable-background-networking',
            '--disable-component-update','--disable-sync','--no-proxy-server','--window-size=400,790',
            "--user-data-dir="+profile,'--virtual-time-budget=18000','--dump-dom',
            'http://127.0.0.1:'+srv.address().port],{windowsHide:true,timeout:50000,maxBuffer:4*1048576});
        await writeFile(path.join(profile,'receipt.html'),stdout);
        assert.match(stdout,/<title>WB11-VASP-AUDITS-PASS<\/title>/,stdout.slice(-5500));
    }finally{srv.closeAllConnections();await new Promise(r=>srv.close(r));}
});
