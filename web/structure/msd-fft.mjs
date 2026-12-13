// FFT autocorrelation of a zero-padded Cartesian displacement series.
export function makeLagAccumulator(length,{correlation=false}={}) {
    let size = 1;
    while (size < 2*length) size *= 2;
    const bitReverse = new Uint32Array(size);
    for (let i=1;i<size;i++) bitReverse[i] = (bitReverse[i>>>1]>>>1)+(i&1)*size/2;
    const cosine = new Float64Array(size/2), sine = new Float64Array(size/2);
    for (let i=0;i<cosine.length;i++) {
        const phase = 2*Math.PI*i/size;
        cosine[i] = Math.cos(phase); sine[i] = Math.sin(phase);
    }
    const real = new Float64Array(size), imaginary = new Float64Array(size), squares = new Float64Array(length+1);
    function transform(inverse) {
        for (let i=0;i<size;i++) {
            const j = bitReverse[i];
            if (j <= i) continue;
            const a = real[i], b = imaginary[i];
            real[i] = real[j]; imaginary[i] = imaginary[j]; real[j] = a; imaginary[j] = b;
        }
        for (let width=2;width<=size;width*=2) {
            const half = width/2, step = size/width;
            for (let offset=0;offset<size;offset+=width) for (let i=0;i<half;i++) {
                const a = offset+i, b = a+half, phase = i*step;
                const cos = cosine[phase], sin = inverse ? sine[phase] : -sine[phase];
                const r = cos*real[b]-sin*imaginary[b], q = sin*real[b]+cos*imaginary[b];
                real[b] = real[a]-r; imaginary[b] = imaginary[a]-q;
                real[a] += r; imaginary[a] += q;
            }
        }
    }
    return (history,axis,output) => {
        const stride=correlation ? 1 : 3;
        const origin = history[axis];
        let mean = 0;
        for (let i=0;i<length;i++) mean += (history[i*stride+axis]-origin)/length;
        real.fill(0); imaginary.fill(0);
        for (let i=0;i<length;i++) {
            const value = history[i*stride+axis]-origin-mean;
            real[i] = value;
            squares[i+1] = squares[i]+value*value;
        }
        transform(false);
        for (let i=0;i<size;i++) real[i] = real[i]*real[i]+imaginary[i]*imaginary[i];
        imaginary.fill(0); transform(true);
        if(correlation){
            // The padded transform gives linear, not circular, lag sums.
            // Normalize by lag-zero energy, including the finite-window taper.
            if(!(real[0]>0) || !Number.isFinite(real[0]))return output.fill(NaN);
            for(let lag=0;lag<output.length;lag++)output[lag]=real[lag]/real[0];
            return output;
        }
        output[0] = 0;
        for (let lag=1;lag<length;lag++) {
            const energy = squares[length-lag]+squares[length]-squares[lag]-2*real[lag]/size;
            output[lag] = Math.max(0,energy)/(length-lag);
        }
        // Direct sums avoid subtracting full-trajectory energies at both numerically sensitive ends.
        const direct = lag => {
            let energy = 0;
            for (let i=0;i<length-lag;i++) energy += (history[(i+lag)*3+axis]-history[i*3+axis])**2;
            output[lag] = energy/(length-lag);
        };
        for (let lag=1;lag<Math.min(9,length);lag++) direct(lag);
        for (let lag=Math.max(9,length-8);lag<length;lag++) direct(lag);
        return output;
    };
}
