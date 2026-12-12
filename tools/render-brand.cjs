// Run RDT_DESIGN_ONLY with RDT_RENDER_BRAND=1. Rasterize the same vector
// mark the in-app navigation uses, without a network or font dependency.
const fs=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');
module.exports=async cdp=>{
    const sizes=[16,20,24,32,40,48,64,96,128,256];
    const layers=await cdp.eval('(async()=>{'+
        'const svg=decodeURIComponent(rdtSymbols.logo.split(",")[1]);const result=[];'+
        'for (const n of '+JSON.stringify(sizes)+'){'+
        'const image=new Image(),canvas=document.createElement("canvas");canvas.width=canvas.height=n;'+
        'const source=svg.replace(/(width|height)="64"/g,(_,key)=>key+\'="\'+n+\'"\');'+
        'image.src="data:image/svg+xml,"+encodeURIComponent(source);await image.decode();'+
        'canvas.getContext("2d").drawImage(image,0,0,n,n);result.push(canvas.toDataURL("image/png").split(",")[1]);}return result;})()');
    const frames=layers.map(s=>Buffer.from(s,'base64'));
    const header=Buffer.alloc(6+16*frames.length);
    header.writeUInt16LE(1,2);
    header.writeUInt16LE(frames.length,4);
    let pos=header.length;
    for(const [i,frame] of frames.entries()){
        const w=sizes[i],k=6+16*i;
        assert.equal(frame.readUInt32BE(16),w);
        assert.equal(frame.readUInt32BE(20),w);
        header[k]=header[k+1]=w===256?0:w;
        header.writeUInt16LE(1,k+4);header.writeUInt16LE(32,k+6);
        header.writeUInt32LE(frame.length,k+8);header.writeUInt32LE(pos,k+12);
        pos+=frame.length;
    }
    const dir=path.join(__dirname,'..','web','interface');
    await fs.writeFile(path.join(dir,'mathpc.ico'),Buffer.concat([header,...frames]));
    await fs.writeFile(path.join(dir,'mathpc.png'),frames.at(-1));
    await fs.writeFile(path.join(dir,'tray.png'),frames[0]);
    console.log('Desktop brand icon sizes:',sizes.join(', '));
};
