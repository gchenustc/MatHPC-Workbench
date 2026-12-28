import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {auditCharge,auditBsse,chargeOptions} from '../web/structure/output-audit-cp2k.mjs';
import {auditScf} from '../web/structure/output-audit-scf.mjs';

// Synthetic CP2K 2026.2 UKS calculations. Only selected output sections are
// kept, no paths or wavefunctions. The VASP text below is hand-authored.
const fixture=id=>readFileSync(new URL('./fixtures/wb30-'+id+'.txt',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const bsse=fixture('h2-bsse'),md=fixture('h3-md'),failure=fixture('h2-failure');
const near=(v,target)=>assert.ok(Math.abs(v-target)<1e-10,v+' vs '+target);
test('CP2K H2 counterpoise from all five states and checks against both printed summary lines',()=>{
    const q=auditBsse(bsse);
    assert.deepEqual(q.rows.map(r=>r.label),['AB','A','B','A*','B*']);
    near(q.raw,-.22879874513835);near(q.corrected,-.21213444925160);
    near(q.shift,.01666429588675);near(q.cpTotal,-1.13680854148262);
    assert.equal(q.checks.length,2);
    assert.match(q.dat,/corrected_Ha = -0.21213/);
    assert.equal(q.rows[1].multiplicity,2);
    assert.match(bsse.split('\n')[q.rows[3].energyLine-1],/Total energy/);
    const swapped=bsse.replace(/\b(CONF|SUBCONF): (01|10)\b/g,(_,id,k)=>id+': '+(k==='10'?'01':'10'));
    near(auditBsse(swapped).corrected,q.corrected);
});
test('CP2K BSSE cannot rescue ambiguous or failed fragments from a summary',()=>{
    for(const bad of [bsse.split('\n').slice(6).join('\n'),bsse.replace('CONF: 10','CONF: 11'),
        bsse.replace('SCF run converged','SCF run NOT converged'),bsse.replace('-0.46233704611551','***'),
        bsse.replace('-0.212134','-0.912134'),bsse.replace('CHARGE =     0','CHARGE =    -1'),bsse+bsse]){
        assert.throws(()=>auditBsse(bad));
    }
});
test('CP2K H3 MD associates populations to trailing step and time, keeps distinct spin column orders',()=>{
    const a=auditCharge(md,{group:'1-2'}),b=auditCharge(md,{group:'1 2',method:'hirshfeld'});
    assert.deepEqual(a.rows.map(r=>r.step),[null,1,2,3]);
    assert.deepEqual(a.rows.map(r=>r.time),[null,.1,.2,.3]);
    near(a.rows[0].charge,-.009964);near(a.rows[0].spin,.188688);
    near(a.rows.at(-1).charge,-.011165);near(b.rows[0].charge,.202);near(b.rows[0].spin,.138);
    assert.equal(a.rows[0].initial,true);
    assert.match(md.split('\n')[a.rows[1].sites[0].line-1],/^\s*1\s+H/);
    assert.throws(()=>auditCharge(md,{group:'1,1'}),/Repeated/);
    assert.throws(()=>auditCharge(md,{group:'1,4'}),/first complete/);
    assert.throws(()=>auditCharge(md,{group:'2-1'}));
});
const pop=(step,rows='1 H 1 .2 .6 .2 -.4\n2 O 2 .9 .8 -.1 .1')=>'MD| Step number '+step+'\n'+
    'Mulliken Population Analysis\n# Atom Element Kind Atomic population (alpha,beta) Net charge Spin moment\n'+rows+'\n# Total charge and spin\n';
test('CP2K missing sites, changing identity, absent partition and restart keep gaps and signed spin',()=>{
    const data=pop(2)+pop(3,'1 H 1 .2 .6 .2 -.4')+pop(4).replace('2 O','2 Li')+
        'MD| Step number 5\nENERGY| Total FORCE_EVAL ( QS ) energy [hartree] -1\n'+
        pop(1).replace('2 O','2 C');
    const q=auditCharge(data);
    assert.equal(chargeOptions(data).length,2);
    assert.deepEqual(q.rows.map(r=>r.status),['ok','incomplete','identity','missing']);
    assert.deepEqual(q.rows.map(r=>r.charge),[.1,null,null,null]);
    near(q.rows[0].spin,-.3);
    assert.match(q.dat,/\tNA\tNA\tidentity\t/);
    assert.equal(auditCharge(data,{run:1}).sites[1].element,'C');
});
test('CP2K restricted spin stays unknown, failed and incomplete tables cannot supply reference',()=>{
    const restricted='Mulliken Population Analysis\n# Atom Element Kind Atomic population Net charge\n1 H 1 1.0 0.0\n# Total charge 1.0 0.0';
    const p=auditCharge(restricted);
    assert.equal(p.rows[0].spin,null);assert.equal(p.rows[0].status,'noSpin');assert.equal(p.rows[0].charge,0);
    assert.throws(()=>auditCharge(restricted.split('# Total')[0]));
    assert.throws(()=>auditCharge('SCF run NOT converged\n'+restricted));
    assert.throws(()=>auditCharge(restricted+'\n'+restricted));
});
test('CP2K real MAX_SCF exit and later explicit failure are separate events with exact lines',()=>{
    const q=auditScf(failure);
    assert.equal(q.engine,'CP2K');assert.equal(q.cycles[0].status,'failure');
    assert.deepEqual(q.events.map(r=>r.kind),['limit','failure']);
    assert.equal(q.first.iteration,2);assert.match(failure.split('\n')[q.first.line-1],/2 P_Mix/);
    assert.match(failure.split('\n')[q.events[1].line-1],/NOT converged/);
    const good=auditScf(md);
    assert.deepEqual(good.cycles.map(c=>c.members.length),[12,7,4,4]);
    assert.deepEqual(good.cycles.map(c=>c.step),[null,1,2,3]);assert.equal(good.first,undefined);
    const cut=auditScf(md.slice(0,md.lastIndexOf('*** SCF run converged')));
    assert.equal(cut.cycles.at(-1).status,'incomplete');
    assert.equal(cut.cycles.at(-2).status,'converged');
});
test('CP2K outer restarts retain separate inner cycles under the same ionic step',()=>{
    const inner='SCF WAVEFUNCTION OPTIMIZATION\nStep Update method Time Convergence Total energy Change\n1 OT DIIS 0.1 0.0001 -1 -1.0\n*** SCF run converged in 1 steps ***\n';
    const d=auditScf(inner+inner+'ENERGY| Total FORCE_EVAL ( QS ) energy [hartree] -1\nMD| Step number 7\n');
    assert.deepEqual(d.cycles.map(c=>[c.step,c.cycle]),[[7,1],[7,2]]);
});
const osz=(values,end='')=>values.map((v,i)=>'DAV: '+(i+1)+' -1.0000 -0.01 0.00 10 '+v+' 0.0\n').join('')+end;
test('VASP OSZICAR oscillation uses a five-point RMS window and never marks a truncated tail converged',()=>{
    const q=auditScf(osz([1,.5,.2,.1,.04],'1 F= -1.0 E0= -1.0\n')+osz([1,.5,1,.5,1],'2 F= -1.0 E0= -1.0\n')+osz([1,.2]));
    assert.equal(q.first.kind,'oscillation');assert.equal(q.first.step,2);assert.equal(q.first.line,11);
    assert.deepEqual(q.cycles.map(c=>c.status),['closed','closed','incomplete']);
    assert.equal(q.cycles[2].step,null);
    assert.equal(auditScf(osz([1,.1,.01],''),{limit:3}).first.kind,'limit');
    assert.equal(auditScf(osz([1,.1,.01],''),{limit:3}).cycles[0].status,'incomplete');
    assert.equal(auditScf(osz([1,.5,.8,.4,.64])).events.length,0);
    assert.equal(auditScf(osz([1], 'DAV: 2 -1 0\n1 F= -1')).cycles[0].status,'incomplete');
    assert.throws(()=>auditScf('not scf'));
});
test('VASP OUTCAR last inner EDIFF, explicit failure and iteration limits, no carry over',()=>{
    const head='vasp.6.4.3\n NELM = 2; NELMIN = 1\n';
    const out=head+'----- Iteration 1( 1) ----\nrms(total) = 0.2\naborting loop because EDIFF is reached\n'+
        '----- Iteration 2( 1) ----\n----- Iteration 2( 2) ----\nThe electronic self-consistency was not achieved\n';
    const q=auditScf(out);
    assert.deepEqual(q.cycles.map(c=>c.status),['converged','failure']);
    assert.equal(q.cycles[0].members[0].residual,.2);
    assert.deepEqual(q.events.map(e=>[e.kind,e.line]),[['limit',7],['failure',8]]);
    const extra=auditScf(out.split('----- Iteration 2')[0]+'----- Iteration 1(2) ----');
    assert.equal(extra.cycles[0].status,'incomplete');
    assert.deepEqual(auditScf(out+out).cycles.map(c=>c.run),[1,1,2,2]);
});

test('native CP2K GEO_OPT double step labels and distinct inner/outer bounds, including cut tail',()=>{
    const text=fixture('h2-geo');
    const a=auditScf(text);
    assert.deepEqual(a.cycles.map(c=>[c.run,c.step,c.cycle,c.max,c.maxLine,c.status]),[
        [1,0,1,4,3,'limit'],[1,0,2,4,3,'converged'],[1,1,1,4,3,'limit'],[1,1,2,4,3,'converged']
    ]);
    assert.equal(a.first.line,11);
    assert.deepEqual(auditCharge(text).rows.map(r=>[r.step,r.status]),[[0,'ok'],[1,'ok']]);
    const cut=auditScf(text.split('\n').slice(0,40).join('\n'));
    assert.equal(cut.cycles.at(-1).step,1);
    assert.equal(cut.cycles.at(-1).status,'incomplete');
    assert.throws(()=>auditCharge(text.replace('STEP:      1','STEP:      3')),/Conflicting/);
    const summary='*** SCF run converged in 6 steps ***\n';
    assert.equal(auditScf(summary).cycles[0].status,'incomplete');
    const q=auditScf('GLOBAL| Run type ENERGY_FORCE\n*** SCF run failed ***');
    assert.equal(q.first.kind,'failure');
});
test('CP2K missing identities, inconsistent alpha/beta spin or incompatible printed totals leave gaps',()=>{
    assert.throws(()=>auditCharge(pop(1,'2 O 1 1.0 .3 .1 .7')),/complete/);
    for(const text of [md.replace('0.094344','0.894344'),md.replace('-0.000000     1.000000','-0.800000     1.000000')]){
        const q=auditCharge(text,{group:'1'});
        assert.equal(q.rows[0].status,'incomplete');
        assert.equal(q.rows[0].charge,null);assert.equal(q.rows[0].spin,null);
        assert.equal(q.rows[1].status,'ok');
    }
    assert.equal(auditCharge(pop(1)+pop(2).replace('2 O','2 H'),{group:'1'}).rows[1].status,'identity');
    assert.throws(()=>auditCharge(bsse),/BSSE/);
});
test('CP2K BSSE rejects repeated evidence and discards unconverged outer-cycle totals',()=>{
    assert.throws(()=>auditBsse(bsse.replace('DFT| Charge','DFT| Charge -1\n DFT| Charge')),/differ/);
    assert.throws(()=>auditBsse(bsse.replace('Total energy:','Total energy: -0.92\nTotal energy:')),/one valid/);
    const intermediate=bsse.replace('*** SCF run','Leaving inner SCF loop after reaching 4 steps.\n Total energy: -0.10\n *** SCF run');
    near(auditBsse(intermediate).shift,.01666429588675);
});
test('VASP limit-only exit, bad RMS and explicit electronic failure remain distinct',()=>{
    const first='---- Iteration 1(1)\nrms(total) = .02\n';
    assert.equal(auditScf(first+'aborting loop because NELM reached').cycles[0].status,'limit');
    assert.equal(auditScf(first+'electronic minimization was not converged').cycles[0].status,'failure');
    assert.equal(auditScf(first.replace('.02','***')+'aborting loop because EDIFF is reached').cycles[0].status,'incomplete');
    assert.throws(()=>auditScf(first.replace('1(1)','1(0)')),/Invalid/);
    assert.equal(auditScf(osz([1,.8,1,.8,1])).first.kind,'oscillation');
});

test('T22 a generic failure line belongs to the native cycle, mixed engine logs stop',()=>{
    const text='DAV: 1 -1.0 -1.0 0.1 8 .2\nSCF run NOT converged\n';
    const r=auditScf(text);
    assert.equal(r.engine,'VASP');
    assert.equal(r.cycles[0].members.length,1);
    assert.equal(r.first.line,2);
    assert.throws(()=>auditScf(text+failure),/separately/);
});
