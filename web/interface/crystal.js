// Small local crystal illustrations. Coordinates are in quarter cell units.
// No user data or network requests. Radius and color are illustrative.
(() => {
    'use strict';
    const cells=[
        {name:'ZnS',bond2:3,radii:[.39,.54]},
        {name:'NaCl',bond2:4,radii:[.35,.52]},
        {name:'CsCl',bond2:12,radii:[.49,.74]}
    ];
    function model(cell){
        const atoms=[],bonds=[],edges=[];
        for(const x of [-2,0,2])for(const y of [-2,0,2])for(const z of [-2,0,2]){
            const faceLattice=(x+y+z+6)%4===0;
            if(cell.name==='NaCl')atoms.push([x,y,z,faceLattice?1:0]);
            else if(cell.name==='ZnS'?faceLattice:x*y*z!==0)atoms.push([x,y,z,0]);
        }
        if(cell.name==='CsCl')atoms.push([0,0,0,1]);
        if(cell.name==='ZnS')for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1])
            if(x*y*z<0)atoms.push([x,y,z,1]);
        atoms.forEach(([x,y,z],i)=>{
            for(let j=0;j<i;j++){
                const [a,b,c]=atoms[j],r=(x-a)**2+(y-b)**2+(z-c)**2;
                if(r===cell.bond2)bonds.push([i,j]);
                if(r===16 && Math.abs(x*y*z*a*b*c)===64 && cell.name!=='NaCl')edges.push([i,j]);
            }
        });
        return {atoms,bonds,edges,radii:cell.radii};
    }
    // The illumination is constant in camera space. Bake the hemisphere
    // normals, softbox, fill and grazing light once for all future redraws.
    const sprites=[];
    function sprite(type){
        if(sprites[type])return sprites[type];
        const ball=document.createElement('canvas'),n=128;
        ball.width=ball.height=n;
        const brush=ball.getContext('2d'),image=brush.createImageData(n,n);
        const base=type?[36,218,201]:[135,172,251],shadow=type?[5,50,89]:[24,39,100];
        for(let y=0;y<n;y++)for(let x=0;x<n;x++){
            const i=4*(y*n+x),u=(x+.5-n/2)/(n/2-1),v=(y+.5-n/2)/(n/2-1);
            const d=Math.hypot(u,v);
            if(d>1)continue;
            const z=Math.sqrt(1-d*d),lit=-.52*u-.62*v+.59*z;
            const broad=Math.max(0,-.338*u-.435*v+.835*z);
            const highlight=138*broad**114+45*broad**12;
            const rim=(1-z)**2.6*(.55+Math.max(0,.62*u+.76*v));
            const light=Math.min(1,.08+.89*Math.max(0,lit*.72+.28)+.06*z);
            for(let c=0;c<3;c++)image.data[i+c]=shadow[c]*(1-light)+base[c]*light+highlight+rim*(c===0?75:143);
            image.data[i+3]=255*Math.min(1,(1-d)*n/2);
        }
        brush.putImageData(image,0,0);sprites[type]=ball;
        return ball;
    }
    // Cache a few depth levels instead of creating a filter layer per atom per frame.
    function tone(type,z){
        const level=Math.max(0,Math.min(6,Math.round(-z*1.7)));
        if(!level)return sprite(type);
        const index=type+level*2;
        if(!sprites[index]){
            const tile=document.createElement('canvas'),light=tile.getContext('2d');
            tile.width=tile.height=128;
            light.filter='brightness('+(1-level*.037)+')';
            light.drawImage(sprite(type),0,0);
            sprites[index]=tile;
        }
        return sprites[index];
    }
    function attach(canvas){
        const ctx=canvas.getContext('2d');
        if (!ctx) return ()=>{};
        const limited=()=>window.rdtQuick.limited();
        const cycle=canvas.parentElement.querySelector('#modelSwitch');
        let cell=0,scene=model(cells[0]);
        const pose={x:-.38,y:.62};
        let pointer,raf=0,pitch=pose.x,yaw=pose.y,fromX=pitch,fromY=yaw,start=0,duration=0;
        function draw(){
            const w=canvas.clientWidth,h=canvas.clientHeight;
            if(!w || !h)return;
            const ratio=Math.min(2.5,window.devicePixelRatio || 1);
            if(canvas.width!==Math.round(w*ratio) || canvas.height!==Math.round(h*ratio)){
                canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
            }
            ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
            ctx.clearRect(0,0,w,h);
            const {atoms,bonds,edges,radii}=scene;
            const radius=Math.min(w/8.8,h/8.28);
            const sx=Math.sin(pitch),cx=Math.cos(pitch),sy=Math.sin(yaw),cy=Math.cos(yaw);
            const pts=atoms.map(([x,y,z,type])=>{
                const rotated=x*sy+z*cy,depth=y*sx+rotated*cx;
                const k=radius/(1-.045*depth);
                return {x:w*.50+k*(x*cy-z*sy),y:h*.50-k*(y*cx-rotated*sx),
                    z:depth,r:k*radii[type],type};
            });
            ctx.lineCap='round';
            function line(a,b,paint,width){
                ctx.strokeStyle=paint;ctx.lineWidth=width;
                ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
            }
            // Fine unit-cell edges and rods are split in depth order so the
            // foreground balls occlude their connectors as the model turns.
            const parts=pts.map(p=>({z:p.z,paint(){
                ctx.drawImage(tone(p.type,p.z),p.x-p.r,p.y-p.r,p.r*2,p.r*2);
            }}));
            function wire([i,j],boundary){
                const a=pts[i],b=pts[j],dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
                if(len<1)return;
                const width=boundary ? 1.12 : Math.max(2.1,radius*.16);
                let color='#a5e5ff92';
                if(!boundary){
                    const offset=width*.5/len;
                    color=ctx.createLinearGradient(a.x-dy*offset,a.y+dx*offset,a.x+dy*offset,a.y-dx*offset);
                    color.addColorStop(0,'#2b598b');color.addColorStop(.27,'#779fce');
                    color.addColorStop(.61,'#cdf9fe');color.addColorStop(.75,'#a1ddeb');color.addColorStop(1,'#4474a9');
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
                const t=limited() ? 1 : Math.min(1,Math.max(0,(now-start)/duration));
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
        const gentleEntry=()=>{
            if(!limited()){yaw-=.26;pitch+=.09;reset(610);}
            else {duration=0;yaw=pose.y;pitch=pose.x;schedule();}
        };
        if(cycle)cycle.onclick=()=>{
            cell=(cell+1)%cells.length;
            scene=model(cells[cell]);
            cycle.querySelector('#modelName').textContent=cells[cell].name;
            pitch=pose.x;yaw=pose.y;gentleEntry();
        };
        gentleEntry();
        draw();
        return ()=>{cancelAnimationFrame(raf);resize.disconnect();if(cycle)cycle.onclick=null;};
    }
    window.rdtCrystal=Object.freeze({attach});
})();
