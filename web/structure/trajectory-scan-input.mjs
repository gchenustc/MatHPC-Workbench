// The worker may be serving the viewer and several analyses at the same
// time. Cancel just this wait, never the reader. Keep a rejection handler
// on the abandoned I/O and at most one abort listener per sequential scan.
export function scanInput(signal,load) {
    signal?.throwIfAborted();
    const input=load();
    if (!signal || typeof input?.then!=='function') return input;
    return new Promise((resolve,reject)=>{
        const cancel=()=>reject(signal.reason);
        const done=(settle,value)=>{
            signal.removeEventListener('abort',cancel);
            settle(value);
        };
        Promise.resolve(input).then(value=>done(resolve,value),error=>done(reject,error));
        // A source may cancel synchronously while starting the request.
        if (signal.aborted) cancel();
        else signal.addEventListener('abort',cancel,{once:true});
    });
}
