import test from 'node:test';
import assert from 'node:assert/strict';
import {eosValue,fitEOS} from '../web/structure/potential-eos.mjs';

const source={v0:10.4,e0:-7.25,b0:138,bPrime:4.35};
const close=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<=tol,`${a} vs ${b}`);
function errorHas(fn,english){
  assert.throws(fn,error=>typeof error.message==='string'&&typeof error.english==='string'&&
    (!english||error.english.toLowerCase().includes(english)));
}

for(const kind of ['birch','vinet']){
  test(`${kind} recovers synthetic EOS parameters and bounded curve`,()=>{
    const volumes=[8.6,9.0,9.4,9.8,10.1,10.4,10.8,11.2,11.6];
    const energies=volumes.map(v=>eosValue(v,source,kind).energy);
    const fit=fitEOS(volumes,energies,kind);
    close(fit.v0,source.v0,2e-5);close(fit.e0,source.e0,2e-7);
    close(fit.b0,source.b0,2e-3);close(fit.bPrime,source.bPrime,2e-3);
    assert.ok(fit.rmse<1e-8);assert.equal(fit.curve.length,101);
    close(fit.curve[0][0],Math.min(...volumes));close(fit.curve.at(-1)[0],Math.max(...volumes));
    for(const [v,e,p] of fit.curve){assert.ok(Number.isFinite(v+e+p));}
  });
  test(`${kind} pressure agrees with the negative energy-volume derivative`,()=>{
    for(const volume of [9.2,10.4,11.3]){
      const h=1e-4,plus=eosValue(volume+h,source,kind).energy,minus=eosValue(volume-h,source,kind).energy;
      const derivativePressure=-(plus-minus)/(2*h)*160.2176634;
      close(eosValue(volume,source,kind).pressure,derivativePressure,2e-4);
    }
  });
}

test('invalid, underdetermined, duplicate, monotonic, and out-of-range fits fail bilingually',()=>{
  errorHas(()=>fitEOS([9,10,11],[-1,0,-1]),'four');
  errorHas(()=>fitEOS([9,10,10,11],[-1,-2,-2,-1]),'duplicate');
  errorHas(()=>fitEOS([9,10,11,12],[-4,-3,-2,-1]),'minimum');
  errorHas(()=>eosValue(0,source),'volume');
  errorHas(()=>eosValue(10,source,'unknown'),'kind');
  errorHas(()=>eosValue(10,{...source,b0:-1}),'parameters');
  const volumes=[9,9.5,10,10.5,11];
  const energies=[0,100,-100,80,1];
  errorHas(()=>fitEOS(volumes,energies),'residual');
});
