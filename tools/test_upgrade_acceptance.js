// Offline MatHPC acceptance gate. Node 22+. See docs/upgrade-acceptance.md.
'use strict';

const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const {parseArgs} = require('node:util');

const root = path.resolve(__dirname, '..');
const {values} = parseArgs({options: {browser: {type: 'string'}, package: {type: 'string'}}});
const suites = [
    'job_diagnostics', 'restart_preview', 'case_comparability', 'trajectory_stitch', 'research_handoff',
    'job_notices', 'scheduler', 'case_workflow', 'campaign', 'research', 'result_review', 'plot_archive',
    'lammps_topology', 'lammps_context', 'lammps_settings', 'lammps_thermo', 'lammps_properties',
    'structure_md', 'structure_visual', 'geometry_edit', 'md_stream', 'movies', 'scientific_locale'
];

// In particular, don't inherit stale flow selectors, screenshot destinations,
// RDT_DATA (which exempts a package privacy check), or sandbox overrides.
const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(RDT_|NODE_TEST_)/i.test(k)));
function run(label, args, extra = {}) {
    console.log('Checking ' + label + ' ...');
    const child = spawnSync(process.execPath, args, {
        cwd: root, env: {...clean, ...extra}, windowsHide: true, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024
    });
    if (child.error) throw child.error;
    if (child.status !== 0) {
        process.stderr.write(child.stdout + child.stderr);
        throw Error(label + ' failed (' + (child.signal || child.status) + ')');
    }
    return child.stdout;
}

// Node can silently ignore one missing file when other test paths match.
const files = suites.map(s => 'tools/test_' + s + '.js');
for (const file of files) {
    const stat = fs.statSync(path.join(root,file), {throwIfNoEntry:false});
    assert.ok(stat?.isFile() && stat.size, 'Missing or empty required test: ' + file);
}
const unit = run('unit tests', ['--test', '--test-concurrency=4', '--test-reporter=tap', ...files]);
const counts = Object.fromEntries([...unit.matchAll(/^# (tests|pass|fail|cancelled|skipped|todo) (\d+)\r?$/gm)]
    .map(([,k,n]) => [k, Number(n)]));
assert.ok(counts.tests >= suites.length && counts.tests === counts.pass &&
    ['fail','cancelled','skipped','todo'].every(k => counts[k] === 0), JSON.stringify(counts));
console.log('PASS: ' + counts.pass + ' tests in ' + suites.length + ' suites, none skipped.');

if (values.browser !== undefined) {
    assert.ok(values.browser.trim(), '--browser needs a local Chromium executable');
    const phase = {RDT_PHASE3_ONLY: '1'};
    for (const [label, env, marker] of [
        ['upgrades 2-6', {...phase, RDT_UPGRADES_ONLY: '1'}, 'PASS upgrades 2-6:'],
        ['LAMMPS', {RDT_LAMMPS_ONLY: '1'}, 'LAMMPS log, DAT, trajectory and bond source workflow passed'],
        ['research', phase, 'PASS phase 3:'],
        ['campaign', {...phase, RDT_FLOWS_ONLY: 'campaign'}, 'PASS: batch UI'],
        ['timeline', {...phase, RDT_FLOWS_ONLY: 'timeline'}, 'PASS local timeline']
    ]) {
        const log = run(label, ['tools/test_structure_live.js', path.resolve(values.browser)], env);
        assert.ok(log.includes(marker), label + ' did not finish its own flow: ' + log.slice(-500));
        console.log(log.trim());
    }
} else console.log('Browser checks NOT RUN (supply --browser).');

if (values.package !== undefined) {
    assert.ok(values.package.trim(), '--package needs a separate existing build folder');
    const log = run('desktop package', ['tools/test_package.js'], {RDT_PACKAGE_OUT: path.resolve(values.package)});
    const result = log.match(/RESULT: [1-9]\d* passed, 0 failed/);
    assert.ok(result, log.slice(-500));
    console.log(result[0]);
} else console.log('Package checks NOT RUN (supply --package).');
