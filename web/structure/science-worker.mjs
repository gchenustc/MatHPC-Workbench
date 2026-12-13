import {parsePhonopy,parseVaspPhonon,parsePhononDos,phononGeometry} from './phonon-data.mjs';

async function decode(kind,bytes,options){
    const text=new TextDecoder().decode(bytes);
    if(text.includes('\0'))throw Error('请选择纯文本文件。');
    switch(kind){
        case 'phonon':return /Eigenvectors (?:and eigenvalues of the dynamical matrix|after division by SQRT)/i.test(text)||
            /(?:^|\n)\s*vasp\.\d/i.test(text)||options.outcar?parseVaspPhonon(text):parsePhonopy(text);
        case 'phonon-dos':return parsePhononDos(text);
        case 'phonon-geometry':return phononGeometry(text);
        default:throw Error('未知文件格式。');
    }
}
self.onmessage=async({data:{kind,bytes,options}})=>{
    try{self.postMessage({result:await decode(kind,bytes,options)});}
    catch(e){self.postMessage({error:e.message||String(e),issue:e.issue,subject:e.subject});}
};
