import {rescaleTargetK} from './vasp-md-sampling.mjs';

// Check the finished index, never a prefix being published while bytes arrive.
// A stride starting at 1 does not distinguish an ordinal from an ionic step.
export function indexedXdatcarSampling(source) {
    if (source?.format!=='xdatcar' || source.indexing || source.indexError || source.warnings?.length ||
        !Number.isSafeInteger(source.count) || source.count<2 || !source.stepAt) return;
    const stride=source.stepAt(0);
    if (!Number.isSafeInteger(stride) || stride<2 || !Number.isSafeInteger(source.count*stride)) return;
    for (let i=1;i<source.count;i++) if (source.stepAt(i)!==(i+1)*stride) return;
    return {stride,count:source.count};
}

export function completeMdBlocks(run) {
    if (run?.kind!=='md' || !run.settings || !run.finished || run.failed || run.partial || run.missingSteps ||
        run.irregularSteps || run.conflictingHeader || run.conflictingMdHeader) return false;
    const {IBRION,NSW,NBLOCK,KBLOCK=1}=run.settings;
    return IBRION===0 && Number.isSafeInteger(NSW) && NSW>0 && run.count===NSW &&
        Number.isSafeInteger(NBLOCK) && NBLOCK>0 && Number.isSafeInteger(KBLOCK) && KBLOCK>0 &&
        NSW%(NBLOCK*KBLOCK)===0;
}

// Confirm both ends of a single, complete MD run before removing the legacy
// ordinal interpretation. Atom, cell and coordinate checks are still required.
export function usesIonicNumbers(run,sampling) {
    return completeMdBlocks(run) && sampling?.stride===run.settings.NBLOCK && sampling.stride>1 &&
        sampling.count>=2 && sampling.count===run.count/sampling.stride;
}

// A block contains two distinct events: the rescale at the start and the
// expected XDATCAR write at its end. No XDATCAR file is implied by OUTCAR.
export function rescaleSchedule(run) {
    if (!completeMdBlocks(run) || run.version!=='5.4.4') return;
    const {NSW:steps,NBLOCK:stride,KBLOCK,SMASS,MDALGO,TEBEG:begin,TEEND:end,ISIF}=run.settings;
    if (SMASS!==-1 || (MDALGO!=null && MDALGO!==0) || ![0,1,2].includes(ISIF) || !KBLOCK ||
        !Number.isFinite(begin) || !Number.isFinite(end) || begin<=0 || end<0) return;
    const count=steps/stride;
    return {steps,stride,count,begin,end,
        target(step) {
            if (Number.isSafeInteger(step) && step>=1 && step<=steps && (step-1)%stride===0)
                return rescaleTargetK(begin,end,steps,step);
        }
    };
}

export function constantReferenceK(run) {
    if (run?.kind!=='md' || run.conflictingMdHeader || run.conflictingHeader) return;
    const {TEBEG,TEEND,SMASS}=run.settings;
    if (Number.isFinite(TEBEG) && TEBEG>0 && TEBEG===TEEND && !(SMASS<0)) return TEBEG;
}

export function rescaleEvent(plan,rows,index) {
    if (!plan || !Number.isSafeInteger(index) || index<0 || index>=plan.count) return;
    const step=1+index*plan.stride,planned=step+plan.stride-1;
    const row=rows[step-1],last=rows[planned-1];
    if (row?.step!==step || last?.step!==planned || row.run!==last.run) return;
    const actual=row.data.temperature ?? row.supplement?.temperature;
    return {step,planned,target:plan.target(step),actual:Number.isFinite(actual)?actual:undefined,
        source:Number.isFinite(actual)?(Number.isFinite(row.data.temperature)?'OUTCAR':'OSZICAR'):undefined};
}

export function rescaleDat(plan,rows) {
    const lines=['ionic_step\testimated_rescale_target_K\ttemperature_K\ttemperature_source\tplanned_xdatcar_step'];
    for (let i=0;i<plan.count;i++) {
        const event=rescaleEvent(plan,rows,i);
        if (!event) throw Error('运行段已变化，请重新打开缩放表。');
        lines.push([event.step,event.target,event.actual,event.source,event.planned].join('\t'));
    }
    return lines.join('\n')+'\n';
}
