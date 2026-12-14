import test from 'node:test';
import assert from 'node:assert/strict';
import {parseReactionDraft,checkedReactionDraft,maxDraftBytes} from '../web/structure/custom-reaction-draft.mjs';
import {MAX_REACTION_STATES} from '../web/structure/custom-reaction-energy.mjs';
import {afterReferenceRead,usableReference,referenceReport,referenceComments,referenceWarning} from '../web/structure/vasp-reference-health.mjs';
import {electronicDat,electronicFigure} from '../web/structure/vasp-electronic-figure.mjs';
import {originDosTable} from '../web/structure/vasp-electronic-origin.mjs';
import {dosIntegralDat} from '../web/structure/vasp-electronic-quantities.mjs';
import {bandComparisonDat} from '../web/structure/vasp-band-comparison.mjs';

const row={label:'*CO₂',G:'0',dG:'',pairs:''};
const draft={format:'MatHPC.custom-reaction',version:1,mode:'step',useCHE:true,scale:'SHE',
    potential:'-0.40',T:'298.15',pH:'',states:[row,{label:'',G:'',dG:'-1.2e-3',pairs:'-1'}]};

test('draft preserves hidden columns, CHE strings, zeroes, blanks, ordering but never confirmation or results',()=>{
    for(const mode of ['step','state']){
        const original={...draft,mode};
        const copy=parseReactionDraft('\uFEFF'+JSON.stringify({...original,confirmed:true,result:'outdated'}));
        assert.deepEqual(copy,original);
        assert.notEqual(copy.states,original.states);
    }
    const states=Array.from({length:MAX_REACTION_STATES},(_,i)=>({...row,label:String(i)}));
    assert.deepEqual(checkedReactionDraft({...draft,states}).states,states);
});

test('bad drafts are rejected as a whole before replacing any rows',()=>{
    for(const change of [{version:2},{mode:'energy'},{useCHE:'true'},{scale:'wrong'},{T:0},{potential:'Infinity'},
        {T:'1e500'},{pH:'-'},{states:[row]},{states:[row,null]},{states:Array(MAX_REACTION_STATES+1).fill(row)},
        {states:[row,{...row,label:'x\nx'}]},{states:[row,{...row,label:'x'.repeat(61)}]},
        {states:[row,{...row,dG:null}]}])assert.throws(()=>checkedReactionDraft({...draft,...change}));
    assert.throws(()=>parseReactionDraft('{'));
    assert.throws(()=>parseReactionDraft(' '.repeat(maxDraftBytes)+JSON.stringify(draft)));
});

const fresh={source:'/A/OUTCAR',offset:0,kind:'fermi'};
const failed={error:'missing OUTCAR'};
const stale=afterReferenceRead(fresh,failed);
const accepted={...stale,accepted:true};
test('a failed refresh does not silently keep the last offset, or a previous acceptance',()=>{
    assert.equal(usableReference(fresh),fresh);
    assert.equal(usableReference(afterReferenceRead(undefined,failed)),undefined);
    assert.equal(stale.refreshError,failed.error);
    assert.equal(usableReference(stale),undefined);
    assert.equal(usableReference(accepted).offset,0);
    assert.equal(usableReference(afterReferenceRead(accepted,failed)),undefined);
    assert.equal(afterReferenceRead(accepted,fresh),fresh);
    assert.equal(usableReference({offset:NaN}),undefined);
});

const groups=['A','B','C','D','E'].map(key=>({key,paths:['/'+key+'/DOSCAR']}));
const byKey={A:accepted,B:stale,C:failed,D:{...fresh,source:'/D/OUTCAR'}};
const report=referenceReport(groups,key=>byKey[key]);
test('status counts distinguish missing, failed, excluded and explicitly accepted old references',()=>{
    const {ready,stale,accepted,missing,excluded,entries}=report;
    assert.deepEqual([ready,stale,accepted,missing,excluded],[1,2,1,2,3]);
    assert.deepEqual(entries.map(row=>row.state),['stale_accepted','stale_excluded','failed','ready','missing']);
    assert.match(referenceReport(groups,key=>byKey[key],true).caption,/Ready: 1 .*Previous: 2 .*Missing: 2 .*Excluded: 3/);
    const onlyReady=referenceReport(groups,key=>byKey[key],false,new Set(['/D/DOSCAR']));
    assert.equal(onlyReady.ready,1);
    assert.equal(referenceWarning({referenceReport:onlyReady}),'');
    assert.equal(referenceWarning({}),'');
    assert.deepEqual(referenceComments({}),[]);
    assert.doesNotMatch(referenceComments({referenceReport:{entries:[{state:'ready',source:'a\nb',paths:['x\ty']}]}})[0],/[\n\t]/);
});

test('DOS, Origin, integrals, SVG and band comparison preserve the same reference provenance',()=>{
    const model={mode:'dos',energy:[-1,1],style:{font:14,line:1,title:'Test',spin:'all'},sources:{band:'/A/EIGENVAL'},
        dos:[{label:'A',source:'/A/DOSCAR',spin:'total',energy:[-1,0,1],values:[1,2,1],kind:'total',reference:accepted}],
        dosKind:'total',reference:fresh,referenceReport:report};
    const band={...model,mode:'band',dos:[],band:{spin:1,nk:1,nb:1,energies:[[0]],occupations:[[1]],points:[[0,0,0]]},
        path:{kind:'grid',positions:[0],gaps:[false]}};
    const svg=electronicFigure(model,{width:850,height:630});
    for(const text of [electronicDat('dos',model),originDosTable(model),dosIntegralDat(model),svg,
        electronicDat('band',band),bandComparisonDat({main:band,peer:{...band,sources:{band:'/D/EIGENVAL'}}})]){
        assert.match(text,/case_reference_status=stale_accepted; inputs=\/A\/DOSCAR; offset_eV=0/);
        assert.equal((text.match(/case_reference_status=/g)||[]).length,5);
    }
    assert.match(svg,/使用旧值 1 · 未使用 3/);
});
