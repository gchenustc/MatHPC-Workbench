import test from 'node:test';
import assert from 'node:assert/strict';
import {parseCp2kVibrationLog,parseMoldenVibration,joinVibrationData,vibrationDat} from '../web/structure/cp2k-vibration.mjs';

// Hand-written modes. Only segment 1 shares the complete ordered frequency list.
const log=[' PROGRAM STARTED AT 1',' VIB| Frequency (cm^-1)   620 750.01',' VIB| IR int (KM/Mole)   8.25 1.5',
    ' PROGRAM STARTED AT 2',' VIB| Frequency (cm^-1)   -322 -333',' VIB| IR int (KM/Mole)   0.25 0.3',''].join('\n');
const molden=['[Molden Format]','[FREQ]','620','750','[FR-COORD]','H 0 0 0','[FR-NORM-COORD]',
    'vibration 1','0.5 0 0','vibration 2','0 0.5 0',''].join('\n');

test('CP2K vibration: overlapping data preserve the actual matched log segment, not the final one',()=>{
    const groups=parseCp2kVibrationLog(log),modes=parseMoldenVibration(molden);
    for(const [order,segment] of [[groups,1],[[...groups].reverse(),2]]){
        const joined=joinVibrationData(modes,order);
        assert.equal(joined.logSegment,segment);
        assert.deepEqual(joined.rows.map(r=>[r.frequency,r.intensity]),[[620,8.25],[750,1.5]]);
        const file=vibrationDat(joined.rows,'motion.mol | series.out',true,joined.logSegment);
        assert.ok(file.includes('# log_segment '+segment+'\n'));
        assert.match(file,/1\t620\t0\t8.25\tkm\/mol/);
    }
    assert.throws(()=>joinVibrationData(modes,[groups[0],groups[0]]),/唯一/);
    assert.throws(()=>joinVibrationData(modes,[groups[1]]),/唯一/);
    assert.doesNotMatch(vibrationDat(modes.rows,'motion.mol',false),/log_segment|series\.out/);
    assert.equal(modes.rows[0].intensity,undefined);
});
