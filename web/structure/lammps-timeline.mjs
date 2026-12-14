const femtoseconds = {real:1,metal:1e3,si:1e15,cgs:1e15,electron:1,micro:1e9,nano:1e6};

export function lammpsClock(unitStyle) {
    if (unitStyle==='lj') return {unit:'τ',factor:1};
    return Object.hasOwn(femtoseconds,unitStyle) ? {unit:'fs',factor:femtoseconds[unitStyle]} : null;
}

// Only validated, complete dump frames enter this index. Equal steps in a
// segment are ambiguous, even when one of them happens to have a closer time.
export function createLammpsTimeline() {
    const steps = [], times = [], segments = [];
    function append(step, time, units, newHeader=false) {
        const index = steps.length;
        let segment = segments.at(-1);
        if (!segment || newHeader || step < steps[index - 1] || segment.units !== units ||
            (time !== undefined && segment.lastTime !== undefined && time < segment.lastTime)) {
            segment = {start:index, end:index, units};
            segments.push(segment);
        } else if (step===steps[index-1] || (time!==undefined && time===segment.lastTime)) {
            // Equal readings still share a log-matching segment (ambiguous
            // step), but cannot demonstrate continuous physical motion.
            (segment.repeats??=[]).push(index);
        }
        segment.end = index;
        if (time !== undefined) segment.lastTime = time;
        steps.push(step);
        times.push(time);
    }
    function snapshot() {
        const count = steps.length, segmentCount = segments.length;
        function getLammpsSegments() {
            return segments.slice(0, segmentCount).map(({start, end, units, repeats}, id) => {
                end = Math.min(end, count - 1);
                return {id, start, end, count:end - start + 1, firstStep:steps[start], lastStep:steps[end],
                    firstTime:times[start], lastTime:times[end], units,
                    continuityBreaks:repeats?.filter(index=>index<=end)??[]};
            });
        }
        function matchLammpsRecord(segmentId, record) {
            if (!Number.isInteger(segmentId) || segmentId < 0 || segmentId >= segmentCount)
                return {status:'choose-segment'};
            if (!Number.isSafeInteger(record?.step)) return {status:'no-step'};
            const {start, end, units} = segments[segmentId];
            const logUnits = record.units?.toLowerCase();
            const dumpUnits = units || record.trajectoryUnits?.toLowerCase();
            if (dumpUnits && logUnits && dumpUnits !== logUnits) return {status:'units-conflict'};
            const last = Math.min(end, count - 1);
            let left = start, right = last + 1;
            while (left < right) {
                const middle = Math.floor((left + right) / 2);
                if (steps[middle] < record.step) left = middle + 1;
                else right = middle;
            }
            if (left > last || steps[left] !== record.step) {
                const previous = left > start ? record.step - steps[left - 1] : Infinity;
                const next = left <= last ? steps[left] - record.step : Infinity;
                const nearest = previous < next ? left - 1 : left;
                if (previous === next ||
                    (nearest > start && steps[nearest - 1] === steps[nearest]) ||
                    (nearest < last && steps[nearest + 1] === steps[nearest])) return {status:'no-frame'};
                return {status:'no-frame', nearestIndex:nearest, nearestStep:steps[nearest]};
            }
            if (left < last && steps[left + 1] === record.step) return {status:'ambiguous-step'};
            if (Number.isFinite(record.time) && Number.isFinite(times[left])) {
                if (!dumpUnits || !logUnits) return {status:'unknown-time-units'};
                const printed=Number.isFinite(record.timeTolerance) && record.timeTolerance > 0 ? record.timeTolerance : 0;
                const tolerance = printed + 8 * Number.EPSILON * Math.max(Math.abs(record.time), Math.abs(times[left]));
                if (Math.abs(times[left] - record.time) > tolerance) return {status:'time-conflict'};
            }
            return {status:'matched', index:left};
        }
        return {getLammpsSegments, matchLammpsRecord};
    }
    return {append, snapshot};
}
