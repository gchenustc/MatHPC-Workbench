import {MAX_REACTION_STATES} from './custom-reaction-energy.mjs';

export const reactionDraftKey='mathpc.custom-reaction.draft.v1';
export const maxDraftBytes=64*1024;
const fail=()=>{throw Error('invalidReactionDraft');};
const numberText=value=>{
    // Preserve blanks and the exact values shown in both input modes. A draft
    // is not a calculation: bounds and the reference basis are checked on plot.
    if(typeof value!=='string'||value.length>128||
        (value!==''&&(!/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value)||!Number.isFinite(Number(value)))))fail();
    return value;
};

export function checkedReactionDraft(value){
    if(value?.format!=='MatHPC.custom-reaction'||value.version!==1||!['step','state'].includes(value.mode)||
        typeof value.useCHE!=='boolean'||!['SHE','RHE'].includes(value.scale)||
        !Array.isArray(value.states)||value.states.length<2||value.states.length>MAX_REACTION_STATES)fail();
    return {format:value.format,version:1,mode:value.mode,useCHE:value.useCHE,scale:value.scale,
        potential:numberText(value.potential),T:numberText(value.T),pH:numberText(value.pH),
        states:value.states.map(item=>{
            if(typeof item?.label!=='string'||item.label.length>60||/[\r\n]/.test(item.label))fail();
            return {label:item.label,G:numberText(item.G),dG:numberText(item.dG),pairs:numberText(item.pairs)};
        })};
}

export function parseReactionDraft(text){
    if(typeof text!=='string'||text.length>maxDraftBytes)fail();
    return checkedReactionDraft(JSON.parse(text.replace(/^\uFEFF/,'')));
}
