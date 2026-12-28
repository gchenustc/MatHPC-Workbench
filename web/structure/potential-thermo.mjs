// Harmonic vibrational thermodynamics for phonon frequencies supplied in THz.
// Energies are per input spectrum and use the quantum oscillator including ZPE.
const PLANCK_EV_THz=6.62607015e-34*1e12/1.602176634e-19;
const BOLTZMANN_EV_K=1.380649e-23/1.602176634e-19;

function finiteNonnegative(value,name){
  if(typeof value!=='number'||!Number.isFinite(value)||value<0)
    throw new TypeError(`${name} must be a finite non-negative number`);
  return value;
}
function spectrumInput(frequenciesTHz,temperatureK,cutoffTHz){
  if(!Array.isArray(frequenciesTHz))throw new TypeError('frequenciesTHz must be an array');
  finiteNonnegative(temperatureK,'temperatureK');
  finiteNonnegative(cutoffTHz,'cutoffTHz');
  for(const frequency of frequenciesTHz){
    if(typeof frequency!=='number'||!Number.isFinite(frequency))
      throw new TypeError('frequenciesTHz entries must be finite numbers');
  }
}
function compensated(values){
  let sum=0,correction=0;
  for(const value of values){
    const adjusted=value-correction,next=sum+adjusted;
    correction=(next-sum)-adjusted;
    sum=next;
  }
  return sum;
}

/**
 * Sum harmonic-oscillator properties for one phonon spectrum.
 * Positive modes at or below cutoffTHz are excluded; negative modes are counted
 * separately as imaginary. Included modes are strictly greater than cutoffTHz.
 */
export function vibrationThermo(frequenciesTHz,temperatureK,{cutoffTHz=0.05}={}){
  spectrumInput(frequenciesTHz,temperatureK,cutoffTHz);
  let included=0,imaginary=0,excluded=0;
  const zpeTerms=[],freeTerms=[],entropyTerms=[],heatTerms=[];
  for(const frequency of frequenciesTHz){
    if(frequency<0){imaginary++;continue;}
    if(frequency<=cutoffTHz){excluded++;continue;}
    included++;
    const quantum=PLANCK_EV_THz*frequency,zpe=quantum/2;
    zpeTerms.push(zpe);
    if(temperatureK===0){freeTerms.push(zpe);continue;}
    const thermal=BOLTZMANN_EV_K*temperatureK;
    const x=quantum/thermal;
    if(thermal===0||x===Infinity){freeTerms.push(zpe);continue;}
    if(x===0){
      const logX=Math.log(quantum)-Math.log(thermal);
      freeTerms.push(thermal*logX);
      entropyTerms.push(BOLTZMANN_EV_K*(1-logX));
      heatTerms.push(BOLTZMANN_EV_K);
      continue;
    }
    if(x<1e-4){
      const x2=x*x,x4=x2*x2,x6=x4*x2,logX=Math.log(x);
      freeTerms.push(thermal*(logX+x2/24-x4/2880+x6/181440));
      entropyTerms.push(BOLTZMANN_EV_K*(1-logX+x2/24-x4/960+x6/36288));
      heatTerms.push(BOLTZMANN_EV_K*(1-x2/12+x4/240-x6/6048));
      continue;
    }
    // oneMinusExp is accurate when x is small. The same form avoids exp(x)
    // overflow for low temperature and keeps the classical limit well behaved.
    const oneMinusExp=-Math.expm1(-x);
    const occupationNumerator=Math.exp(-x);
    const occupation=occupationNumerator/oneMinusExp;
    freeTerms.push(zpe+thermal*Math.log(oneMinusExp));
    entropyTerms.push(BOLTZMANN_EV_K*(x*occupation-Math.log(oneMinusExp)));
    const xOverOneMinus=x/oneMinusExp;
    heatTerms.push(BOLTZMANN_EV_K*xOverOneMinus*xOverOneMinus*occupationNumerator);
  }
  return {zpe:compensated(zpeTerms),freeEnergy:compensated(freeTerms),
    entropy:compensated(entropyTerms),heatCapacity:compensated(heatTerms),
    included,imaginary,excluded};
}

/** Average equal-weight q-point spectra for each requested temperature. */
export function thermoTable(spectra,temperatures,{cutoffTHz=0.05}={}){
  if(!Array.isArray(spectra)||spectra.length===0||!Array.isArray(temperatures))
    throw new TypeError('spectra must be a non-empty array and temperatures must be an array');
  finiteNonnegative(cutoffTHz,'cutoffTHz');
  const columns=['temperature_K','zpe_eV_per_spectrum','free_energy_eV_per_spectrum',
    'entropy_eV_per_K_per_spectrum','heat_capacity_eV_per_K_per_spectrum',
    'included_modes_per_spectrum','imaginary_modes_per_spectrum','excluded_modes_per_spectrum'];
  const rows=temperatures.map(temperature=>{
    finiteNonnegative(temperature,'temperatureK');
    const results=spectra.map(spectrum=>vibrationThermo(spectrum,temperature,{cutoffTHz}));
    const average=key=>compensated(results.map(result=>result[key]))/results.length;
    return [temperature,average('zpe'),average('freeEnergy'),average('entropy'),average('heatCapacity'),
      average('included'),average('imaginary'),average('excluded')];
  });
  return {columns,rows};
}
