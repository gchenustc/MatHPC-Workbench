import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtemp,readFile} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const web=fileURLToPath(new URL('../web/',import.meta.url));
const bin=process.env.RDT_WB11_CP2K_EDGE,scratch=process.env.RDT_WB11_CP2K_PROFILE_PARENT;
const shell='<html lang="en"><meta charset="utf-8"><link rel="stylesheet" href="/structure/cp2k-builder.css"><link rel="stylesheet" href="/structure/vasp-output.css"><link rel="stylesheet" href="/structure/analysis-layout.css"><main id="host"></main>';
async function until(fn) {
  for(let i=0;i<120;i++){try{const value=await fn();if(value)return value;}catch{} await wait(100);}
  throw Error('Timed out waiting for CP2K fixture UI');
}

test('Edge: isolated CP2K builder and grouped LDOS review in both languages at 390px',
  {skip:bin&&scratch?false:'requires isolated Windows Edge profile root',timeout:90000},async()=>{
    const profile=await mkdtemp(resolve(scratch,'edge-wb11-'));
    const server=createServer(async(req,res)=>{
      try{
        if(req.url==='/'){res.setHeader('Content-Type','text/html;charset=utf-8').end(shell);return;}
        const name=resolve(web,'.'+new URL(req.url,'http://127.0.0.1').pathname);
        if(!name.startsWith(web.endsWith(sep)?web:web+sep)){res.writeHead(404).end();return;}
        res.setHeader('Content-Type',name.endsWith('.css')?'text/css':name.endsWith('.json')?'application/json':'text/javascript');
        res.end(await readFile(name));
      }catch{res.writeHead(404).end();}
    });
    await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
    const endpoint='http://127.0.0.1:'+server.address().port;
    const edge=spawn(bin,['--headless=new','--no-first-run','--disable-background-networking','--enable-unsafe-swiftshader',
      '--remote-debugging-port=0','--user-data-dir='+profile,endpoint],{windowsHide:true,stdio:'ignore'});
    let socket,browserSocket,sawError;
    edge.on('error',err=>{sawError=err;});
    function command(ws){
      let seq=0,pending=new Map();
      ws.addEventListener('message',event=>{
        const message=JSON.parse(event.data), job=pending.get(message.id);
        if(job){pending.delete(message.id);if(message.error)job.reject(new Error(message.error.message));else job.resolve(message.result);}
      });
      return (method,params={})=>new Promise((resolve,reject)=>{pending.set(++seq,{resolve,reject});ws.send(JSON.stringify({id:seq,method,params}));});
    }
    try{
      const port=(await until(()=>readFile(resolve(profile,'DevToolsActivePort'),'utf8'))).split(/\s+/)[0];
      const cdp='http://127.0.0.1:'+port;
      const page=await until(async()=> (await (await fetch(cdp+'/json/list')).json()).find(item=>item.type==='page' && item.url===endpoint+'/'));
      socket=new WebSocket(page.webSocketDebuggerUrl);await new Promise(ok=>socket.addEventListener('open',ok,{once:true}));
      const send=command(socket), ev=async(expression)=>{
        const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
        if(result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
        return result.result.value;
      };
      await send('Emulation.setDeviceMetricsOverride',{width:390,height:740,deviceScaleFactor:1,mobile:false});
      await send('Emulation.setFocusEmulationEnabled',{enabled:true});
      // DevTools can announce the target URL before the initial about:blank has committed.
      await until(()=>ev('location.href==='+JSON.stringify(endpoint+'/')+' && document.readyState==="complete" && !!document.getElementById("host")'));
      const start=async()=>{
        const {openCp2kBuilder}=await import('/structure/cp2k-builder-view.mjs');
        const documentHost=document.querySelector('#host');
        window.pickedPositions=[2,0];
        openCp2kBuilder({parent:documentHost,sourceName:'water',frame:{units:'angstrom',atoms:[
          {id:37,element:'O',position:[0,0,0]},{id:9,element:'H',position:[.757,.586,0]},
          {id:99,element:'H',position:[-.757,.586,0]}]},
          getSelectedAtomIndices:()=>window.pickedPositions,save:async()=>({cancelled:true})});
        const block=document.querySelector('[data-cp2k-ldos]');
        const pane=block.closest('[role=tabpanel]');
        if(pane) document.querySelector('[aria-controls="'+pane.id+'"]').click();
        block.open=true;
        block.querySelector('[data-cp2k-field=ldos]').click();
        return true;
      };
      await ev('('+start+')()');
      const add='[data-cp2k-ldos-add]',review='[data-cp2k-ldos-review]',scope='[data-cp2k-field=ldosGroups]';
      await until(()=>ev('!document.querySelector('+JSON.stringify(add)+').closest("[hidden]")'));
      await ev('document.querySelector('+JSON.stringify(add)+').click()');
      assert.equal(await ev('document.querySelector('+JSON.stringify(scope)+').value'),'1 3');
      await ev('pickedPositions=null;document.querySelector('+JSON.stringify(add)+').click()');
      assert.equal(await ev('document.querySelector('+JSON.stringify(scope)+').value'),'1 3');
      assert.match(await ev('document.querySelector("[data-cp2k-ldos-groups]").textContent'),/cannot be mapped/);
      await until(()=>ev('!document.querySelector('+JSON.stringify(review)+').disabled'));
      await ev('document.querySelector('+JSON.stringify(review)+').click()');
      await until(()=>ev('!!document.querySelector("[data-cp2k-ldos-overview]")'));
      const load=async(name,text)=>{
        const p=document.querySelector('[data-cp2k-ldos-local]'), data=new DataTransfer();
        data.items.add(new File([text],name));p.files=data.files;p.dispatchEvent(new Event('change'));
        const parent=p.closest('dialog');
        [...parent.querySelectorAll('button')].find(x=>x.textContent==='Load PDOS').click();
        for(let i=0;i<50 && ![...parent.querySelectorAll('button')].some(x=>x.textContent==='Add projection' && !x.disabled);i++)
          await new Promise(ok=>setTimeout(ok,20));
        [...parent.querySelectorAll('button')].find(x=>x.textContent==='Add projection').click();
      };
      const fixture=(group,count)=>'# Projected DOS for list '+group+' of '+count+' atoms, at iteration step i = 0\n'+
        '# E(Fermi) = -0.10 a.u. = -2.72 eV\n# E(HOCO) = -0.20 a.u. = -5.44 eV\n'+
        '# MO Energy[a.u.] Occupation Total s p\n1 -0.2 2 1.0 0.7 0.3\n';
      await ev('('+load+')('+JSON.stringify('first.pdos')+','+JSON.stringify(fixture(1,2))+')');
      await ev('('+load+')('+JSON.stringify('second.pdos')+','+JSON.stringify(fixture(2,1))+')');
      assert.deepEqual(await ev('[...document.querySelectorAll(".cp2k-ldos-card")].map(el=>el.querySelector("span").textContent)'),
        ['first.pdos · #1','second.pdos · #2']);
      assert.match(await ev('document.querySelector(".cp2k-ldos-card").textContent'),/1, 3.*-0\.2/);
      assert.ok(await ev('[...document.querySelectorAll(".cp2k-ldos-card")].every(el=>el.getBoundingClientRect().right<=390)'));
      await ev('document.documentElement.lang="zh-CN";window.dispatchEvent(new Event("rdt-language-change"))');
      assert.match(await ev('document.querySelector("[data-cp2k-ldos-overview]").textContent'),/不同|同源/);
      assert.equal(await ev('document.querySelector("[data-cp2k-ldos-reference]").value'),'absolute');
      const browser=await (await fetch(cdp+'/json/version')).json();
      browserSocket=new WebSocket(browser.webSocketDebuggerUrl);
      await new Promise(ok=>browserSocket.addEventListener('open',ok,{once:true}));
      await command(browserSocket)('Browser.close');
    } finally {
      socket?.close();browserSocket?.close();server.close();
      if(edge.exitCode==null) await Promise.race([new Promise(ok=>edge.once('exit',ok)),wait(4000)]);
      if(edge.exitCode==null) edge.kill(); // Only this test's freshly spawned, isolated headless process.
      if (sawError) throw sawError;
    }
  });
