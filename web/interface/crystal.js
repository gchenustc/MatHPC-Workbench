// An illustrative zinc-blende cell. Positions are generated in fractional
// coordinates. The preview is completely local and never opens a user file.
(() => {
    'use strict';
    const atoms=[],bonds=[],edges=[];
    for(const x of [0,2,4]) for(const y of [0,2,4]) for(const z of [0,2,4])
        if ((x+y+z)%4===0) atoms.push([x-2,y-2,z-2,0]);
    for (const x of [-1,1]) for(const y of [-1,1]) for(const z of [-1,1])
        if(x*y*z<0) atoms.push([x,y,z,1]);
    atoms.forEach(([x,y,z],i)=>{
        for(let j=0;j<i;j++){
            const [a,b,c]=atoms[j],r=(x-a)**2+(y-b)**2+(z-c)**2;
            if (r===3) bonds.push([i,j]);
            if (r===16 && x*y*z*a*b*c) edges.push([i,j]);
        }
    });
    function attach(canvas) {
        const ctx=canvas.getContext('2d');
        if (!ctx) return ()=>{};
        const reduce=matchMedia('(prefers-reduced-motion: reduce)');
        const pose={x:-.38,y:.62};
        let pointer,raf=0,pitch=pose.x,yaw=pose.y,fromX=pitch,fromY=yaw,start=0,duration=0;
        const spriteCache=new Map();
        function sprite(type){
            if(spriteCache.has(type))return spriteCache.get(type);
            const ball=document.createElement('canvas');
            ball.width=ball.height=160;
            const brush=ball.getContext('2d');
            brush.beginPath();brush.arc(80,80,79,0,Math.PI*2);brush.clip();
            const base=brush.createRadialGradient(49,39,0,80,80,86);
            const shades=type ? ['#fcffff','#ccfff5','#34dfd4','#0da5aa','#095986','#55cbe8'] :
                ['#ffffff','#f2f8ff','#aecbff','#6487ed','#233e9b','#688aed'];
            [.015,.115,.37,.69,.865,1].forEach((offset,i)=>base.addColorStop(offset,shades[i]));
            brush.fillStyle=base;brush.fillRect(0,0,160,160);
            const spec=brush.createRadialGradient(45,39,0,45,39,30);
            spec.addColorStop(0,'#ffffff');spec.addColorStop(.25,'#ffffffb8');spec.addColorStop(1,'#ffffff00');
            brush.fillStyle=spec;brush.fillRect(0,0,160,160);
            spriteCache.set(type,ball);return ball;
        }
        function draw(){
            const w=canvas.clientWidth,h=canvas.clientHeight;
            if(!w || !h)return;
            const ratio=Math.min(2.5,window.devicePixelRatio || 1);
            if(canvas.width!==Math.round(w*ratio) || canvas.height!==Math.round(h*ratio)){
                canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
            }
            ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
            ctx.clearRect(0,0,w,h);
            const radius=Math.min(w/8.3,h/8.12);
            const sx=Math.sin(pitch),cx=Math.cos(pitch),sy=Math.sin(yaw),cy=Math.cos(yaw);
            const pts=atoms.map(([x,y,z,type])=>{
                const rotated=x*sy+z*cy,depth=y*sx+rotated*cx;
                const k=radius/(1-.045*depth);
                return {x:w*.50+k*(x*cy-z*sy),y:h*.50-k*(y*cx-rotated*sx),
                    z:depth,r:k*(type ? .52 : .36),type};
            });
            ctx.lineCap='round';
            function line(a,b,paint,width){
                ctx.strokeStyle=paint;ctx.lineWidth=width;
                ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
            }
            // Fine unit-cell edges and rods are split in depth order so the
            // foreground balls occlude their connectors as the model turns.
            const parts=pts.map(p=>({z:p.z,paint(){
                ctx.globalAlpha=Math.min(1,.92+p.z*.072);
                ctx.drawImage(sprite(p.type),p.x-p.r,p.y-p.r,p.r*2,p.r*2);
                ctx.globalAlpha=1;
            }}));
            function wire([i,j],boundary){
                const a=pts[i],b=pts[j],dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
                if(len<1)return;
                const width=boundary ? 1 : Math.max(2,radius*.148);
                let color='#96dafa63';
                if(!boundary){
                    const offset=width*.5/len;
                    color=ctx.createLinearGradient(a.x-dy*offset,a.y+dx*offset,a.x+dy*offset,a.y-dx*offset);
                    color.addColorStop(0,'#416fa9');color.addColorStop(.32,'#89bdd9');
                    color.addColorStop(.66,'#d4fcff');color.addColorStop(1,'#719bda');
                }
                const begin=(a.r-width*.3)/len,finish=1-(b.r-width*.3)/len;
                if(begin>=finish)return;
                const at=t=>({x:a.x+dx*t,y:a.y+dy*t,z:a.z+(b.z-a.z)*t});
                const count=boundary ? 8 : 4;
                let prev=at(begin);
                for(let n=1;n<=count;n++){
                    const p=prev,q=at(begin+(finish-begin)*n/count);
                    parts.push({z:(p.z+q.z)/2,paint:()=>line(p,q,color,width)});
                    prev=q;
                }
            }
            for (const pair of edges) wire(pair,true);
            for (const pair of bonds) wire(pair,false);
            parts.sort((a,b)=>a.z-b.z).forEach(piece=>piece.paint());
        }
        function frame(now){
            raf=0;
            if (!canvas.isConnected)return;
            if (duration) {
                const t=reduce.matches ? 1 : Math.min(1,Math.max(0,(now-start)/duration));
                const v=(1-t)**3;
                yaw=pose.y+(fromY-pose.y)*v;pitch=pose.x+(fromX-pose.x)*v;
                if(t<1)schedule();else duration=0;
            }
            draw();
        }
        function schedule(){if(!raf)raf=requestAnimationFrame(frame);}
        function reset(time){
            fromX=pitch;fromY=yaw;start=performance.now();duration=time;schedule();
        }
        canvas.onpointerdown=event=>{
            if(pointer || !event.isPrimary || event.button!==0)return;
            duration=0;canvas.setPointerCapture(event.pointerId);
            pointer={id:event.pointerId,x:event.clientX,y:event.clientY,yaw,pitch};
            canvas.classList.add('is-turning');
        };
        canvas.onpointermove=event=>{
            if(pointer?.id!==event.pointerId)return;
            const speed=3.1/Math.max(125,canvas.clientHeight);
            yaw=pointer.yaw+(event.clientX-pointer.x)*speed;
            pitch=pointer.pitch+(event.clientY-pointer.y)*speed;
            schedule();
        };
        canvas.onlostpointercapture=()=>{pointer=null;canvas.classList.remove('is-turning');};
        canvas.ondblclick=()=>reset(320);
        canvas.onkeydown=event=>{
            const axis={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[event.key];
            if(axis) {
                event.preventDefault();duration=0;yaw+=axis[0]*.14;pitch+=axis[1]*.14;schedule();
            } else if(event.key==='Home' || event.key==='Enter'){
                event.preventDefault();reset(285);
            }
        };
        const resize=new ResizeObserver(schedule);
        resize.observe(canvas);
        if (!reduce.matches){yaw-=.33;pitch+=.11;reset(690);}
        draw();
        return ()=>{cancelAnimationFrame(raf);resize.disconnect();spriteCache.clear();};
    }
    window.rdtCrystal=Object.freeze({attach});
})();
