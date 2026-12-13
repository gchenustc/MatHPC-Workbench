import {parseCohp,parseIcohp,parseLobsterout} from './cohp-data.mjs';
import {parseThermal,parseQha} from './thermal-results.mjs';
import {parseVaspkit,parseKlabels} from './vaspkit-data.mjs';
import {readResultGeometry,validateFrame} from './spectra-geometry.mjs';
import {decodeText} from './spectra-text.mjs';
import {fail} from './spectra-core.mjs';

let snapshot;
async function read({type,name,bytes,layout,only,batch}){
    if(type==='cohp'){
        if(bytes)snapshot=bytes;
        if(!snapshot)fail('text');
        let last=0;
        const result=await parseCohp(snapshot,{only,batch,progress:total=>{
            if(total-last>=8*1048576){postMessage({progress:total});last=total;}
        }});
        if(batch)return result;
        if(!only&&result.arrays.length===result.columns)snapshot=null;
        return only?result.arrays:result;
    }
    const limit=({labels:1,quality:6,structure:24,thermal:48,qha:24,icohp:96})[type]||96;
    const text=await decodeText(bytes,limit*1048576);
    switch(type){
        case 'icohp':return parseIcohp(text);
        case 'quality':return parseLobsterout(text);
        case 'thermal':return parseThermal(text);
        case 'qha':return parseQha(text,name);
        case 'labels':return parseKlabels(text);
        case 'band':case 'dos':return parseVaspkit(text,name,{type,layout});
        case 'structure':return validateFrame(readResultGeometry(text,name));
        default:fail('text');
    }
}
self.onmessage=async ({data})=>{
    try{
        const result=await read(data);
        // Avoid cloning expensive columns. The optional second pass reuses only
        // the original compressed bytes, never a different on-disk revision.
        const buffers=new Set();
        function keep(v){
            if(!v||typeof v!=='object')return;
            if(ArrayBuffer.isView(v)){buffers.add(v.buffer);return;}
            for(const key of Object.keys(v))keep(v[key]);
        }
        if(['cohp','band','dos','thermal','qha'].includes(data.type))keep(result);
        postMessage({result},[...buffers]);
    }catch(e){postMessage({error:e.message,problem:e.problem,detail:e.detail});}
};
