import test from 'node:test';
import assert from 'node:assert/strict';
import {vibrationThermo,thermoTable} from '../web/structure/potential-thermo.mjs';

const hThz=4.135667696923859e-3;
const kB=8.617333262145e-5;
const close=(actual,expected,tolerance=1e-12)=>assert.ok(Math.abs(actual-expected)<=tolerance*Math.max(1,Math.abs(expected)),`${actual} != ${expected}`);

function oneOscillator(frequencyTHz,temperatureK){
  const quantum=hThz*frequencyTHz,zpe=quantum/2;
  if(temperatureK===0)return {zpe,freeEnergy:zpe,entropy:0,heatCapacity:0};
  const x=quantum/(kB*temperatureK),q=Math.exp(-x),denominator=1-q;
  return {zpe,freeEnergy:zpe+kB*temperatureK*Math.log(denominator),
    entropy:kB*(x*q/denominator-Math.log(denominator)),
    heatCapacity:kB*x*x*q/(denominator*denominator)};
}

test('matches the independent single-oscillator partition-function values',()=>{
  const actual=vibrationThermo([10],300);
  const expected=oneOscillator(10,300);
  for(const key of ['zpe','freeEnergy','entropy','heatCapacity'])close(actual[key],expected[key]);
  assert.deepEqual([actual.included,actual.imaginary,actual.excluded],[1,0,0]);
  const zero=vibrationThermo([10],0);
  close(zero.zpe,5*hThz);
  assert.equal(zero.freeEnergy,zero.zpe);
  assert.equal(zero.entropy,0);
  assert.equal(zero.heatCapacity,0);
});

test('uses a strict positive-mode cutoff and counts imaginary modes separately',()=>{
  const result=vibrationThermo([-3,0,0.05,0.050001,1],300,{cutoffTHz:0.05});
  assert.deepEqual([result.included,result.imaginary,result.excluded],[2,1,2]);
  close(result.zpe,(1+0.050001)*hThz/2);
  assert.throws(()=>vibrationThermo([1,NaN],300),TypeError);
  assert.throws(()=>vibrationThermo([1,Infinity],300),TypeError);
  assert.throws(()=>vibrationThermo('1,2',300),TypeError);
  assert.throws(()=>vibrationThermo([1],-1),TypeError);
  assert.throws(()=>vibrationThermo([1],300,{cutoffTHz:Infinity}),TypeError);
});

test('remains finite in low and high temperature limits',()=>{
  const low=vibrationThermo([10],1e-9);
  close(low.freeEnergy,low.zpe);
  assert.equal(low.entropy,0);
  assert.equal(low.heatCapacity,0);
  const high=vibrationThermo([10],1e9);
  const classical=oneOscillator(10,1e9);
  close(high.heatCapacity,kB,1e-10);
  close(high.entropy,classical.entropy,1e-10);
  assert.ok(Object.values(high).every(Number.isFinite));
  const extreme=vibrationThermo([0.06],1e308);
  assert.ok(Object.values(extreme).every(Number.isFinite));
  close(extreme.heatCapacity,kB,1e-12);
});

test('averages equal-weight q spectra into a numeric table',()=>{
  const spectra=[[10],[20]],table=thermoTable(spectra,[0,300]);
  assert.deepEqual(table.columns,['temperature_K','zpe_eV_per_spectrum','free_energy_eV_per_spectrum',
    'entropy_eV_per_K_per_spectrum','heat_capacity_eV_per_K_per_spectrum',
    'included_modes_per_spectrum','imaginary_modes_per_spectrum','excluded_modes_per_spectrum']);
  assert.equal(table.rows.length,2);
  close(table.rows[0][1],(5+10)*hThz/2);
  close(table.rows[0][2],table.rows[0][1]);
  close(table.rows[1][1],(5+10)*hThz/2);
  close(table.rows[1][5],1);
  assert.ok(table.rows.flat().every(Number.isFinite));
  assert.throws(()=>thermoTable([], [300]),TypeError);
  assert.throws(()=>thermoTable([[10]],[NaN]),TypeError);
});
