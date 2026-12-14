import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeCalculation,resultsDat} from '../web/structure/calculation-summary.mjs';
import {reviewOutcome} from '../web/structure/flow-plan.mjs';
import {convergenceText,resultLabels} from '../web/structure/research-ui.mjs';

// Hand-built CP2K logs: real parser, not pre-filled status fields. An absent
// report proves neither convergence nor failure, even with normal termination.
const success=' *** SCF run converged in 5 steps ***';
const failure=' *** SCF run NOT converged ***';
async function parse(reports,{opt=false,extra=''}={}) {
    const lines=[' CP2K| version string: CP2K version 9.1',' GLOBAL| Run type    '+(opt?'GEO_OPT':'MD'),' - Atoms: 2'];
    for (const [index,report] of reports.entries()) {
        const step=index+1,energy=-10-step;
        lines.push(' SCF WAVEFUNCTION OPTIMIZATION',report,' ENERGY| Total FORCE_EVAL ( QS ) energy [a.u.]: '+energy);
        if (opt) lines.push(' OPT| Step number   '+step,' OPT| Total energy [hartree]  '+energy,' OPT| Used time [s]  2.1',' OPT| **************');
        else lines.push(' MD| Step number      '+step,' MD| Time [fs]       '+step,' MD| Potential energy [hartree]     '+energy,' MD| *******************');
    }
    if (opt) lines.push(' GEOMETRY OPTIMIZATION COMPLETED');
    lines.push(extra,' PROGRAM ENDED AT 12:00:00','');
    const bytes=new TextEncoder().encode(lines.join('\n'));
    const rows=await summarizeCalculation('CP2K',{size:bytes.length,read:async(i,n)=>bytes.slice(i,i+n)});
    assert.equal(rows.length,1);
    assert.equal(rows[0].ended,true);
    assert.equal(rows[0].count,2);
    assert.equal(rows[0].partial,false);
    assert.deepEqual(rows[0].metrics.energy,{value:-12,quantity:'Epot',unit:'Ha'});
    return rows[0];
}
const outcome=(run,gate='scf')=>reviewOutcome({engine:'CP2K',gate},{state:'COMPLETED',outcome:'completed'},{runs:[run]});
const en=resultLabels((zh,en)=>en),zh=resultLabels(zh=>zh);
const scfDat=run=>{
    const [,columns,values]=resultsDat([run]).split('\n');
    return values.split('\t')[columns.split('\t').indexOf('SCF')];
};

test('CP2K: incomplete reports in either order never certify the entire run or reopen the SCF gate',async()=>{
    for (const pair of [[success,''],['',success],['','']]) {
        const row=await parse(pair);
        const missing=pair.filter(x=>!x).length;
        assert.equal(row.scf,'unknown');
        assert.equal(row.unreported,missing);
        assert.equal(row.unpaired,0);
        assert.equal(row.scfReports,2-missing);
        assert.equal(row.scfFailures,0);
        assert.equal(row.cycles,pair.at(-1)?5:undefined);
        assert.equal(outcome(row),'electronic');
        assert.equal(outcome(row,'end'),'passed'); // No SCF requirement in an exit-only gate.
        assert.equal(scfDat(row),'unknown');
        assert.match(convergenceText(row,en),/Unverified.*FORCE_EVAL.*SCF/);
        assert.match(convergenceText(row,zh),/未核实.*FORCE_EVAL.*SCF/);
    }
});

test('CP2K: complete success and explicit failure take priority over missing records',async()=>{
    const complete=await parse([success,success]);
    assert.equal(convergenceText(complete,en),'Converged · 2/2');
    assert.equal(scfDat(complete),'converged');
    assert.equal(outcome(complete),'passed');
    for (const pair of [[success,failure],[failure,success],[failure,''],['',failure]]) {
        const row=await parse(pair);
        assert.equal(row.scfFailures,1);
        assert.equal(scfDat(row),'unconverged');
        assert.match(convergenceText(row,en),/^Not converged/);
        assert.equal(outcome(row),'electronic');
    }
});

test('CP2K: a spare report cannot substitute for a missing or incomplete evaluation',async()=>{
    for (const pair of [[success,success],['',success]]) {
        const row=await parse(pair,{extra:success});
        assert.equal(row.scf,'unknown');
        assert.equal(row.unpaired,1);
        assert.equal(row.unreported,pair[0]?0:1);
        assert.equal(row.cycles,undefined);
        assert.equal(outcome(row),'electronic');
        assert.match(convergenceText(row,en),/SCF.*without.*FORCE_EVAL/);
    }
    assert.equal((await parse([success,success],{extra:failure})).scf,'unconverged');
});

test('CP2K: even explicit geometric convergence cannot fill missing electronic evidence',async()=>{
    for (const first of [success,'']) {
        const row=await parse([first,success],{opt:true});
        assert.equal(row.optimization,'converged');
        assert.equal(outcome(row,'relax'),first?'passed':'electronic');
    }
});
