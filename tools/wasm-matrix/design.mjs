// Frozen before running either candidate. These gates are also used by the report.
export const ref='6e54f0e6be4cd5430fb356c1e3095642c2c0fc17';
export const fixtures={Si:6,CaTiO3:15,Al2O3:30,'TiO2-anatase':36,Cr:3,MgB2:9,MgO:24,NaCl:6,'SiO2-HP':18,SnO2:18,ZnO:12};
export const cases=Object.keys(fixtures).slice(0,4);
export const tasks=['path','mesh'];
export const gate=Object.freeze({
    warmups:3,pairs:12,memoryPairs:3,warmPairs:10,
    gain:.25,regression:.10,slackMs:2,tail:.20,slackTailMs:8,
    eigen:1e-10,residual:1e-10,orthogonal:1e-10,cluster:1e-8,projector:1e-6,
    outsideZero:1e-4,thz:1e-7,softThz:1e-5,thermo:1e-8,dos:1e-5,
    cancelMs:100
});
export const jobs=cases.flatMap(name=>tasks.map(task=>({name,task,n:fixtures[name],heavy:fixtures[name]>=30})));
export function settings(task){
    return {family:'thermal',task,yaml:'phonopy_disp.yaml',force:'FORCE_SETS',input:'sets',
        symmetry:true,drift:true,asr:false,path:'G 0 0 0; A 1/2 0 0; B 1/2 1/2 0; G 0 0 0',samples:41,
        mesh:[10,10,10],projected:false,width:.15,low:0,high:1000,step:10,cutoff:.01};
}
export const median=a=>{
    if(!a.length||!a.every(Number.isFinite))throw Error('Invalid measurement');
    const x=a.slice().sort((b,c)=>b-c),n=x.length;
    return (x[(n-1)>>1]+x[n>>1])/2;
};
export const p95=a=>a.slice().sort((b,c)=>b-c)[Math.ceil(a.length*.95)-1];
export function decision({fresh,memory,job}){
    const metric=(set,k,stat=median)=>Object.fromEntries(['js','wasm'].map(engine=>
        [engine,stat(set.map(pair=>pair[engine][k]))]));
    if(fresh.length!==gate.pairs||memory.length!==gate.memoryPairs)throw Error('Incomplete trial');
    const time=metric(fresh,'ms'),tail=metric(fresh,'ms',p95),peak=metric(memory,'privateKiB');
    if([time,tail,peak].some(({js,wasm})=>!(js>0&&wasm>0)))throw Error('Missing observations');
    const speed=1-time.wasm/time.js,space=1-peak.wasm/peak.js;
    const safe=time.wasm<=time.js+Math.max(gate.slackMs,gate.regression*time.js)
        &&tail.wasm<=tail.js+Math.max(gate.slackTailMs,gate.tail*tail.js)
        &&peak.wasm<=peak.js*(1+gate.regression);
    return {time,tail,peak,speed,space,safe,pass:safe&&(!job.heavy||Math.max(speed,space)>=gate.gain)};
}
