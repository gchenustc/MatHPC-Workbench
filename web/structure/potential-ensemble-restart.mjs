// Exact restarts bind phase-space coordinates, controls, force field, random
// stream, integrator variables and online statistics to the last MD sample.
// The digest detects accidental inconsistency. It is not a signature.
import {potentials} from './energy-calculator.mjs';
import {dot,cross} from './periodic-distance.mjs';
import {expectCheckpoint,vector} from './potential-ensemble-settings.mjs';
import {KB} from './potential-ensemble-bath.mjs';

const finite=x=>Number.isFinite(x)&&Math.abs(x)<1e45;
const list=(v,n,test)=>Array.isArray(v)&&v.length===n&&Array.from(v).every(test);
const whole=x=>Number.isSafeInteger(x)&&x>=0;
const shape=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&
  Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const matrix=m=>list(m,3,vector);
const trials=(v,count)=>v.trials===count&&whole(v.accepted)&&v.accepted<=count;
const names=['version','step','initialTotal','initialInvariant','initialVolume','reference','heat','eta',
  'chain','rng','trials','accepted','volumeMove','logAcceptance','stats','checksum'];

export function checkState(c,s,periodic){
  const ok=expectCheckpoint;
  ok(shape(c,names)&&c.version===1&&whole(c.step)&&c.step>=1&&c.step<=1e10);
  ok(typeof c.checksum==='string'&&/^[0-9a-f]{64}$/.test(c.checksum));
  ok(finite(c.initialTotal)&&finite(c.heat)&&finite(c.eta));
  ok(s.ensemble==='nph'||c.eta===0);
  ok(s.thermostat||c.heat===0);
  ok(s.ensemble==='npt'?c.initialInvariant===null:finite(c.initialInvariant));
  if(periodic){
    ok(finite(c.initialVolume)&&c.initialVolume>0&&matrix(c.reference));
    const [a,b,d]=c.reference;
    ok(Math.abs(Math.abs(dot(a,cross(b,d)))/c.initialVolume-1)<1e-9);
  }else ok(c.initialVolume===null&&c.reference===null);
  const {rng,chain,stats}=c;
  ok(shape(rng,['words','spare'])&&list(rng.words,4,n=>whole(n)&&n<=4294967295)&&rng.words.some(Boolean));
  ok(rng.spare===null||finite(rng.spare)&&Math.abs(rng.spare)<10);
  if(s.thermostat==='nhc'){
    ok(shape(chain,['xi','eta','inertia'])&&list(chain.xi,s.chainLength,finite)&&list(chain.eta,s.chainLength,finite));
    ok(list(chain.inertia,s.chainLength,(q,j)=>q===(j?1:s.dof)*KB*s.temperature*s.tauFs**2));
  }else ok(chain===null);
  const n=s.barostat?Math.floor(c.step/s.barostatInterval):0;
  ok(trials(c,n));
  if(s.barostat){
    ok(c.step%s.barostatInterval===0?Math.abs(c.volumeMove)===1:c.volumeMove===0);
    ok(c.logAcceptance===null||finite(c.logAcceptance));
  }else ok(c.volumeMove===null&&c.logAcceptance===null);
  ok(shape(stats,['count','means','moments','accepted','trials']));
  ok(stats.count===Math.max(0,c.step-s.equilibration));
  ok(trials(stats,s.barostat?n-Math.floor((c.step-stats.count)/s.barostatInterval):0));
  ok(stats.accepted<=c.accepted&&list(stats.means,7,x=>x===null||finite(x))&&list(stats.moments,7,finite));
}

// The run length and frame stride are I/O controls. Neither changes the
// propagator or the random stream, so both can be changed when resuming.
export async function checksum(state,s,p){
  const {payload,start,steps,saveEvery,...controls}=s;
  const {checksum:old,...data}=state;
  const {energy,forces,stress}=p.prediction;
  const stamp={controls,data,model:potentials[s.model].digest,frame:p.frame,energy,forces,stress};
  const json=JSON.stringify(stamp,(k,x)=>x&&typeof x==='object'&&!Array.isArray(x)
    ?Object.fromEntries(Object.keys(x).sort().map(key=>[key,x[key]])):x);
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(json));
  return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
}
