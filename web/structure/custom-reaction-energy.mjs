export const MAX_REACTION_STATES=24;
const kB=1.380649e-23/1.602176634e-19;
const nfmt=n=>String(+n.toPrecision(12));
const clean=s=>String(s).replace(/[\u0000-\u001f\u007f-\u009f]/g,' ').trim();
const escape=s=>clean(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const bound=(n,min,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
const fail=(code,index)=>{throw Object.assign(new Error(code),{index});};

/**
 * One ordered path; input states include the reservoirs the user chose.
 * For CHE, the base energies must already include the H2 reference at 0 V RHE.
 * The optional correction applies only to matched H+/e- pairs, not bare electrons.
 */
export function calculateCustomReaction({states,mode='state',che,confirmed}={}) {
    if(!Array.isArray(states)||states.length<2||states.length>MAX_REACTION_STATES)fail('states');
    if(!['state','step'].includes(mode))fail('mode');
    const electro=che!=null;
    let U_RHE,U_SHE;
    if(electro) {
        const {T,pH,potential,scale}=che;
        if(!(bound(T,1,5000)&&bound(pH,-5,20)&&bound(potential,-10,10)&&['RHE','SHE'].includes(scale)))fail('potential');
        const shift=kB*T*Math.LN10*pH;
        U_RHE=scale==='RHE'?potential:potential+shift;
        U_SHE=scale==='SHE'?potential:potential-shift;
    }
    const levels=[], steps=[];
    for(const [i,item] of states.entries()){
        const label=typeof item?.label==='string'?clean(item.label):'';
        if(!label||label.length>60)fail('label',i);
        const initial=i===0, entered=mode==='step'&&initial?0:item.energy;
        if(!bound(entered,-1e8,1e8))fail('energy',i);
        const previous=levels.at(-1);
        const pairs=!electro||initial?0:item.pairs;
        if(!bound(pairs,-100,100))fail('pairs',i);
        const total=(previous?.n??0)+pairs;
        const g0=initial?0:mode==='state'?entered-levels[0].entered:previous.g0+entered;
        const g=g0+total*(U_RHE??0);
        levels.push({label,entered,n:total,g0,g});
        if(!initial){
            const delta0=mode==='step'?entered:g0-previous.g0;
            steps.push({i,from:previous.label,to:label,pairs,delta0,delta:delta0+pairs*(U_RHE??0),g});
        }
    }
    if(confirmed!==true)fail('confirm');
    return {mode,levels,steps,...(electro?{che:{...che,U_RHE,U_SHE}}:{})};
}

export function customReactionDat({levels,steps,mode,che}) {
    const dq=s=>JSON.stringify(clean(s));
    return ['# MatHPC | Custom reaction free energy | eV per chosen reaction basis',
        '# input='+mode+'; first relative state is zero; labels are JSON string literals.',
        che?'# CHE at 0 V RHE: matched H+/e- pair consumption adds n*U_RHE; release subtracts it. No automatic balancing.':'# No potential correction; energy values plotted as supplied after referencing.',
        ...(che?['# '+['T','pH','potential','scale','U_RHE','U_SHE'].map(k=>k+'='+che[k]).join(' ')]:[]),
        '# state\tlabel\tentered_G_or_step_dG_eV\tcumulative_pairs\tbase_relative_G_eV\tplotted_relative_G_eV',
        ...levels.map((l,i)=>[i+1,dq(l.label),nfmt(l.entered),nfmt(l.n),nfmt(l.g0),nfmt(l.g)].join('\t')),
        '', '# step\tfrom\tto\tpairs\tbase_dG_eV\tplotted_dG_eV',
        ...steps.map(s=>[s.i,dq(s.from),dq(s.to),nfmt(s.pairs),nfmt(s.delta0),nfmt(s.delta)].join('\t')),
        '# Dashed connectors are not activation barriers.'
    ].join('\n')+'\n';
}

export function customReactionSvg({levels,che},{english=false}={}) {
    const title=english?'Custom reaction free-energy diagram':'自定义反应自由能图';
    const subtitle=english?'Relative G (eV)':'相对自由能 (eV)';
    const caution=english?'Dashed connectors are not activation barriers.':'虚线连接的是反应态，不代表活化能。';
    const vals=levels.flatMap(l=>che?[l.g,l.g0]:[l.g]),lo=Math.min(...vals),hi=Math.max(...vals);
    const pad=Math.max(.12,(hi-lo)*.18),min=lo-pad,max=hi+pad;
    const W=Math.max(800,100+levels.length*115),H=415,left=84,right=W-30,top=91,bottom=320;
    const dx=(right-left)/levels.length,half=dx*.29;
    const x=i=>left+dx*(i+.5), y=v=>bottom-(v-min)/(max-min)*(bottom-top);
    const nodes=[], short=n=>String(+(Math.abs(n)<1e-12?0:n).toPrecision(4));
    const line=(x1,y1,x2,y2,color,weight,dash=false)=>nodes.push('<line x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'" stroke="'+color+'" stroke-width="'+weight+'"'+(dash?' stroke-dasharray="5 5"':'')+'/>');
    const text=(x,y,label,o={})=>nodes.push('<text x="'+x+'" y="'+y+'" font-size="'+(o.size??14)+'" fill="'+(o.color??'#17324b')+'" text-anchor="'+(o.anchor??'middle')+'">'+escape(label)+'</text>');
    text(25,32,title,{size:23,anchor:'start'});
    text(25,64,subtitle,{anchor:'start'});
    if(che)text(right,63,'Base: 0 V RHE  |  Curve: '+short(che.U_RHE)+' V RHE',{anchor:'end'});
    for(let i=0;i<=5;i++){
        const v=min+(max-min)*i/5,yp=y(v);
        line(left,yp,right,yp,'#dbe5ec',1);
        text(left-9,yp+4,short(v),{anchor:'end'});
    }
    if(min<0&&max>0)line(left,y(0),right,y(0),'#91a1b0',1,true);
    for(const key of che?['g0','g']:['g']){
        const gray=key==='g0',color=gray?'#7d8b9d':'#007a70';
        for(const [i,l] of levels.entries()){
            const at=x(i),yp=y(l[key]);
            if(i)line(x(i-1)+half,y(levels[i-1][key]),at-half,yp,color,1.5,true);
            line(at-half,yp,at+half,yp,color,gray?2.5:4,gray);
            if(gray)continue;
            const glyphs=Array.from(l.label),shownParts=[];
            let measure=0;
            for(const g of glyphs){const w=g.codePointAt(0)>255?2:1;if(measure+w>12)break;measure+=w;shownParts.push(g);}
            const shown=shownParts.length<glyphs.length?shownParts.join('')+'…':l.label;
            text(at,yp-9,short(l.g),{color});
            nodes.push('<g><title>'+escape(l.label)+'</title>');
            text(at,348,(i+1)+'. '+shown,{size:12});
            nodes.push('</g>');
        }
    }
    text(W/2,393,caution,{color:'#506376'});
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+W+' '+H+'" width="'+W+'" height="'+H+'" role="img" aria-label="'+(english?'Custom reaction free energy':'自定义反应自由能')+'"><rect width="100%" height="100%" fill="#fff"/><g font-family="Segoe UI, Microsoft YaHei, sans-serif">'+nodes.join('')+'</g></svg>';
}
