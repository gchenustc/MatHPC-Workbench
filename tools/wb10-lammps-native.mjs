import assert from 'node:assert/strict';
import {hasLammpsRunner,runLammps} from './lammps-test-runner.mjs';
import {mkdtempSync,readFileSync,writeFileSync,realpathSync} from 'node:fs';
import {isAbsolute,join} from 'node:path';

const exe=process.env.RDT_LMP_EXE,qa=process.env.RDT_WB10_LAMMPS_QA_ROOT;
export const skip=!(hasLammpsRunner()&&qa)&&'Set RDT_LMP_EXE or RDT_LMP_WSL=1 on Windows (pin banner with RDT_LMP_VERSION) and a WB10 synthetic evidence root';
export function run(project,name){
    assert.ok(hasLammpsRunner()&&(!exe||isAbsolute(exe))&&isAbsolute(qa));
    const evidence=mkdtempSync(join(realpathSync(qa),name+'-'));
    for(const f of project.files)writeFileSync(join(evidence,f.name),f.text,{flag:'wx'});
    const output=runLammps(['-log','simulation.log','-in','in.workbench'],{cwd:evidence,encoding:'utf8',timeout:45000,windowsHide:true,
        env:{...process.env,OMP_NUM_THREADS:'1'}});
    writeFileSync(join(evidence,'engine.stdout.log'),output.stdout||'',{flag:'wx'});
    writeFileSync(join(evidence,'engine.stderr.log'),output.stderr||'',{flag:'wx'});
    assert.equal(output.status,0,output.error?.message||output.stdout+'\n'+output.stderr);
    assert.equal(/^LAMMPS \(([^)]+)\)/m.exec(output.stdout)?.[1],process.env.RDT_LMP_VERSION || '22 Jul 2025 - Update 4');
    return {evidence,read:file=>readFileSync(join(evidence,file),'utf8'),log:output.stdout};
}

// Synthetic decks here all emit step, temp, pe, ke, etotal, press, vol.
export function thermoRows(log){
    const rows=log.split(/\r?\n/).filter(line=>/^\s*\d+\s+/.test(line))
        .map(line=>line.trim().split(/\s+/).map(Number))
        .filter(row=>row.length===7&&row.every(Number.isFinite));
    assert.ok(rows.length>0);
    return rows;
}
