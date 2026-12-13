import {elasticSurface} from './elastic-space.mjs';
self.onmessage=({data:{S,steps}})=>{
    try{
        const mesh=elasticSurface(S,steps);
        const buffers=[mesh.points,mesh.triangles,...Object.values(mesh.values),...Object.values(mesh.directions)];
        self.postMessage({mesh},buffers.map(a=>a.buffer));
    }catch(e){self.postMessage({problem:e.problem||'elasticScale'});}
};
