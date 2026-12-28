# MatHPC Workbench illustrated user guide

[简体中文](使用手册.md) · **English** · [README](../README.md)

**MatHPC Workbench 0.1.0** · Use the task atlas to find a workflow. Upgrading from an older version? Check [Installation and updates](#upgrade) first.

[Install or upgrade](#upgrade) · [Full contents](#contents) · [Troubleshooting](#help) · [Benchmark results](#potential-checks)

**Read offline.** Download the [bilingual guide ZIP](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v0.1.0/MatHPC-Workbench-Guide-0.1.0.zip) and its [SHA-256](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v0.1.0/MatHPC-Workbench-Guide-0.1.0.zip.sha256). Verify the ZIP, extract the entire folder and open `English.html`. Press `/` to search. Keep the `images` folder alongside the HTML files. Links marked ↗ need a connection.

<a name="workbench-256"></a>

## From input setup to checking results

[Open the task atlas](#task-atlas) · [Try an ML potential](#energy-290) · [Verify outputs](#calculation-review-281)

**You can start without a structure.** Choose CP2K, VASP or LAMMPS in **Overview → Calculation input** and draft the control files. Already have results? Jump to step 4.

| Action | What to look for | If something looks wrong |
| --- | --- | --- |
| 01 [Enter parameters](#control-first) | The **Controls only** badge and a preview for each file. | If you see only a script, check the list of files to supply. |
| 02 [Choose a structure or frame](#calculation-input-builders) | The atom order and cell in the preview match your chosen frame. | Use [Structure Workbench](#lammps) to map types or confirm trajectory units. |
| 03 [Check forces offline](#energy-290) | Select the atom with the largest force to inspect its direction and components. | Check [atomic distances](#bonds-measure) and [periodic boundaries](#periodic) before comparing the two models. |
| 04 [Review a completed run](#calculation-review-281) | Choose a run receipt and actual outputs to compare settings with recorded results. | Trace [velocity samples](#cp2k-velocity-interval-check), [energy grids](#vasp-dos-grid-check) or [pressure tensors](#lammps-pressure-check) to their source lines. |

**Where do changes go?** Previews and model checks stay on your computer. Exporting a ZIP saves inputs. Run the target solver separately. Uploads, remote saves and job cancellations affect the selected server. Check the connection and directory first.

<a name="task-atlas"></a>

### Task atlas

| Task | Start here | Check your work |
| --- | --- | --- |
| [Prepare inputs](#calculation-input-builders) | Choose a task before opening advanced controls. | Find a setting you changed in the preview. Check the file, value and units. |
| [Try an ML potential](#energy-290) | Run a single point on a small structure. | Verify the model version, atom count and site with the largest force. |
| [Compare structures](#compare) | Select sources and frames for A and B. | Check species order and site matching before interpreting displacements. |
| [Orient a structure](#view) | Pick a viewing side and an up direction. | Check the projected right and up directions for a skewed cell. |
| [Verify outputs](#calculation-review-281) | Compare settings with recorded results. | Follow suspect values back to the source. Check the segment, step and units. |
| [Use terminal tabs](#terminal) | Open a terminal for each working directory. | Check the active tab and run `pwd` there before issuing commands. |

<a name="task-finder"></a>

### Find a task

| Goal | Go to |
| --- | --- |
| Choose what to save | [Output settings for a first run](#choose-run-outputs) · [Check forces offline](#energy-290) |
| Set up a calculation | [CP2K input lab](#cp2k-lab-290) · [VASP inputs](#vasp-files) · [LAMMPS workflows](#lammps-workflow-290) |
| Build or open a case | [Create a structure](#new-structure) · [Local workspace](#offline) · [Slabs and vacuum](#modeling) · [Substitutional doping](#substitution) |
| Select frames and analyze data | [Workbench tabs](#open-structure) · [Analysis tools](#analysis-route) · [Export structures](#export) · [Plot studio](#plot-studio) |
| Work on a server | [Connect](#connection) · [Verify transfers](#verified-transfer) · [Check job progress](#job-progress) |

Switch languages at the top of Overview or in **Settings → Appearance & language**. Screenshots use synthetic data in an isolated demo. Some specialist views show earlier layouts. Filenames, source text and your own entries keep their original language.

![First launch with Local workspace, New structure, Calculation input and server setup](images/231-welcome-en.png)

<a name="workspace-navigation-281"></a>
<a name="workspace-navigation-282"></a>

### Browse tasks in Overview and Features

In **Overview → Workbench tools**, choose a tab: **Structures & trajectories**, **Calculation inputs**, **Calculation results**, **Plotting**, **Jobs & remote**, or **Help & checks**. On a narrow first-launch window, scroll below the welcome area. The active tab has a visible marker, and you can use the arrow keys within the tab strip. **Find and manage features** keeps favorites, comparisons and saved filter views together.

Choose **All features** to open the full catalog before filtering. In **Features**, pick a category, then a subgroup; under **Calculation inputs** you can group entries by task or by engine. These filters do not remove or duplicate tools. Pick an engine to [start with control files](#control-first). **Advanced input workflows** opens the separate [30-tool reference](#input-tools-280). The reference covers three shared tools and 27 engine options; it is not a count of the whole catalog. **Local** and `Ctrl+K` remain available. Browsing categories does not read files, connect to a server or submit jobs.

<a name="calculation-input-and-output-checks"></a>

### Prepare inputs and check results

Start with [controls only](#control-first) or [the selected frame](#calculation-input-builders). Save a run receipt with your inputs so that you can [review the output files](#calculation-review-281) later. If you are unsure which files you need, see [output settings for a first run](#choose-run-outputs).

<a name="control-first"></a>

#### Write controls before choosing a structure

[Compare LAMMPS unit styles](#lammps-units) · [Attach a structure](#attach-structure) · [Use a frame](#calculation-input-builders)

Choose CP2K, VASP or LAMMPS in **Overview → Calculation input** or **Local → Calculation inputs & cases**. You can also search **Features** or `Ctrl+K` for an entry such as **Generate LAMMPS input**. Pick a task and enter parameters. Use the file tabs to preview, copy, save an individual file or **Export ZIP**. The **Controls only** badge means you still need to supply the following files in the run directory.

| Engine | Available now | Supply or check before running |
|---|---|---|
| CP2K | `input.inp` with `@INCLUDE "subsystem.inc"` | Put a complete `&SUBSYS` in `subsystem.inc`, including `&CELL`, `&COORD` and `&KIND`. Check periodicity and the paths to basis and potential files. |
| VASP | `INCAR` and a manual mesh in `KPOINTS` | Supply `POSCAR` and assemble `POTCAR` in species order from licensed local files. Check any charge or wavefunction dependencies and review the mesh against the actual cell. |
| LAMMPS | `in.workbench` reads `structure.data` with `read_data` | Use a periodic 3D box and `atom_style atomic`. Include masses for all types, omit bonds and force-field coefficients, and include initial velocities for dynamics. Check whether the example LJ parameters shared by all pairs fit the system. |

<a name="lammps-units"></a>

#### LAMMPS units at a glance

**Check the script’s `units` line before entering values.** In this NPT example, the same pressure entry gives slightly different physical pressures.

| Style | Target pressure entered as `10000` | Entry for a 1 fs time step | Pressure damping time unit |
| --- | --- | --- | --- |
| `metal` | 10,000 bar = 1 GPa | `0.001` | ps |
| `real` | 10,000 atm = 1.01325 GPa | `1` | fs |

Check the third value after `iso` for the pressure damping time. Switching unit styles recalls the settings for that style in this window. The equivalents are for reference only. Review values, velocities and potential parameters in the selected units. The full generator also supports reduced `lj` units, which require physical scales for conversion.

![Checking pressure, time and the script in LAMMPS real units](images/input-demo-en.png)

<a name="attach-structure"></a>

#### Attach a structure and check it

Select **Choose structure or trajectory** or **Create structure**. Verify the selected frame, atom order and periodic axes. Use the [Energy & force calculator](#energy-290) here or after **Open full generator** to compare single-point predictions on the same frame after verifying the models in the [model library](#model-library-guide). Only geometry and the selected boundaries go into this check. Solver parameters and control files stay unchanged. Review the full preview and required files before exporting. If a replacement fails to load, change or remove it before exporting again. For files over 32 MiB or trajectories requiring type or unit mapping, save your controls first and open the file separately in Structure Workbench.

<a name="choose-run-outputs"></a>

#### What should I save from my first run?

**Start with the result you need.** Run a short job on a small structure and check the columns or frames before committing to a longer run. Save a [run receipt](#calculation-review-281) separately when exporting inputs to keep a record of the settings.

| I want to see | Check these settings first | What to look for after the run |
| --- | --- | --- |
| A CP2K trajectory | In **Output**, turn on positions. Enable velocity XYZ if you need velocities. For frame-by-frame comparison, start with the same MD interval for both files. | Match step numbers and times across the two files. For a variable cell, check the cell at each corresponding step. [Check velocity intervals](#cp2k-velocity-interval-check) |
| LAMMPS temperature and pressure | Confirm [`units`](#lammps-units) and the thermodynamic reporting interval. Add a trajectory if you also need atomic positions. | Look for `Step`, `Temp` and `Press` in the log. For diffusion, also check unwrapped coordinates or image flags. [Review pressure](#lammps-pressure-check) |
| A VASP density of states | Start with the DOS task and an automatic energy window. Check the sampling mesh and `NEDOS`. Enter `EMIN` and `EMAX` only if you have a specific range in mind. | Open `DOSCAR` and check that actual energy points cover the range of interest. Choose the Fermi reference for plotting. [Inspect sampling](#vasp-dos-grid-check) |
| Forces on a single structure | Once you have a structure, check its periodic axes and try the [ML potential workbench](#energy-290). | Inspect the atom with the largest force and compare both models on the same geometry. Read the [benchmarks and limitations](#potential-checks) before relying on a prediction. |

**Check the interval with a simple example.** At 0.5 fs per MD step, saving every 5 steps gives a regular interval of 2.5 fs. The interval alone cannot tell you the first step. After a restart or an extra last frame, check the recorded steps within each run segment.

<a name="calculation-input-builders"></a>

#### Build from the current structure or trajectory frame

1. Choose **New structure** in **Overview**, or **Local → Structures and trajectories → Open structure**. For an existing trajectory, move to the frame you want. Verify the source frame, atom count, species order, cell and periodic axes before opening a builder.
2. In the workbench choose **Export → Calculation input**, then the engine. **Export → Current frame** also has generator shortcuts. Existing CP2K inputs can still be opened with **Local → Calculation inputs & cases → Edit CP2K input**. Search in **Features** or with `Ctrl+K` if you need the entry path. Search and opening a lesson do not edit parameters or run a calculation.
3. Choose the task, check settings and read the tooltips on underlined titles. Hover or focus a title to see applicable versions, dependencies or a parameter explanation when available. Use **Parameter guide** or **Parameter lessons** for the engine-specific guidance. Enter the actual target version and build information where supported. A release number alone does not prove that a compile-time capability is present.
4. Preview the actual files. Separate **files to export**, **expected runtime outputs** and **files to supply or verify**. Save the ZIP locally and open the contents to check paths and settings. This does not save unsaved structure edits, upload files or submit jobs. CP2K's separate **Export to server…** command writes to the selected server; check the destination before using it.

**LAMMPS.** Under **Single job**, choose **Single point** to inspect the geometry with `run 0`, **Minimization** to relax it, or **Molecular dynamics → Integrator** for NVT, NPT or NVE. To equilibrate before sampling, switch to [Workflow](#lammps-workflow-290). Review step counts, bath targets and write intervals under **Stages & output**. Reassigning velocities between stages affects trajectory continuity.

![Choose a single LAMMPS job or a workflow before configuring integration and output](images/manual-010-lammps-tasks-en.png)

**Before export.** Confirm the unit style, boundary conditions, type masses and force field. Under **Structure & version**, enter the release date and installed packages reported by the target's `lmp -help`; a blank entry is unverified. For example, EAM or Tersoff styles may require the `MANYBODY` package and a compatible potential file. Check the [target build settings](https://docs.lammps.org/Build_settings.html). Under **Run & output**, choose thermo columns and a trajectory interval, then choose coordinates, velocities and forces to record. A zero trajectory or restart interval turns off that output. When continuation applies, review the added `in.continue` and its restart prerequisites separately. `in.workbench` reads `structure.data` with `read_data`; do not paste atom coordinates into the control script. See the [LAMMPS output reference](https://docs.lammps.org/Howto_output.html). For a target dated **30Sep2026** or later, the initial and restart scripts use `info system out log` to record the unit style and dimension. Check the complete system information block in each log and `ITEM: UNITS` in the first text dump frame. Wrapped coordinates are brought back into the periodic cell at output. Unwrapped trajectories retain boundary crossings. For earlier or unspecified targets, check the script and file headers before interpreting a value in physical units.

![LAMMPS input generator: target metadata and a separate in.workbench preview](images/manual-270-lammps-input-en.png)

**VASP.** Under **Static calculation → Method**, choose **Static SCF**, **Density of states** or **Non-SCF bands**. Under **Relaxation → Relax**, choose **Positions only** or **Variable cell**. For MD, use **Molecular dynamics → Dynamics** to select temperature control or NVE. **Vibrations** uses finite displacements at Γ.

![Choose a VASP static, relaxation, dynamics or vibration task](images/manual-010-vasp-tasks-en.png)

**Check the model and version.** The default target is 5.4.4. Verify the k mesh or path, spin, occupations and outputs. Some newer options are version-gated (for example, `LVACPOTAV` requires [6.4.3 or later](https://vasp.at/wiki/Changelog#6.4.3)); verify build-dependent HDF5 or Wannier90 support separately under **Extra tags**. In the DOS preset, automatic mode need not emit explicit `EMIN`/`EMAX`. For a custom window, enter finite, increasing energy limits on the native scale, not the plot's relative-to-Fermi scale, and check `NEDOS`. The displayed spacing is an estimate; read the actual energies from DOSCAR. The project ZIP keeps control (`INCAR`), sampling (`KPOINTS`) and structure (`POSCAR`) separate. Check the species order and supply licensed potentials in that order using `POTCAR.spec`; the template ZIP does not contain a licensed `POTCAR`. See [VASP project export](#vasp-files).

![VASP input generator: target version and INCAR preview with independent file selection](images/manual-270-vasp-input-en.png)

**CP2K.** Select **Single point** and check **Calculate atomic forces**. The preview changes `RUN_TYPE` from `ENERGY` to `ENERGY_FORCE`. Under **Output**, open the projected DOS, local DOS by atom group, k-mesh total density of states or band path settings you need. Check your CP2K version, k points and solver before inspecting the print sections. Use **Relaxation → Relax** to switch between positions only and positions and cell. For dynamics, set the ensemble, steps and time step first, then adjust the thermostat and write intervals.

![Choose a CP2K single point and request forces when needed](images/manual-010-cp2k-tasks-en.png)

**Basis sets and printing.** The Quickstep builder targets **CP2K 9.1** by default. Verify basis sets, potential names and any external files on the target. In **Output**, position trajectories and MD velocity XYZ have independent controls and intervals; velocity output is not the restart setting for reading velocities. Check the preview for imported names, formats and intervals. `EACH MD 0` disables regular output, while `ADD_LAST` requests a final record but does not guarantee it. Check `.cell` sampling separately for a variable-cell trajectory. **Export .inp** and **Project export → Export complete project ZIP** are separate choices. The ZIP can include an independent structure fragment referenced by the main input. See [CP2K input and print settings](#builder) and the [CP2K 9.1 velocity reference](https://manual.cp2k.org/cp2k-9_1-branch/CP2K_INPUT/MOTION/PRINT/VELOCITIES.html).

![CP2K 9.1 Quickstep input builder: structure, preview and project export tab](images/manual-270-cp2k-input-en.png)

<a name="calculation-review-281"></a>

#### Audit prepared inputs and compare actual results

- Save a **run receipt** separately from the input ZIP. From **Overview → Calculation results → Check results against input**, or the corresponding Local entry, open the review and explicitly pick the receipt and output files. A matching name or receipt does not prove that an output came from those inputs. A missing end marker cannot distinguish a running job from an interrupted calculation.
- Use **Compare output across directories** for compatible quantities. Confirm settings, units and the comparison scope. Values that were not reported stay blank, not zero; the tool does not rank incomplete or incompatible results. In a builder, **Migration preview** lists differences field by field. Review the proposed changes before applying them; the original recipe is not rewritten.
- **CP2K:** inspect the step, time and units used to pair velocity and energy within one logical run. In the LDOS input tool, map the current structure selection to the exported COORD order and choose the syntax for the target version. A changed frame or an invalid row must be resolved before exporting. In the LDOS reader, inspect the printed groups and energy reference.
- **VASP:** distinguish requested noncollinear settings from complete projection evidence in the output. Do not read vector projections as spin-up and spin-down. To review strain response, supply matched zero, negative and positive OUTCAR runs. The screen reports the requested stress response, slope and residual, not the complete elastic tensor.
- **LAMMPS:** use **NVT → NVE** and heat-flux sampling diagnostics from the analysis page. A supported comparison needs unambiguous logged stages and matching frames. The energy-drift check uses the NVE production segment only. Heat-flux lag counts, blocks and integration windows help assess sampling; they do not establish a converged thermal conductivity or replace the normalization and unit check.
- Open **Local → Calculation results → Multiwfn examples** to check the expected readings of five offline examples. The existing examples and sample ZIPs are unchanged. In **Plot studio** and the main LAMMPS analysis DAT export, you can explicitly save a separate provenance JSON. It is off by default and does not alter the regular export. Unreported fields remain unknown; other DAT routes are not covered by this option.

<a name="input-tools-280"></a>

#### Quick reference for 30 input tools

Search **Features** for a tool below or press Ctrl+K and type a parameter name. From **Local**, open a structure, choose **Export → Calculation input**, check the frame and its periodicity, then open a builder. Browsing tasks, reading guidance and comparing parameters leave the job queue untouched. After applying changes, inspect each file and resolve blocking errors.

In **Features**, favorite common entries, filter by category, requirements or destination, and compare two or three items side by side. Named views keep filters without saving free-text searches or file content. In a builder, freeze snapshots A and B and inspect context with original line numbers. Later edits leave both snapshots intact. A recipe transfers selected settings only. Validate it against the current structure after applying.

| No. | Tool | What to set and check |
| --- | --- | --- |
| 1 | Build by system and task | Check the system and periodicity. Review the proposed form changes before applying. |
| 2 | Input package contents | Check exported files, external dependencies and future run outputs separately. |
| 3 | Portable parameter recipe | Import JSON into a compatible builder and review the changes. Recipes cover SCF thresholds and limits or the thermo interval and cell and pressure switches. |
| 4 | CP2K isolated molecular electric multipoles | Use NONE and MT for an isolated closed-shell molecule. Check order, origin and units. |
| 5 | CP2K electronic wavefunction (Molden) | Use Γ-point diagonalization for an isolated molecule without smearing or extra virtual orbitals. Check occupations. |
| 6 | CP2K all-electron GAPW single point | Check the supported H, C, N and O elements and all-electron basis data. Exclude GTH potentials. |
| 7 | CP2K SCCS implicit solvent | Set the dielectric constant and compare against vacuum. Check cavity parameters and convergence. |
| 8 | CP2K asymmetric slab dipole correction | Select the normal of a repeated slab. Check vacuum thickness and compare energies with and without correction. |
| 9 | CP2K Dimer transition-state search | Use CG and a two-point line search for an isolated system. Confirm the imaginary mode and reaction direction after convergence. |
| 10 | CP2K TDDFPT low-energy excitations | Set the number of roots. Verify convergence and energy units for each root. |
| 11 | CP2K Two-fragment BSSE counterpoise | Partition all sites into two disjoint fragments. Check real and ghost bases and all five energies. |
| 12 | CP2K Local DOS by atom group | Use one-based indices in exported COORD order, one group per line. Select the print syntax for the target version. |
| 13 | CP2K k-mesh total density of states | Use diagonalization and a k mesh for a periodic bulk cell. Check the energy reference in the resulting .dos. |
| 14 | VASP manual k-mesh shift | Set the three shifts and check KPOINTS and mesh symmetry. |
| 15 | VASP fixed collinear total spin | Set the spin population difference with NUPDOWN. Check initial moments separately. |
| 16 | VASP-native k-point spacing | Confirm a periodic bulk cell. Select native KSPACING and check that KPOINTS is absent. |
| 17 | VASP explicit weighted k points | Enter reciprocal fractional coordinates and a positive weight per line. Use static or DOS tasks without tetrahedron integration. |
| 18 | VASP noncollinear spin / SOC | Confirm vasp_ncl and compatible PAW data. Check each moment vector in species order. |
| 19 | VASP HSE06 ground state | Choose compatible PBE PAW data and an electronic algorithm. Test k-point and exchange convergence. |
| 20 | VASP Berry-phase polarization pair | Supply a reference and verify an insulating path and site mapping. Use intermediate structures to track the polarization branch. |
| 21 | VASP Langevin NPT dynamics | Confirm -Dtbdyn support. Check species friction, lattice mass, pressure and temperature. |
| 22 | VASP Matched strain series | Choose component and magnitude. Compare stresses at zero and opposite strains. Shear uses engineering strain. |
| 23 | LAMMPS variable-cell energy minimization | Set target pressure in a periodic orthogonal box. Compare cell lengths, residual forces and stresses. |
| 24 | LAMMPS axial density profile | Choose an axis and bins for fixed-cell NVE or NVT. Check sampling and normalization. |
| 25 | LAMMPS SHAKE molecular bond constraints | Confirm RIGID and MOLECULE. Verify the dimer or single-center cluster and constraint residuals. |
| 26 | LAMMPS Neutral slab PPPM correction | Use a neutral orthogonal slab, p p f boundaries and KSPACE. Check convergence along the vacuum direction. |
| 27 | LAMMPS NVT to NVE staged dynamics | Set equilibration and production lengths. Check velocity continuity and production energy drift. |
| 28 | LAMMPS per-atom virial stress trajectory | Enable trajectory output for fixed-cell unbonded lj/cut. Check columns, sign and volume when reconstructing virial pressure. |
| 29 | LAMMPS Heat flux and autocorrelations | Enable flux and correlation sampling. Verify volume, units and lag time. Conductivity also requires normalization and integration. |
| 30 | LAMMPS adaptive-timestep preprocessing | Set displacement and timestep limits. Verify the return to a fixed timestep before NVE production. |

**Check atom groups.** For water exported in O, H, H order, use a closed-shell Γ-point single point with diagonalization. Under **Output → Local DOS by atom group**, enter `1`, `2 3` and `1 2 3` on separate lines. Choose `PRINT/PDOS` for CP2K 9.1 or `PRINT/DOS` for 2026.2. After running, compare the sum of the first two groups with the third for each orbital and channel, allowing for rounding. Adding overlapping groups double-counts sites. This version selector controls only the syntax for grouped projections.

![CP2K local DOS with a version selector and one atom group per line](images/manual-280-ldos-en.png)

**More input options.** In CP2K, check SCF algorithms, thermostats, D3 damping, geometry optimizers and frontier orbital and ELF grids. Orbital amplitudes are signed and ELF is dimensionless. In VASP, check symmetry tolerance, DFT+U, dipole corrections, optical response, Γ-point finite differences, partial charges and static dielectric response. Supply a matching WAVECAR for PARCHG and confirm a gap for static DFPT. In LAMMPS, review unlike LJ coefficients, scaled coordinates and run-time MSD and VACF. Check absolute and lag times. A continuation starts a new reference. Keep potential, basis and wavefunction files under your control.

<a name="lammps-pressure-check"></a>

#### LAMMPS: verify principal pressures against the log

1. From **Local → Calculation results → Open output**, choose a LAMMPS log. If a custom name opens as text, use **LAMMPS analysis** beside the file in its folder. Select the correct **Run segment**, then expand **Pressure check**. For a multi-line record flagged as incomplete, use **Read diagnostics** and **View source**; check the affected line and remaining complete records.
2. Verify the unit system and dimension. If the dimension is not established and the panel offers a manual selection, use it only with independent evidence. Principal pressures require all the same-row tensor terms: `Pxx`, `Pyy`, `Pxy` in 2D, plus `Pzz`, `Pxz`, `Pyz` in 3D. Missing shear is never replaced with zero. `Press` is not required for the tensor calculation, but is needed for the separate diagonal-mean minus `Press` comparison.
3. Read the signed principal values in ascending order. The span is maximum minus minimum. Use the current line or maximum-span line button to inspect the raw data and **Save principal pressures .dat** for a separate, source-aware table. A large span or a difference from the scalar pressure is a cue to check the source and settings, not a pass/fail or convergence result.

![Pressure check: scalar comparison, signed principal values and the source-line buttons](images/manual-270-lammps-pressure-en.png)

<a name="vasp-dos-grid-check"></a>

#### VASP: distinguish sampled points, interpolation and ΔIDOS

1. Open **Bands, DOS and effective mass** for the folder or open `DOSCAR` directly. Check the selected source, energy zero, spin, normalization and plot window. In **DOS grid check**, compare the declared bounds and NEDOS with the energy samples actually read. The current coordinates are `E − E₀`; the requested window, integrable overlap and actual sampled endpoints are separate fields.
2. Use the sample selector or **First hit** and **Last hit** for the original one-based file lines. A window between samples may still have an interpolated integral; it has zero actual in-window samples. One sample is not sufficient for an IDOS comparison. A genuinely out-of-range interval is clipped to the file's support; there is no extrapolation.
3. Open **Trapezoid and ΔIDOS details**. The comparison uses the same two actual endpoint samples, source and spin for the trapezoidal integral of total DOS and the change in integrated DOS. It requires both original columns and at least two samples. Difference means **trapezoid − ΔIDOS**. Plot mirroring does not change the sign used in the calculation. Normalization divides once; the raw values remain available. Projected DOS alone is not enough. The methods can differ; a difference is not a verdict on physical correctness or convergence.
4. Save the **Save grid report DAT** or **Save comparison DAT**. On changing the reference, source or plotted range, confirm that the export matches the current view rather than a previous configuration. See the [DOSCAR format](https://vasp.at/wiki/DOSCAR) and [electronic-structure workflow](#electronic).

![DOS grid check for two synthetic sources: coverage, per-spin comparison and sample endpoints](images/manual-270-vasp-dos-en.png)

<a name="cp2k-velocity-interval-check"></a>

#### CP2K: check velocity sampling within a selected run segment

1. Open a CP2K output log from **Calculation results → Open output**, or choose **CP2K analysis** beside the log. Under the structure-link panel, select the companion velocity XYZ as a velocity source, not coordinates, forces or restart data. Check that the file belongs to the reported run and explicitly select the matching segment if it is not identifiable. Use the matching input's output settings if available. For original CP2K 9.1 or 2026.2 files, first attach the `.ener` from the same segment. Select the velocity XYZ and check its unit. If the header omits the unit, use the original input to verify it. In **Confirm the original version of velocity and .ener files from the same segment**, choose the producing version only if both files are unmodified. This allows for the printed precision of time and energy. It does not convert units. Leave the version unconfirmed if unsure. Recheck the selection after changing files or segments.
   If a velocity step has no corresponding `.ener` row, compare the two output intervals. For example, starting at step 0, velocities every three steps and energies every two steps coincide at step 6 but differ at step 3. Inspect the unmatched velocity on its own.
2. Open **Velocity sampling intervals** in the analysis, or in the linked calculation timeline. Compare the declared `EACH MD` plan with the measured stride and inspect the raw frames. If the step number and time disagree with the log, or segment correspondence is ambiguous, check the evidence rather than forcing a match. A missing time is not inferred from neighboring frames. A time reset can start a new segment even after a frame has no time.
3. Confirm the unit evidence for the selected segment. A consistent segment can be used independently of another segment with a different unit. Unknown units show raw values; a unit label does not convert the data. Conflicting values within a segment or ambiguous segment identity must be resolved separately.
4. Use the anomaly's source lines and **Export velocity interval check DAT**. A planned stride of 5 and recorded steps 0, 5, 10, 25, 30 give one gap with two suspected missing samples (15 and 20). That is not proof of frame loss, and the check does not infer frames before the first or after the last sample or across segment boundaries. Confirm `ADD_LAST`, output settings and the actual tail of the file.

![CP2K velocity interval check: declared and observed stride, frame count and raw-unit status](images/manual-270-cp2k-velocity-en.png)

**Verification scope.** These examples use synthetic structures and outputs in the real English interface. They verify the documented preparation and inspection workflow, not the validity of a force field, licensed potentials, every engine build or every plug-in, real solver or cluster execution, or the Windows native save dialog. The presets and supported formats listed here are not a complete editor for every engine keyword or input dialect.

<a name="changes-260"></a>
<a name="local-workflow-8"></a>

### New comparison and layout tools in 2.6.0

Start from the existing Structure, Analysis, Case or Local/Files tool that you already use.

- **Surface and appearance.** Compare terminations by layers, vacuum on each side, and exposed elements before choosing one to build. The comparison is geometric, not a stability ranking. Compare material appearances at the same camera and representation without changing the working structure. There are 12 selectable finishes, including soft matte and outline illustration.
- **Trajectory and fitting.** Timeline events use geometric thresholds and a persistence rule; distances and connected components are not chemical bond assignments. Align two trajectories using explicit physical-time information when available, without automatically interpolating across missing frames. RDF segmented comparisons describe within-trajectory variation, not uncertainty from independent replicates. MSD window comparisons report the slope, sample count and residual for each selected range without choosing a preferred fit.
  For exact physical-time matching, use up to 8,192 indexed frames per trajectory. The tool reports unmatched frames and does not join a clock across a restart. For a geometric connected-component event, select 2–256 tracked atom IDs; oversized pair scans are refused rather than sampled silently. RDF requires enough valid frames in each third to report variation; the same full-trajectory reference cutoff is used across thirds. A manual MSD fit window needs at least three distinct times; compare A and B, and optionally C.
- **Charge and powder diffraction.** Match Bader and Mulliken entries to geometry using declared site identities. The charge definition and coverage matter; a difference between final-state charge partitions is not an electron-transfer measurement. Overlay up to six raw measured or captured simulated XRD traces (100,000 samples in total). The original arrays are kept separate from display normalization and manual shifts. Peak offsets are comparisons, not automatic identification or refinement.
- **Case and remote workflows.** Check whether units, normalization, cell and convergence information support comparing outcomes. Modification times are evidence of possible staleness, not proof of which input produced a result. Inspect restart segments for resets, overlaps and gaps before choosing to join them (2–64 selected runs, up to 200,000 total rows). Align reported units and quantities; unresolved conflicts block export. The ordinary open action for a large supported remote log shows a tail of about 64 KiB, its byte range and the last refresh time. Choose Analyze full log or a dedicated case analysis entry for a complete read within the existing safety limits. A failed-only retry is separate from ordinary continuation and keeps completed items out of the retry selection.
- **Figure layout.** Use the existing Figure layout to assemble labeled panels, set a common font and share limits only between like axes and units. Choose **Match order by first appearance** to align legend order by identical displayed names without changing curves or colors. The pre-export review lists out-of-range samples/error bars and shortened text. Intentional clipping requires confirmation before exporting.

**Correctness checks in 2.6.0.** Surface comparisons use the same termination geometry as the built slab. Physical-time alignment allows for arithmetic roundoff only, not nearest-time matching. Explicitly unsupported XRD angle columns and non-finite MSD fits are rejected. For restart stitching, a definite reported settings, atom-count or time-column conflict blocks export. Figure snapshots preserve scatter weights, references and path ticks. Large-log automatic following does not discard saved reading positions.

<a name="local-workflow-7"></a>

### Workflow refinements in 2.6.0

These refinements apply to both Windows editions.

1. **Analysis inputs and exports.** Use the source and conditions shown with an XRD, RDF or MSD result to identify what was actually calculated. A previous result marked stale is not a calculation for the new settings or source. Figure and data receipts record the parameters that produced the exported result without including private source names or paths. An XRD overlay normalizes both displayed traces to 100, but its experimental TSV columns preserve the original angle grid and raw intensities. RDF or MSD data may contain numeric series or columns not drawn in the chosen figure view.
2. **Jobs and preparation.** Read scheduler state, last trustworthy log record and estimated remaining time separately. A target step is not a scheduler completion marker. The structure and calculation preparation checks distinguish required corrections from advisory items; they do not verify the physical validity of every calculation.
3. **Readers and editing.** For explicit multi-file selections from one local folder (up to 100 files), review roles before opening. One confirmed set can include one model, one trajectory and one log, plus supporting files; role hints do not validate frame or atom correspondence. A missing file does not cause another file to open in its place. Keep the last valid analysis when retrying a canceled or failed read. The trajectory frame count shown during indexing is provisional; it is not a full-trajectory analysis. Edit history distinguishes atom operations and their undo/redo effects.
4. **Narrow screens and recipes.** The primary analysis actions and result export controls remain accessible while scrolling. The XRD, RDF and MSD parameter recipes can be exchanged as JSON without an input path. Import does not overwrite names or start a calculation. After applying, verify the current source, compatible units, frame bounds and model assumptions before running.

<a name="changes-258"></a>

### Fixes and workflow changes in 2.5.8

- **Structure tool search:** While the workbench's Ctrl+K search is open, you can switch between English and Chinese. Enter opens the highlighted result. If it is no longer available, the search refreshes without opening a different tool. Existing tool IDs and shortcuts are unchanged.
- **Measured XRD overlay:** An explicit θ, q, or d column is not a 2θ column, even if no unit is given. Convert the source values to **2θ in degrees** and label them before importing. A headerless file still assumes 2θ degrees. The overlay compares curves; it does not identify or refine phases.
- **Periodic coordination:** RDF coordination, per-atom coordination and trajectory coordination include a neighbor at the specified cutoff even if obtaining the minimum-image distance requires a periodic translation. This corrects roundoff, not the physical cutoff or the RDF normalization.
- **Site occupancy:** You can still inspect the original geometry. Resolve unknown or partial occupancies before identifying the space group and creating an ordered primitive or conventional cell, enumerating defects, substituting a dopant, or adding a water layer. The program does not infer missing occupations or order disorder for you. Legacy inputs that do not declare occupancies retain their existing behavior.
- **LAMMPS job progress:** An estimate for the current run is not the scheduler's final status. The estimate stops at the target step; failure before a later segment's first thermodynamic row is reported without deleting prior data.
- **Local runtime verification:** In Settings → About, only the current check can show a copy fallback. While diagnosing a mismatch, recheck before sharing the receipt.

[Validation examples and limits](ui-round6-reference.md) distinguish the independently calculated Si line positions from synthetic fixtures. Neither is a live-cluster or experimental-intensity test.

<a name="changes-257"></a>

### What changed in 2.5.7 and the preceding interface rounds

- **Find and open tools.** [Features](#features-240) groups tools by task. At narrow widths, All uses a full row and the other categories use two columns. Counts show which categories match the search; selecting the current category again keeps its details open. Switching languages keeps the filters, search and keyboard focus. Structure and trajectory entry points show create/open options before the picker. `Ctrl+K` keeps a manually selected result when late matches arrive; changing the query starts a new search. If the language changes from another window while quick access is open, labels refresh without clearing the query or moving the selection.
- **Work with local files.** [Local](#offline) groups tools by task. Selecting data moves the tools above the file list and keeps filters separate from folder analysis. If a folder fails to load, its breadcrumb remains visible. **Refresh** and **Retry** reread that folder. Natural sorting of big lists is faster without changing the order or saved filters. Trajectory shortcuts update when the selected source changes or becomes unavailable. If any selected file is missing or unreadable, review the remaining list and the warning before opening a structure. The only remaining file does not open automatically.
- **Navigate the structure workbench.** Use the workbench task bar and [analysis groups](#analysis-route) to separate structure, motion and interactions. On a narrow screen, opening RDF or XRD by keyboard opens the drawer before moving focus; Tab enters the controls and Esc returns to the structure. Reopening the phonon tool retains its selected view. Switching the recipe language does not change inputs, focus or results.
- **Check edits and imported results.** Undo restores the selected bond in its highlight color; dismiss the selection to see its normal color. A final toolbar Undo or Redo no longer drops the focus required by the opposite keyboard shortcut. In [surface construction](#modeling), check **Above only (+c)** and the upper vacuum for a one-sided slab. The [vacuum-potential comparison](#vacuum) can show a valid curve alongside a case missing required reference metadata; a missing reference is not a stale cache entry.
- **Use the right data and units.** [Phonon tools](#phonon-source) keep a manual file selection when an older directory scan finishes, and thermal analysis uses the last successfully loaded phonon source. [Powder XRD](#xrd-modes) accepts an exact one-degree range, rejects a genuinely smaller range and will not label explicitly non-degree input as degrees. Unlabeled values are still assumed to be degrees. [MSD](#msd) includes both manual fit endpoints subject only to numerical roundoff; it needs at least three samples, and a fitted slope alone is not proof of diffusion.
- **Review structure inputs and cutoff results.** [CIF import and export](#structure-occupancy) flag coincident P1 sites without moving or merging them; explicitly unknown occupancy is not treated as full occupancy. [RDF and coordination](#rdf) compensate for coordinate roundoff at the numerical cutoff without increasing the physical cutoff.

See [reference checks and limitations](#checks-256). Public Cu, CuO and Si references check geometry or peak positions, not measured intensities, phase identification, or refinement. Ideal slab checks do not predict reconstruction or surface energies. Synthetic workflows and hand-calculable inputs check behavior and numerical boundaries; they are not real HPC jobs. Existing sessions and data formats are unchanged.

<a name="workflows-250"></a>

## 2.5.0 quick guide: ten workflows

Start tasks 1–5 in the structure workbench. Tasks 2 and 3 require local export records from the desktop app. Ordinary browser downloads do not create them.

| Task | What to do and check |
|---|---|
| 1. [Keep several measurements](#bonds-measure) | Finish a reading in **Display → Measure** and choose **Pin measurement** before picking the next set. Show, hide, copy or remove pins individually. Use **Export DAT** before closing. |
| 2. [Replace missing batch outputs](#export) | Choose **Export → Batch export → Audit last local batch** and select the original folder. Review the list and confirm **Fill missing files only**. Changed, unverified and previously skipped files are not replaced. |
| 3. [Retrieve an earlier local file](#export) | In **Export → Current frame → Compare previous local version**, select the file you replaced. Choose **Save previous version as…** to keep both. Use **Restore previous local version** only to swap the two versions. |
| 4. [Measure signed height above a plane](#bonds-measure) | Choose **Point to local plane (3 + 1 points)**. Pick A, B and C in order, then **View along local normal** to check the orientation. Pick D to see the perpendicular foot and signed height. |
| 5. [Move a selection as a rigid group](#edit) | On a working copy, select primary atoms and open **Edit → Rigid selection**. Enter a displacement, or choose a directed axis and right-hand angle. Use **Preview rigid motion** and review contacts and constraints before applying. |
| 6. [Check ENCUT and k-mesh convergence together](#vasp-compare) | Open **VASP output → Compare run curves**, then choose **ENCUT × k-mesh convergence** as the comparison mode. Check one static run per cell, set the highest cutoff and finest mesh as the reference, enter tolerances and review **Case-by-case checks**. |
| 7. [Track a solvent shell](#events) | In an original trajectory, open **Analysis → Trajectory → Solvent-shell exchange and residence**. Specify the center, neighbors, entry and exit radii, clock and minimum dwell. Choose **Analyze solvent shell**, then review or export DAT per segment. |
| 8. [Keep cases and results across servers](#cases) | Create a project under **Overview → Research cases → Project library**. Filter and check rows in remote **Case summary**, select a metric and open **Project library** to review and freeze it. Later, use **Reread and compare** to check for changes. |
| 9. [Identify duplicate inputs before submission](#batch) | Review **VASP duplicate check** in a batch submission preview. To include a prior case, enter its absolute folder on the same server and choose **Compare read-only**. |
| 10. [Check a handoff](#handoff-240) and [verify the running version](#desktop) | Use **Local → Calculation inputs & cases → Check handoff ZIP** to review an original bundle. Ask the sender about missing, changed or unverified files. In **Settings → About**, check the local running version to compare desktop, page, backend and standard shortcut evidence. |

<a name="energy-290"></a>

## ML potential workbench

**Start with a single point.** Open **ML potential workbench** under **Local → Structures & trajectories**, or search for it with `Ctrl+K`. A single point evaluates the current geometry. Check the structure, units and model before committing to relaxation or dynamics.

1. In **New calculation**, click **Choose structure**. Select the frame if you loaded a trajectory. Verify species, atom count, coordinate units and periodic axes. A molecule in a box can still be isolated.
2. Select a single point and a potential. Open **Model scope**. On first use, visit the [model library](#model-library-guide) to get and verify the model. Once ready, it runs locally.
3. Select **Run calculation** and check the **Queue**. In **Results**, find the atom with the largest force and check its distance to its neighbors. Forces are in eV/Å.
4. [Save the result](#potential-output-guide), reopen it and verify the model revision and frame. Use this first result to get familiar with the readouts.

| Next task | First check |
| --- | --- |
| [Relax a structure](#potential-optimization-guide) | Which sites and cell degrees of freedom can move |
| [Sample at a target temperature or pressure](#potential-md-guide) | Ensemble, initial velocities and time step |
| [Compare models](#potential-comparison-guide) | Shared starting point, energy differences at fixed composition and site forces |
| [Assess reliability](#potential-checks) | Benchmark scope, reference method and errors |

<a name="model-library-guide"></a>

### Model library and scope

1. Open **Model scope** and check elements, boundaries and the task. Read **Training scope** and **Temperature & pressure**. Treat missing limits as unknown. Even supported elements may form unfamiliar bonds, defects or high-pressure phases.
2. Select **Get & check** on the model card, or **Import** if you already have a matching file. Files of the same size can belong to different revisions. Wait for the digest check and local trial.
3. **Versions & updates** shows the source and revision and leaves your installation unchanged. **Verify** checks the local file and repeats the trial. Keep the original file and model identifier. Recalculate the same frame after changing revisions.

**Choosing a model.** Filter for the intended task, then try the same small structure with the remaining candidates. Check forces, pressure and energy differences against reference calculations on representative configurations. **Local support** addresses compatibility. Use [benchmarks](#potential-checks) to assess accuracy.

<a name="potential-optimization-guide"></a>

### Relaxation and degrees of freedom

| Goal | Setup | Final check |
| --- | --- | --- |
| Resolve a close contact | Relax positions at fixed cell | Shortest distance and largest residual force on free sites |
| Preserve local geometry | Add constraints one at a time where supported | Site indices, directions, targets and constraint residuals |
| Relax at applied pressure | Use a variable-cell task and a model that supports stress. Enter the pressure. | Volume, forces along free directions and stress residuals |

**Freeze rows or axes.** To hold a bottom layer in place, add its sites to the fixed list. Verify that other sites can move as intended. Preview individual constraints before combining them. Recheck indices after reordering sites.

**Check convergence.** Positive pressure denotes compression. Variable-cell optimization targets enthalpy `E + PV`. If the forces drop but the stress is still off target, check which cell degrees of freedom are free. At the step limit, save the last frame and check the stop reason before assuming convergence.

<a name="potential-md-guide"></a>

### Dynamics, one run or several stages?

| Goal | From Molecular dynamics | Set |
| --- | --- | --- |
| Check energy drift | Single run → Basic MD → NVE | Initial velocities, time step and step count. No thermostat during the run |
| Hold temperature or ramp it | Single run → Basic MD → NVT | Start T and Final T. Equal values hold the target constant |
| Let the volume respond to pressure | Single run → Basic MD → NPT | Start and end temperatures and pressures. Use GPa and check full periodicity and model stress support |
| Choose a thermostat, a barostat or a restart | Single run → Sampling | Select an ensemble to reveal the available algorithms and controls |
| Heat, hold and cool or change pressure in stages | Multi-stage | Start with a custom schedule, annealing or melt and quench, then check each stage |

![Single runs, multi-stage runs and specialized sampling](images/manual-010-md-tasks-en.png)

**A single run can ramp the bath.** In NVT the two temperatures start out equal. Change Final T from 300 K to 600 K to heat the bath, or reverse the values to cool it. Set Start P and End P independently in NPT. Measured temperature and pressure fluctuate around their targets. The example takes 100 steps of 0.4 fs for a total of 40 fs. One pressure trial every five steps gives 20 attempts.

![A single 100-step NPT run from 300 to 600 K and 1 to 5 GPa](images/manual-010-md-npt-en.png)

**Three-stage annealing.** Choose **Multi-stage** with NPT at 2 GPa and a shared 0.4 fs step. Generate velocities at 300 K once. The next stages inherit the preceding state and velocities. Open the schedule and compare each stage with the table.

| Stage | Target temperature | Steps | Elapsed time |
| --- | --- | ---: | ---: |
| Heat | 300 → 900 K | 40 | 16 fs |
| Hold | 900 K | 20 | 24 fs |
| Cool | 900 → 300 K | 60 | 48 fs |

In stage two, select **Use previous T** and **Hold T**. In stage three, keep the previous starting target, clear **Hold T** and set the end to 300 K. For adjacent NPT stages, choose **Use previous P** and **Hold P** independently or clear them to enter pressure endpoints. Separate equilibration from production when computing averages.

![A 48 fs NPT schedule with heating, holding and cooling at 2 GPa](images/manual-010-md-plan-en.png)

**Velocities and checkpoints.** Record the seed when generating velocities from temperature. Check units, atom order and frame number before reusing imported velocities. Removing center-of-mass motion subtracts mass-weighted drift without restoring the requested temperature. A new task from the last frame uses only the geometry and velocities that were read. To restore integrator state, use a compatible checkpoint in a supported task.

**Bath controls.** A shorter Langevin τT in fs couples more strongly. Keep it at least one time step long. For MC, set the volume trial amplitude and interval. For a pressure coupling time τP, select SCR under **Sampling** and supply the compressibility. Keep τP at least as long as the time step times the pressure interval. Trial amplitudes and coupling times are specific to each algorithm.

**Try a different step size.** A single 30-step stage at 0.5 fs per step lasts 15 fs. An MC interval of 4 steps gives seven trials at steps 4, 8, 12, 16, 20, 24 and 28. Fewer moves may be accepted. This short example checks scheduling only. It cannot establish equilibration.

<a name="potential-comparison-guide"></a>

### Comparing energies across models

Under **Compare models**, select at least two compatible models. Start them on the same structure and frame with identical boundaries. Check each job’s status, then inspect the range sampled by all models.

**Compare A and B at fixed composition.** Calculate `E(B) − E(A)` within each model and divide by the number of atoms. Different models can have different energy zeros, making a direct comparison of totals misleading.

| Two-atom example | Total at A (eV) | Total at B (eV) | B − A (meV/atom) |
| --- | ---: | ---: | ---: |
| Model 1 | −10.00 | −9.90 | +50 |
| Model 2 | −42.00 | −41.94 | +30 |

Both models favor A. Their energy differences disagree by **20 meV/atom**. A reference calculation is needed to determine accuracy. A change of composition requires explicit chemical references.

**Forces and pressure.** Keep the cell, coordinates and site mapping fixed. Compare force components and internal pressures at the shared starting point. Independent trajectories may differ even at identical step numbers. To isolate the model response, evaluate the same frozen frame with each model.

<a name="potential-output-guide"></a>

### Save, reopen and export results

| What to keep | Action | Purpose |
| --- | --- | --- |
| A job’s results | **Save .mhresult** | Revisit recorded structures, parameters and results |
| A multi-model summary | **Export comparison** | Check the comparison tables and individual results separately |
| The current table | **Export DAT** or **More exports** | Plot elsewhere. Read column names and units first. |

By default, jobs live in the current window. Enable **Keep jobs and results locally** before starting to revisit jobs across sessions. You can delete them individually in the **Queue**. Save a separate copy of important results.

In **Results**, select **Open .mhresult or comparison ZIP** or **Choose result folder**. Reading an existing result requires no new calculation. Verify the frames, columns and units actually written. A coordinate table alone cannot recover missing velocities or forces.

<a name="potential-legacy-guide"></a>

### Legacy controls and pressure scans

When entering through the structure calculator, choose **Open legacy settings and site comparison** where available. Verify the required models locally before using these presets. The next two figures show that panel. Single points report forces before constraint projection.

![Two models and atom-resolved force vectors for a displaced silicon atom](images/v290-energy-forces-en.png)

| Built-in preset | Initial model | What gets evaluated |
| --- | --- | --- |
| Quick single point | NEP89 | Current geometry, zero external pressure |
| Bulk single point | MatterSim 1M | Current geometry, zero external pressure |
| Two-model comparison | Both | Identical geometry and boundaries |
| Ambient volume scan | NEP89 | 9 points from 90% to 110% of the input volume at 0 GPa |
| High pressure · 100 GPa | MatterSim 1M | 9 points from 60% to 100% at 100 GPa external pressure |
| High pressure · 500 GPa | MatterSim 1M | 13 points from 40% to 100% at 500 GPa external pressure |

**Read a pressure scan.** Use a fully periodic cell. The calculator samples volume uniformly, scaling lengths by `(V/V₀)^(1/3)` at fixed fractional coordinates. It reports tensile-positive static stress and compression-positive internal pressure `−tr(σ)/3`. External pressure enters only the static enthalpy `H (eV) = E (eV) + Pext (GPa) × V (Å³) / 160.2176634`. The scan leaves ions and cell shape unrelaxed and excludes thermal motion.

In the example, start with the 100 GPa preset, choose both models and select 80% volume. MatterSim predicts about 37.58 GPa there. The two pressures differ by about 1.99 GPa. Look for neighboring samples that straddle the imposed pressure, then refine around the lowest sampled enthalpy. If it occurs at the edge, check the structure and range before expanding the scan.

**Check unusual intervals.** If internal pressure rises as volume increases, choose **Inspect intervals** to see both endpoints and the pressure change. With both models active, choose **Locate peak pressure gap** to revisit the sample with the largest absolute pressure difference. The scan DAT marks each interval with `pressure_rise` and records the peak gap. NEP89 can overestimate or underestimate pressure under strong compression. Add samples and compare with a reference calculation before drawing conclusions about stability or phase changes.

![Pressure as a function of sampled volume for the same silicon cell](images/v290-energy-pressure-en.png)

**Scope.** The NEP89 and MatterSim 1M presets shown here accept 89 elements from H to Bi and Ac to Pu. Expand **Model parameters & elements** for the list. NEP89 is a compact neuroevolution potential. MatterSim 1M supports exploratory bulk and high-pressure calculations. A model can accept every element in a structure and still perform poorly on its bonding, charge state, magnetic order or pressure range. These models use geometry and species. They cannot distinguish electronic states of the same geometry. Check representative points against appropriate reference calculations, particularly for very close contacts, unusual chemistry or phase comparisons. Agreement of two predictions alone cannot establish accuracy.

These scan presets allow up to 10,000 atoms and 90,000 site evaluations across points and models. Dense periodic neighborhoods can hit a smaller memory limit. Reduce the model count, cell size in atoms or point count as appropriate. Custom scans allow 3–31 points between 10% and 300% of the original volume. The external-pressure field accepts −1000 to 1000 GPa. These input limits do not certify a range of accuracy. See the [model sources and licenses](../THIRD_PARTY_NOTICES.md).

<a name="potential-checks"></a>

### Universal potential benchmarks and model choice

**Start with MatterSim 1M for high-pressure screening and recheck selected points.** Its pressure and force errors were smaller than those of NEP89 in both sets below. Both models overestimated pressure at all 16 points in the first set. Two similar curves can share a systematic error.

The reference was a static VASP PAW-PBE calculation at 600 eV cutoff with no applied stress. Each comparison used the same cell, coordinates and atom order. The first set covered several periodic geometries and compression levels with reference pressures of about 30–155 GPa. The second covered six substitution variants at target external pressures of 30, 100 and 150 GPa. A separate potential, Orb-v3 MPA, relaxed those structures before both tested models and VASP evaluated the same snapshots.

| Test set | Model tested | Mean absolute pressure error (GPa) | Force component RMSE (eV/Å) |
|---|---|---:|---:|
| High pressure, 16 points | MatterSim 1M | 19.33 | 0.74 |
| High pressure, 16 points | NEP89 | 110.05 | 2.11 |
| Substitutions, 18 points | MatterSim 1M | 9.43 | 0.80 |
| Substitutions, 18 points | NEP89 | 66.11 | 1.93 |

Each geometry carries equal weight. Compression is positive. Force RMSE takes the square root of the average of the per-geometry mean squared errors over all Cartesian force components. In the first set, 15 energy differences relative to the respective starting geometries were available at fixed composition. Their mean absolute errors were 50.8 meV/atom for MatterSim 1M and 593.4 meV/atom for NEP89. Of 19 universal potentials tested on the first set, Tuga-FF MatPES-3D had the smallest pressure and force errors (2.55 GPa and 0.33 eV/Å), while Tuga-FF MP had the smallest relative energy error (13.2 meV/atom). Both were external benchmarks. The calculator includes the two models listed in the table.

**Does the relaxation method matter?** We repeated the 18 substitution cases on structures relaxed by VASP. On these geometries, the pressure MAE and force component RMSE were 9.76 GPa and 0.78 eV/Å for MatterSim 1M, and 71.44 GPa and 1.88 eV/Å for NEP89. Across the 19 potentials, Orb-v3 MPA had the smallest pressure MAE (2.15 GPa) and Tuga-FF MatPES-all had the smallest force RMSE (0.34 eV/Å) on this set. Choose a model for the quantity you need and check it on structures resembling those in your scan.

**Recheck band edges after relaxation.** In one 150 GPa case, VASP found a 0.40 eV sampled gap on its own relaxed geometry. On the geometry pre-relaxed with Tuga-FF MatPES-3D, VASP found a Fermi-level crossing and a residual force of up to 2.19 eV/Å. Both calculations used the same 11 × 11 × 11 mesh and 0.02 eV smearing. Before drawing conclusions about a transition, relax both starting points with the same electronic method, check the residual forces and compare the resulting spectra.

**How to check a new scan.** Between 30 and 150 GPa in the substitution set, mean absolute pressure error rose from 2.73 to 15.82 GPa for MatterSim 1M and from 32.73 to 99.47 GPa for NEP89. The sets sample different geometries, so smaller errors in one set do not establish that substitution improves accuracy. Recheck both ends of the scan, the region near the enthalpy minimum and the point of largest pressure disagreement. Compare pressure, the atom with the largest force and the enthalpy ordering at fixed composition. Repeat after changing composition. These averages describe the samples tested. They provide no upper bound or universal correction. The 500 GPa preset lies outside the range evaluated here. Band gaps, densities of states and magnetic moments require separate electronic structure calculations.

<a name="cp2k-lab-290"></a>

## Check and tune a CP2K input

From a structure, use **Export → Calculation input → CP2K**. In an existing project, open the CP2K input editor. Both offer the **Input lab**. Search the 55 tools by task or keyword. A blue source link selects the file and line on the right. On smaller screens, use the available panels to return to the source.

1. Start at **01 Implicit & explicit**. For example, compare the explicit `DFTD3(BJ)` choice below with the schema default and the omitted scaling terms. Keep an omitted term until you have confirmed what the target program would use.
2. In **02 Target engine**, check the target version and parameter definitions. The built-in 9.1 reference gives a starting point. An unverified reference cannot establish the behavior of another executable. Compare the expansion and run the available preflight checks before a costly job.
3. Use **31 Plan a calculation** to select a system and objective. Follow the linked checks for charge, boundary conditions and convergence. Review proposed replacements and their source lines before applying them. Inspect **Changes**, then undo unwanted edits or save a new ZIP. Edits start in memory and leave your original files untouched.
4. Keep previews local when the input must stay on your computer. A remote check sends the selected input copy to the chosen SSH host after confirmation. The optional WSL trials require a working local CP2K installation and its data. Reading a schema or passing a syntax check cannot establish numerical convergence.

![Checking the source and schema for a CP2K dispersion block](images/v290-lab290-1-en.png)

![Planning from the system and calculation goal](images/v290-lab290-31-en.png)

<a name="cp2k-convergence"></a>

### A convergence test you can reproduce

Start with one structure and a fixed physical model. On **37 Joint convergence**, try `CUTOFF` values of `300 500` Ry and `REL_CUTOFF` values of `40 60` Ry. Keep one `EPS_SCF` value and use `keep` for the mesh and basis. This produces four combinations. These are trial values. Choose tolerances appropriate to the observable you need.

Preview the ZIP, preserve the generated project names and run each input in its own directory. Load all corresponding logs. Inspect the reference row first. The last combination is the reference, so put the intended reference mesh and basis last. Check the differences in energy (Ha), force (atomic units) and stress (GPa) where available. Missing evidence or a failed reference leaves the affected comparison unresolved. Use adaptive refinement to add cases, then reload the complete set. Recheck the reference with a tighter calculation before using it for production.

| Tool numbers | Practical use |
| --- | --- |
| 01–06 | Compare the source, draft and target, transfer selected fields, preflight and run a short trial. |
| 07–12 | Follow active branches, variables and included files. Check aliases, units and groups of linked edits. |
| 13–18 | Reconcile charge, spin, KIND libraries, dispersion, vacuum and atom numbering. |
| 19–24 | Diagnose solver conflicts, inspect SCF history, vary cutoffs and meshes, and check constraints and hybrid functional settings. |
| 25–30 | Plan AIMD stages and printing. Verify restart sources, NEB images, sampling settings and the QM/MM partition. |
| 31–35 | Plan from a goal, trace parameter impacts, inspect repairs, compare schemas and stage edits across files. |
| 36–40 | Compare SCF trials, design joint scans, refine the grid, estimate resources from evidence and recover selected failed cases. Check any external WFN separately. |
| 41–45 | Compare DFT+U values and magnetic starts. Check slab convergence, solvent composition and possible QM boundaries. |
| 46–50 | Audit AIMD quality, evaluate collective variables, inspect histogram overlap for WHAM, check saddle vibrations and follow paths in changing cells. |
| 51–55 | Select diverse frames, prepare reference labels, compare forces with matched sites, locate 3D errors and split a DeepMD dataset. |

**From trajectory to dataset.** Keep a record of frame IDs and units. Review discontinuities and duplicate frames before selecting configurations. Pair each reference calculation with the same geometry and atom order. Inspect per-site errors before splitting related frames across training, validation and test sets. Separate reference labels from model predictions. Exporting the dataset leaves training to your chosen environment.

<a name="lammps-workflow-290"></a>

## Assemble a multi-stage LAMMPS job

1. In **Export → Calculation input → LAMMPS**, choose **Workflow**. Keep **Single job** for a standalone run. Check units, atom style, type mapping, boundaries and the force field. Supply the target `lmp -help` output to check available styles and packages. Check dynamically loaded plugins separately.
2. In **Stages & output**, choose one of 15 presets. For example, **Relax & equilibrate** minimizes, then runs NVT and NPT. Review temperatures, pressures, damping times and units for your system. The example illustrates the order of commands. Its trial LJ parameters do not describe real silicon.
3. Select a stage to insert, move, duplicate or remove it. Up to 12 stages share a structure. Check which atoms are mobile and which fixes act on them. For equilibrium sampling after deformation, separate the driven stage from an undriven sampling interval. Inspect suggested changes, apply the ones you want and use **Undo** if needed.
4. Resolve blocking conflicts. Read the preview for each file and save the project ZIP locally. Start with `in.workbench` and `structure.data`, then check `workflow.json` and `CHECKLIST.txt`. Supply any external potentials in the required order. Restart entry scripts require their matching binary checkpoints from the run. Keep them with the corresponding build and stage outputs.

![LAMMPS stage sequence, generated commands and files to supply](images/v290-lammps-flow-en.png)

For diffusion, verify units, time origins and the treatment of center-of-mass motion before comparing trajectories and logged observables. For transport or stress sampling, check the time step, sampling interval, block length and relevant package support. A valid script still needs a suitable potential and a small test run.

<a name="upgrade"></a>

## Installation and updates

**Version numbering restarts at 0.1.0.** An older app may report that it is up to date. Choose a package below and verify it before running it.

| Current setup | Next step |
| --- | --- |
| First installation | Download 0.1.0 directly. Choose Setup for bundled Java |
| Installed 2.11.0 | Fully quit and run 0.1.0 Setup in the same location. Keep the existing installation in place |
| Portable 2.x | Keep the original folder and [move to a new, empty folder](#portable-262-to-010) |
| Already on 0.1.0 | Check **Settings → About** for subsequent 0.x updates |

**Before switching**　Save edits, finish transfers, close terminals and quit from the tray. Wait for the app and Java backend to exit, then back up your personal data and settings. Keep the same edition.

**After switching**　Start the new copy. Check 0.1.0 and the release identifier in **Settings → About** and confirm your saved settings.

[Ten workflows](#workflows-250) · [Check for updates in the app](#updates-240) · [What changed](../CHANGELOG.md#010--2026-12-28)

Download the Windows package and matching `.sha256` file from the [0.1.0 release](https://github.com/gchenustc/MatHPC-Workbench/releases/tag/v0.1.0). A source archive is not an installer.

| Choose | Requirements | Start and remove |
| --- | --- | --- |
| [Installer EXE](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v0.1.0/MatHPC-Workbench-0.1.0-Windows-x64-Setup.exe) · [SHA-256](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v0.1.0/MatHPC-Workbench-0.1.0-Windows-x64-Setup.exe.sha256) | An ordinary Windows account. Includes a private Java 21 runtime. | Start menu → MatHPC Workbench. Remove it in Windows **Settings → Apps**. |
| [Portable ZIP](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v0.1.0/MatHPC-Workbench-0.1.0-Windows-x64.zip) · [SHA-256](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v0.1.0/MatHPC-Workbench-0.1.0-Windows-x64.zip.sha256) | A writable folder and Java 11 or later on this PC. | Extract the complete ZIP. Run `MatHPC-Workbench.exe`. Keep the folder while it contains settings you need. |

**Verify the download.** Keep the original names and place the package and its `.sha256` file together. Open PowerShell in that folder. For the portable ZIP, replace the filename on line 1 with `MatHPC-Workbench-0.1.0-Windows-x64.zip`. Keep the two spaces between `$hash` and `$file`. Continue only if the result is `True` with no errors. This checks the filename and SHA-256, not the publisher’s identity. The installer has no Authenticode signature.

```powershell
$file = 'MatHPC-Workbench-0.1.0-Windows-x64-Setup.exe'
$check = Get-Content -LiteralPath "$file.sha256" -Raw -ErrorAction Stop
$hash = (Get-FileHash -LiteralPath $file -Algorithm SHA256 -ErrorAction Stop).Hash
$check.TrimEnd() -eq "$hash  $file"
```

<a name="portable-262-to-281"></a>
<a name="portable-262-to-282"></a>
<a name="portable-262-to-290"></a>
<a name="portable-262-to-2100"></a>
<a name="portable-262-to-010"></a>

### Move from portable 2.x to portable 0.1.0

Keep the two folders separate to avoid mixing program files. Use a manual transfer for this change and keep the original intact for rollback.

1. **Verify the ZIP.** Download the official 0.1.0 Windows x64 ZIP and its matching `.zip.sha256` from the table above. Keep their original names. Run the check above with the ZIP filename. Continue only if it returns `True`.
2. **Quit and back up.** Save work, finish transfers and close detached windows and terminals. Choose **Quit MatHPC Workbench** from the tray. Closing the window may only hide it. Wait until the app and its Java backend have stopped. Keep the entire original folder intact. Make a separate private backup of your own verified regular files in the old `resources/app/runtime/data`. Skip missing files and stop at links:
   - `hpc-db.json`, `known_hosts`, `profiles.json`, `settings.json`, `history.json`.
   - These files may contain credentials. Keep them private.
3. **Extract separately.** With Java 11 or later available, extract the entire ZIP to a new, empty, writable local folder outside the old one. Do not launch either copy yet. Do not unpack over the old folder or replace individual program files.
4. **Copy only your data.** Copy, do not move, the files verified in step 2 from the backup to the new `resources/app/runtime/data`. Stop if the destination is not empty, you encounter a link or you are unsure what a file contains. Verify that each SHA-256 matches the backup before launching. Do not copy the root `data` folder, program files or Windows profile. External files stay in place. You may need to sign in again or restore desktop preferences separately.
5. **Check the new copy.** Launch `MatHPC-Workbench.exe` from the new folder, not an old shortcut. In **Settings → About → Check local runtime**, confirm that the desktop, page and backend report 0.1.0. Compare the release package marker with the commit tagged `v0.1.0` and look for a familiar entry such as a saved template. If anything differs, stop and verify which copy you started.
6. **To go back**, save any new work separately. Fully quit 0.1.0, wait for its backend to stop, then run the original executable and check the version and data. Do not copy newer data back over the old files.

<a name="portable-262-to-270"></a>
<a name="portable-262-to-280"></a>

<a name="first-installation"></a>

### First installation with Setup

1. Run the EXE, choose English or Simplified Chinese and read the welcome page. The wizard installs for the current account. It leaves system Java and environment variables alone.
2. Accept `%LOCALAPPDATA%\Programs\MatHPC Workbench` or choose an empty local folder. Prefer a short, writable path with no semicolons, symbolic links or junctions. Choosing an existing portable folder stops setup to protect it.
3. Finish setup. You can opt into a separate desktop shortcut labeled **MatHPC Workbench (Installed)**. The wizard language and the language under **Settings → Appearance & language** in the app are separate.
4. Open [Local](#offline) to try a calculation without a server or [add a connection](#connection). Open a folder containing all the related inputs and outputs to let the program locate companion files.

![Windows installation wizard](images/v230-setup-en.png)

![Choose an empty folder. The path and disk usage are illustrative.](images/v230-setup-folder-en.png)

<a name="updates-240"></a>

### Check for updates in the app

For **portable 2.x → 0.1.0**, use the [manual ZIP procedure](#portable-262-to-010) instead of step 3.

1. Open **Settings → About → Software updates**. Check the installed version and select **Check for updates**. Optional startup checks look for stable GitHub releases at most once a day. Checking does not download or install a package.
2. Starting with 2.5.2, the app displays **Release notes** when a newer version is found. **View release** only opens the official release page. If notes are missing or you see only a version number, see [Local updates and release notes](local-update-notes.md#english).
3. For a supported in-app upgrade, save edits, finish transfers and close detached windows and terminals. For an in-app update, open **Settings → About → Software updates**. When Workbench has enough official information to verify a package for your installation, **Download and verify automatically** downloads the matching package and checks it before continuing the update. **Select and verify a local package…** is for a matching official package you already downloaded. Workbench still checks its name, format, size and SHA-256 before updating. Earlier versions may label the primary button **Download and install**. This action starts the update workflow; it does not only download a file.
4. If Workbench finds only a version tag or cannot retrieve package details, choose **View release** or **View official releases**. The official page lists the release notes and downloads separately. In **Assets**, choose **Windows x64 Setup EXE** for an installed copy or **Windows x64 ZIP** for a portable copy, together with the matching `.sha256` file. Opening the page does not start an update. If you download manually, check the filename and checksum before using the package. Missing release notes alone do not block a verifiable package.
5. Restart when prompted. In **Settings → About → Check local runtime**, compare the desktop, page and backend versions and the program marker. The copied diagnostic summary omits local paths. A local build marker does not prove that a GitHub release is installed.

**Manual upgrades from older builds, switching editions and removal**

1. Save edits, finish transfers, then fully quit from the system tray. Closing a window can leave the process running. For an installed copy, run the new installer and keep the registered location. If a file is in use, close the program and retry.
2. For portable copies, use separate folders. See [portable 2.x → 0.1.0](#portable-262-to-010) for the data to check and how to go back. Keep personal files out of shared folders and ZIPs.
3. The two editions keep separate runtime folders by default. Installing the EXE will not import existing servers from a ZIP. Uninstallation leaves connection data on disk. Reinstall in the same location to reuse retained data. Review what is there before deleting anything. Removing the app has no effect on remote jobs or files.
4. After updating, allow old indexes to rebuild. Review LAMMPS column mappings and trajectory associations if prompted. Refresh files that were edited without changing size or modification time.

[Elasticity](#elastic) · [Phonons](#phonons) · [COHP](#cohp) · [Generated inputs](#vasp-project) · [Cases and batches](#workflows) · [Figure export](#figures)

<a name="contents"></a>

## Contents

[2.5.0 quick guide: ten workflows](#workflows-250)

1. [Local workspace and HPC access](#workspace)
   - [Open files or a case folder offline](#offline)
   - [Case summary](#case-summary) · [Calculation progress](#job-progress)
2. [Structure and trajectory workbench](#workbench)
   - [Review structure changes before exporting](#structure-changes)
3. [Trajectory, local structure and electronic structure results](#trajectory-analysis)
4. [VASP 5.4.4 output and electronic structure](#vasp)
5. [CP2K 9.1 logs and scientific analysis](#cp2k-analysis)
6. [CP2K inputs, structures, and projects](#cp2k-input)
7. [Exports, help, and maintenance](#export-help)
   - [Plot studio, overlays and reusable styles](#plot-studio)
8. [LAMMPS logs and linked structures](#lammps-analysis)
9. [Cases, verified transfers and job checks](#workflows)
10. [Structural changes and publication figures](#figures)
11. [VASP inputs, pressure and electronic structure](#vasp-project)
12. [Elastic tensors and directional response](#elastic)
13. [Phonon modes, branch tracking and thermal properties](#phonons)
14. [COHP, periodic bond groups and A/B differences](#cohp)
15. [2.5.0 workflows: from a crystal to a handoff](#workflows-240)
   - [Build a crystal](#new-structure) · [Cu(111) recipe](#model-recipes) · [Safe restart](#restart-240) · [Atom numbers, recipe sources and electrolyte counts](#modeling-242)

[Try three offline examples](examples/README.md) · [Install, update and uninstall](#upgrade)

<a name="workspace"></a>

## 1. Local workspace and HPC access

- [1.1 Overview and shortcuts](#overview)
- [1.2 Add servers, SSH keys, and expiry reminders](#connection)
- [1.3 Language, appearance, backups, and connections](#settings)
- [1.4 Remote folders, sorting, filters, and favorites](#files)
- [1.5 Upload, download, batch actions, and paths](#file-actions)
- [1.6 File preview, editing, and text comparison](#preview)
- [1.7 Terminal, working directory, and clipboard](#terminal)
- [1.8 Slurm/PBS queries, watched jobs, and core-hours](#jobs)
- [1.9 Transfers, history, and structure tasks](#transfers)
- [1.10 Calculation cases and saved entry points](#cases)

<a name="overview"></a>

### 1.1 Overview and shortcuts

1. On first launch, choose **Open local workspace** in Overview to see the four tool categories. For direct access, choose **New structure**, **Calculation input** or **Add server**. Select **All features** to search the catalog. Drag the sample crystal to rotate it. Double-click to reset. You can also Tab to the model and use the arrow keys and Home. The demo does not read your structure files.
2. Each collapsed group previews up to two entries. Cards on the same row line up, and long names and paths fit on one line. Hover to read the full text.
3. Select **Expand** to show more entries and see favorite-folder notes, status, and log shortcuts. Scroll inside the card when the list is long.
4. Select an entry to reopen it.
5. Select **Remove** beside an entry in **Research cases**, **Recent activity**, or **Recent downloads**. This removes the entry from the local Overview. File contents, case pins and analysis state, access history, and download records under **Transfers** are preserved. Reopen a case or revisit a folder or file to show it again. A new download to the same path appears as a separate entry.

![Overview with cases, watched jobs, folders and recent activity](images/235-dashboard-en.png)

[Long paths and collapsed cards](images/173-overview-compact-en.png) · [Remove an item from Overview](images/169-overview-entry-removal-en.png)

Select **Collapse sidebar** at the lower left for more space. Use the same control to expand it again. The desktop remembers your choice. Narrow windows use compact navigation and the smallest widths use a horizontal strip. Toggle light and dark mode from the sidebar or change the size of the whole interface under **Settings → Interface scale**. The app respects the system preference for reduced motion.

![Overview and shortcuts in dark mode](images/293-dashboard-dark-en.png)

<a name="connection"></a>

### 1.2 Add servers, SSH keys, and expiry reminders

1. Select **Add server** from Overview or Settings. Enter the name, host address, port, username and optional starting folder.
2. In password mode, leave the password blank to enter it at login, or opt in to encrypted local storage.
3. In key mode, select a key or set its path, review the fingerprint and expiry schedule, then verify and save.
4. Enter a passphrase when prompted.
5. Use Edit / Replace key to verify and save a replacement.

![Adding a server with password authentication](images/233-connection-en.png)

![Private key selection and optional expiry reminders](images/289-key-form-en.png)

Check Caps Lock if a warning appears while typing a password. Tab and Shift+Tab move within the dialog. Esc returns to the previous view. When prompted, enter the password or key passphrase in the sign-in dialog.

![Check the server name before signing in](images/275-login-en.png)

<a name="settings"></a>

### 1.3 Language, appearance, backups, and connections

1. Use Settings to select Simplified Chinese or English and a light, dark, or system theme. Your connection names keep their original spelling.
2. Review or clear connection history, diagnose a connection, configure expiry notifications, enable background job checks, or disconnect.
3. Standard backups include connections and favorites.
4. A credential backup requires a passphrase.
5. Restore adds entries.
6. Choose a connection and an alias to write SSH config.
7. Existing aliases are preserved.

![Connections, language, scaling, reminders and backups](images/247-preferences-en.png)

<a name="files"></a>

### 1.4 Remote folders, sorting, filters, and favorites

**File system used / total** near the Remote files heading reports capacity for the current mount. On a shared system this includes other users’ files. The listing appears first. Refresh the folder to request a new reading.

1. Choose a server from Files.
2. Use breadcrumbs, Home, Up, or Path to navigate, and Refresh to reload.
3. Filter the current folder, sort by name, time, or size, toggle dotfiles, and adjust toolbar icon size.
4. Click a filename to open it. In Multi-select mode, click the name or checkbox to select that row.
5. Use the star to bookmark a directory, Favorites to reopen it, and Switch server to change hosts.

Enter an absolute remote file path in **Path** to open that file directly. It uses the same format detection as opening from the list, including the structure workbench and recognized calculation viewers.

Press Ctrl+F in the listing to filter the current folder. Clear the field to restore the list. Hover over an icon to see its name when space is limited.

![Remote path, capacity, file tools and folder filter](images/237-remote-files-en.png)

Use the ellipsis on a favorite to rename, group, annotate, or pin it. Use Bookmark this file or Set as folder's main log to reopen an output directly from Overview.

In **Manage favorite**, enter one relative path per line under **File shortcuts**. A comma inside a filename is part of that filename. Existing shortcuts open as separate lines in the editor.

![Favorite file shortcuts, one filename per line](images/125-favorite-filenames-en.png)

<a name="file-actions"></a>

### 1.5 Upload, download, batch actions, and paths

[Remote editing and directory sync](#remote-review)

1. Use Upload to select local files and review the remote destination and conflict choice.
2. The context menu downloads to the default location or lets you save as.
3. Use the directory toolbar or context menu to create folders, rename, delete, or copy paths.
4. Enter Multi-select and apply the available batch action to checked entries.
5. Verify the server and directory before deleting.

Right-click a file or select the dots at the end of a row. The dialog groups available actions by purpose and file type. Check the full path at the top before changing anything on the server.

![Viewing, analyzing, downloading and managing a structure file](images/257-file-commands-en.png)

To rename a remote file or folder, right-click its row and choose **Rename**. The current name is filled in. Enter the new name and press **Enter** or **Confirm rename**. The item stays in its current remote directory. If the name is invalid or a target with that name already exists, correct it in the dialog. The current listing refreshes after success.

![Renaming a file from the remote listing](images/116-rename-en.png)

Drag local files into the remote list from Windows Explorer to upload them. Select regular files for batch downloads or folders for batch bookmarking. A directory must be empty before deletion. Use Compare files on each file in turn to compare across directories.

Upload uses the folder you were viewing when you opened the picker. Close the conflict dialog to cancel the upload. Select Overwrite to apply that policy to the listed duplicates.

During the transfer, the new data is written to temporary storage on the server and published to the destination after the upload completes. Cancel from **Transfers → Active** to stop an unfinished upload. If the server rejects a safe creation or replacement, the operation reports an error and the existing target is preserved.

Choose the default location or a specific folder for a batch download. Close the destination dialog to cancel it.

The default uses the save location in Transfers. If two selected files resolve to the same local name, download them separately. Multi-select accepts up to 100 entries per batch.

Downloads to the default location, batch downloads, and repeat downloads keep existing files. If `OUTCAR` already exists, the next copy becomes `OUTCAR (1)`. Check the final name in the download history under Transfers. To replace an existing copy, use **Save As** and confirm the replacement in Windows.

![Upload conflict choices](images/87-upload-conflict-en.png)

![Batch download destination](images/88-batch-download-en.png)

[Reading filesystem capacity](images/181-remote-capacity-en.png)

<a name="preview"></a>

### 1.6 File preview, editing, and text comparison

1. Open a file or choose Open preview.
2. Search text, follow append-only output, select columns in a numeric table to plot them, or open a PDF viewer.
3. Use Edit text to edit a regular UTF-8 file up to 512 KB. Check the path before saving back to the server. If the file changed remotely after opening, reopen it before saving your edits.
4. Select two regular text files to compare them and verify which file is on each side.

In the preview, Ctrl+F searches the loaded block. In the editor, press Ctrl+F to focus the search box, Enter to find and F3 to continue. A marker indicates unsaved edits. Check the prompt before discarding them.

![Preview with search and block navigation](images/259-text-reader-en.png)

![Finding an INCAR keyword in the numbered editor](images/261-editor-en.png)

The first and second paths in the comparison match the left and right line numbers. A minus marks a removal and a plus marks an addition. Select **Changes only**, then **Previous change** or **Next change** to jump between groups of adjacent edits. Each file is limited to 500 lines and the product of the line counts must be at most 200,000.

![Comparing two INCAR files by change group](images/279-compare-text-en.png)

For large logs, jump to the beginning, end, or neighboring blocks. Search scans the loaded block. The science summary and plots read the entire file. Warning navigation helps locate diagnostics, and related calculations opens outputs in the same group. Change wrapping or font size for long lines, and use Copy path to reuse the location in Terminal.

Follow mode refreshes the text when the block changes. UTF-8 text such as Chinese characters and emoji stays intact across block boundaries. Going to the beginning or a neighboring block pauses following and keeps your search term. Switching pages dismisses the pending preview.

When a saved reading position is unavailable, the preview opens at the end. Use the navigation controls to return to the desired block.

The text editor preserves a file's line endings when the file consistently uses CRLF, LF, or CR. Text comparison ignores differences in the newline sequence. Search treats the entered text literally and highlights the original characters.

![Search and highlights while following a log](images/86-follow-search-en.png)

**Locate a message.** Open **Find warnings** and filter by ERROR, WARNING, ZBRENT or FATAL. Results show the line number within the loaded block and nearby text. Load up to 200 more at a time. Select a result to pause live updates and return to its source. Check the surrounding calculation before concluding that a run failed.

![Locating messages in the current log block](images/281-warning-list-en.png)

**Follow two quantities.** Open **Analysis & charts**, pick X and Y, then optionally choose a second Y. The two plots share X and keep independent Y scales. Choose the last 20, 50 or 100 rows, or all rows, then **Zoom in on tail**. Click a curve or focus it and press the arrow keys to read both plots. If more than 6,000 points are available, a notice indicates that the series has been sampled evenly before range selection and zooming. Consult the source for an exact step.

![Reading temperature and energy at a common time](images/283-quick-chart-en.png)

**Save PNG** writes the current plot or both plots to a local file. One panel is 1800 × 900 pixels and two panels are 1800 × 1800. Open **Plot studio** beside either series to edit the legend or overlay data.

<a name="terminal"></a>

### 1.7 Terminal, working directory, and clipboard

1. Choose a server and connect in Terminal, or open it from the current Files folder.
2. When the shell reports its path, select Open in Files to browse there.
3. The toolbar clears the view, copies the selection, pastes, fits the terminal, changes font size, or enters fullscreen.
4. Use Reconnect for a new connection or Disconnect to close it.
5. Commands run on the selected server. Keep up to eight terminal tabs open, each with its own server connection, working directory and output.

Switching tabs preserves each live shell, working directory and screen contents. Closing a tab ends that session; reconnect after a disconnect to open a new connection. The toolbar shows the active tab's server. Use **Split** for two side-by-side tabs, or **Tile** to arrange three or more. **Pop out** moves a tab to another window that can be dragged to another monitor; closing that window docks the tab again. Only the focused pane receives keyboard input. Multi-line pastes follow the shell's paste mode. **Open in Files** requires a confirmed directory from the current session.

The toolbar shows the active connection and folder. Resizing the window or collapsing the sidebar adjusts the rows and columns in the current session. Press Esc to leave full screen.

![Terminal connection, working directory and text size controls](images/243-terminal-en.png)

<a name="jobs"></a>

### 1.8 Slurm/PBS queries, watched jobs, and core-hours

Slurm shows pending requests separately from allocated resources. Job names can contain vertical bars. The custom range includes both dates. Daily totals divide CPUTime in proportion to the run time on each server date. An eight-core job from 11 pm to 1 am contributes eight core-hours to each date and counts as one job overall. Daily shares are estimates if a job pauses or its allocation changes.

![Daily core-hours and pending requests](images/187-job-accounting-en.png)

1. Choose a server and scheduler, then query current jobs or history.
2. Open details for state, elapsed time, core count, path, and raw scheduler output.
3. Select **Watch job** or **Unwatch job** in the job details. Repeating the same action from another window keeps that watch state.
4. Verify the job ID before canceling. If cancellation is unconfirmed, the scheduler may already have received the request. Choose **Refresh progress** manually to verify the state before cancellation becomes available again. The app does not retry or roll back the request automatically.
5. Core-hour statistics support presets and date ranges and use job CPUTime without double-counting job steps.
6. History depends on scheduler support and permissions.

You can switch to the history query while the current-job query is still running. For a custom reporting range, choose an end date on or after the start date. A CPUTime value of zero is counted as zero. **Open work directory** and the output actions in Slurm job details accept paths containing spaces.

Changing the server or scheduler clears the list. Run a new query. When current jobs or history refreshes, reopen details from the new list, even for the same job ID. Late details or errors from the old list do not replace the current results. This does not affect scheduled jobs.

![Queue queries and core-hour accounting](images/241-jobs-en.png)

![Job output, resources, timings and working folder](images/285-job-detail-en.png)

<a name="job-progress"></a>

#### Calculation progress in a job

[Wall-time warnings, read-only preview and remote restart](#restart-240)

[Check job progress and notifications](#workflow-jobs)

1. In **Jobs**, choose a server and Slurm or PBS, query current jobs, then open **Details / Actions**. Check the working directory, output file and state. Queued jobs skip older output in their directory.
2. One candidate can load automatically. If both scheduler output and a calculation log exist, choose the file for this job and click **Read**. Use **Other filename** for custom CP2K names. Enter a file name inside the job directory and select the engine if needed. Check **Open analysis** for an older run in a reused folder.
3. The cards show the latest step, energy, temperature and available force, moment, SCF and optimization evidence. During an unfinished VASP electronic iteration, the metrics refer to the previous recorded ionic step. Check SCF convergence, geometry convergence and termination separately.
4. **Refresh progress** updates both the scheduler details and the calculation. **Every 30 s** enables polling while the view is active. A file change or closing the dialog turns polling off. **Stop reading** interrupts the scan. Logs over 32 MiB require a manual **Read** to limit remote traffic. Reading and estimating time leave the job untouched.

**Reading the estimate.** At step 12 of 24, a median of 14 seconds per step over eight recent timing samples gives 12 × 14 = 168 seconds, or 2 minutes 48 seconds. For a restart, enter the absolute **Expected final step**. Clear the field to return to automatic detection. The panel leaves unsupported estimates blank.

| Engine | Timing evidence | Limits |
| --- | --- | --- |
| VASP | MD [NSW](https://vasp.at/wiki/index.php/NSW) and `LOOP+` real time | An optimization step limit cannot predict convergence. Conflicting run parameters disable the estimate. |
| CP2K | [MD steps](https://manual.cp2k.org/cp2k-9_1-branch/CP2K_INPUT/MOTION/MD.html) and time per MD step | Logs that start well into a run need an explicit endpoint. Force evaluations alone do not establish MD steps. |
| LAMMPS | [Thermo output](https://docs.lammps.org/thermo_style.html) `CPULeft` takes precedence while the current estimate has remaining steps. An explicit `run N` or `run N upto` and CPU differences can also support an estimate. Reaching the target stops the estimate and its wall-time warning, but does not indicate scheduler completion. An error after the last thermo table takes precedence in the log status; any previous step is historical. | `timeremain` reports time until a timer limit. It cannot predict when the calculation will finish. |

![Simulated PBS job showing the selected output, current step and estimated time left](images/207-job-progress-en.png)

<a name="transfers"></a>

### 1.9 Transfers, history, and structure tasks

[Pause, verify and resume a large file](#verified-transfer)

1. Set the download location in Transfers.
2. Use **Cancel** next to an active upload or download. An upload canceled before it is put in place preserves any existing destination file.
3. Use download history to locate local files and upload history to reopen remote folders.
4. Structure tasks tracks analyses, exports, and resumable work. Closing the workbench records an unfinished trajectory analysis as canceled.
5. Check active transfers before exiting.

![Transfer queues and save location](images/245-transfers-en.png)

![Saved filenames and local folders in Download history](images/287-saved-downloads-en.png)

While a cancellation request is pending, the active row shows **Canceling…**. **Clear history** removes records from the selected history tab. Files already transferred stay at their destinations.

![An active upload with a pending cancellation](images/123-transfer-canceling-en.png)

![Transfers, history, and structure tasks, figure 2](images/64-structure-tasks-en.png)

<a name="cases"></a>

### 1.10 Calculation cases and saved entry points

1. Open a case overview from its file directory.
2. Follow its grouped files to a structure, OUTCAR, or electronic analysis and verify the case directory.
3. Pin frequently used cases to Overview.
4. Reopen the case and choose Resume last analysis to restore its recorded entry point and settings.

**Project library and read-only results**

1. In **Project library**, enter a name and comma-separated tags, then choose **Create project**. Use **Add** on individual folders. Search by project, tag, server or path. Identical paths on different servers are distinct. References store stable server IDs and absolute folders, not credentials or copies of remote directories.
2. In a remote [Case summary](#case-summary), select a metric, filter and check the rows, then open **Project library**. Select the project and check the values, units, source files, runs, steps and convergence. Expand a source for its size, modification time and any summary block signature. This signature is not necessarily a whole-file SHA-256.
3. Add an optional note, check **I reviewed these values and sources**, then choose **Freeze results**. This adds the corresponding folders and saves only available values. Missing results are not zero. Each snapshot holds up to 100 readings, with up to 30 snapshots per project. Freezing does not certify convergence.
4. Opening a project does not scan servers. Use **Reread and compare** on a snapshot to check the original server, file, engine and run. The app uses the output type saved at freezing (VASP, CP2K or LAMMPS) rather than guessing from a custom filename or the start of the log. A parse failure or a different run is not a match. Changes to signatures, values, units or status are distinguished from unavailable evidence. Cancellation or failure leaves the snapshot intact. Removing a reference keeps snapshots. Confirming deletion of a project removes its local records.

![Resuming work with structures, results, inputs and job files](images/265-case-en.png)

<a name="offline"></a>

### 1.11 Open files or a case folder offline

See [calculation input and output checks](#calculation-input-and-output-checks) for the three engine workflows.

**Choose an action.** The four cards in **Local** offer eleven shortcuts. Select the heading or arrow for the full tool list. Hover over a shortcut for a description. Select **Open local workspace** in Overview to reach the same four categories.

| Card | Shortcuts | Also available from the heading |
|---|---|---|
| Structures and trajectories | [New structure](#new-structure), Open structure | [Stitch trajectories](#handoff-240), [VASP initial NEB path](#vasp-prep) |
| Calculation results | Open output, [Case summary](#case-summary) | [VASP thermal corrections](#vasp-prep) |
| Calculation inputs & cases | [Generate CP2K, VASP or LAMMPS input](#control-first), Edit CP2K input, Open case folder | [Calculation file handoff, Check handoff ZIP](#handoff-240) |
| Plot studio | Import data table, Open plot package | [Custom reaction free-energy diagram](#surface-energy-240) |

![Four cards and eleven shortcuts in Local](images/239-local-start-en.png)

**Create a cell or view a trajectory.** Select **New structure** in Overview or Local to enter a unit cell. Select **Open structure** and choose a single XDATCAR to inspect its frames. To join LAMMPS dumps, select **Structures and trajectories → Stitch trajectories** and review each seam before saving a copy.

![Create, open, stitch and NEB actions under Structures and trajectories](images/v262-structure-tools-en.png)

**Read output or compare cases.** Select **Open output** and choose one OUTCAR. For an unfamiliar log name the app checks the opening lines. If you see a text preview, close it and choose the appropriate analyzer beside the file. To compare directories, select **Case summary**, choose their common parent and check the quantities and units in each row.

![Output, comparisons and thermal corrections under Calculation results](images/v262-results-tools-en.png)

**Edit an input or verify a handoff.** Select **Edit CP2K input** and choose one `silicon.inp` to open the editor. For separate coordinates, restarts or included files, use **Open case folder** first, then choose the editor beside the input. To verify an archive, select **Calculation inputs & cases → Check handoff ZIP** and choose the original bundle.

![Editing, folders and handoff tools under Calculation inputs & cases](images/v262-inputs-tools-en.png)

**Plot data or reopen a figure.** Select **Import data table** and choose a DAT, CSV, TSV or TXT file. Put X in the first column followed by Y columns, with an optional header row. Use **Open plot package** with a workbench `.mathpc.zip` to restore curves and styling. Use the handoff tools for handoff archives.

![Table import, plot packages and reaction paths under Plot studio](images/v262-plots-tools-en.png)

**After selection.** A single matching file opens directly. For multiple files, incomplete listings or a mismatch, check the list and select how to open each file. The same four category buttons remain above the list and wrap on narrow screens. Press `Esc` to leave a category or `Ctrl+K` to find a tool. Select **Close workspace** to return to the four cards.

![Compact tools, folder filters and the file list in a narrow window with a synthetic case](images/v256-local-en.png)

If a folder cannot be read, **Refresh** and **Retry** both read the folder shown in the breadcrumb. Select a parent folder in the path to go back.

**Filter files or analyze a folder.** The name filter, type filter and count refer to the file list. Under **Current Directory**, use **Case timeline**, **Materials analysis** or **Case summary** for the folder. **Batch results** appears only for a regular file named `mathpc-batch.json`. If a subfolder moves, the obsolete rows and analysis actions disappear. Follow the breadcrumb back to a parent or retry once the directory is available again.

1. Select **Local** in the sidebar. Use **Choose files** for one or more files in the same folder. Only the selected files are accessible. Use **Choose case folder** to include companion trajectories, restart files and input fragments.
2. Click folders to enter them and use the path above the list to go back. Filter by name or category. Each folder lists up to 20,000 entries and skips links. Select **Show more** to see the next page.
3. Select OUTCAR to plot results, XDATCAR or a dump to inspect trajectories, or silicon.inp to open the structure workbench. For inputs without coordinates, choose **Edit CP2K input** in the action menu. The app reads the beginning of custom log files to identify their type. Select an analysis manually if needed. Text preview covers the first 256 KiB.
4. Edit a working copy in the separate window. Choose a new file name in the save dialog when exporting. This workflow keeps files local and leaves your SSH selection unchanged. Optional local CP2K preflight requires WSL and CP2K.
5. Select **Refresh** to update the listing. **Close workspace** clears the list. Existing analysis windows retain access to their original selection until you close them.

![Local workspace folder, filters and file actions](images/191-local-workspace-en.png)

<a name="case-summary"></a>

### 1.12 Case summary

[Compare adsorption sites and draw a custom free-energy path](#surface-energy-240)

[Case timeline](#timeline) · [Batch results](#batch) · [Phase stability](#phase-pressure)

**Example.** Three silicon MD runs, a CP2K calculation and a LAMMPS run share one parent folder. First check termination across the folder, then compare the energy traces of the silicon runs.

1. Open the parent in **Files** or **Local → Choose case folder**, then choose **Case summary**. Remote directories selected in Files are preselected. Otherwise, up to 20 candidate folders are checked, including the current folder if it contains output. Click **+** to list one more level. **All / None** applies to matching folders on the left. Verify the selected count before scanning.
2. Automatic discovery covers `OUTCAR`, `log.lammps`, common `.log` and `.out` names and standard output. For a custom name, enter the same basename in each folder, such as `run-03.results`, and choose the engine. An engine alone filters detected results. Decompress archives first.
3. **Scan folders** reads the checked folders sequentially without recursive traversal. Remote files are read through SSH/SFTP and analyzed locally. **Stop** retains returned results. Look in **Termination** for missing or unreadable files.
4. Each output file initially shows the last recognized record of its last run. Turn on **All runs** for concatenated logs. Missing fields show — and are never filled from another run. Check SCF, optimization and termination separately. A truncated file can also lack an end marker. Click a filename to open the detailed analysis.
5. Click a column name to change sort direction. **Compare** moves the chosen metric next to Step. Select `TOTEN [eV]` in **Quantity and unit**, check the three silicon runs and click **Overlay curves**. Up to 24 traces can share an axis if their X conventions, quantities and known units match. Rescan changed files. Check the atom counts, energy references and input settings yourself before drawing physical conclusions.
6. **Export DAT** saves **checked rows in the current filter** across pages to a local tab-separated file. It includes paths, names, run numbers, quantities, units, statuses and error lines. Missing numbers are `NaN`. Check units before plotting in Origin and review the directory names before sharing.

| Column | Interpretation |
| --- | --- |
| Energy and pressure | VASP uses TOTEN free energy and external pressure. CP2K uses potential energy and measured pressure. LAMMPS uses potential energy when the column exists, otherwise total energy. |
| Peak force and moment | The maximum atomic force magnitude is separate from the largest LAMMPS force component. VASP total moment or vector magnitude is separate from peak absolute Mulliken or Hirshfeld atomic spin populations in CP2K. |
| Convergence and termination | VASP shows the latest recorded electronic iterations. The CP2K fraction counts converged SCF reports out of explicit reports in that run. LAMMPS minimization lists the stopping criterion. |

![Selecting folders and compatible results for comparison](images/267-case-summary-en.png)

![Five synthetic cases with separate units, convergence evidence and termination status](images/201-case-summary-en.png)

<a name="workbench"></a>

## 2. Structure and trajectory workbench

- [2.1 Open structures, detached windows, and frame navigation](#open-structure)
- [2.2 Rotation, panning, projection, and cell lines](#view)
- [2.3 Atom and element appearance, material, and lighting](#appearance)
- [2.4 Bonds, bond lengths, bond styles, and measurement](#bonds-measure)
- [2.5 Periodic images, individual outside objects, and wrapping](#periodic)
- [2.6 Atom table, element groups, Shift selection, and constraints](#selection)
- [2.7 Coordinates, cell matrix, frame copies, and undo](#edit)
- [2.8 LAMMPS types, units, periodicity, and image flags](#lammps)
- [2.9 Plane and layer views, normals, and coordination polyhedra](#planes)
- [2.10 Slabs, terminations, vacuum, and matrix supercells](#modeling)
- [2.11 Space groups and cell standardization](#symmetry)
- [2.12 Split and overlay comparison](#compare)
- [2.13 Quick sessions, named sessions, and drafts](#session)
- [2.14 Single frame, batch ranges, precision, and names](#export)
- [2.15 Save PNG, TIFF, SVG or PDF](#images)
- [2.16 Substitutional doping](#substitution)

<a name="open-structure"></a>

### 2.1 Open structures, detached windows, and frame navigation

Pick a tab, then look for the group heading. The headings are labels, not extra menus. Available tools depend on the file, frame and working copy.

| Tab | Where to look |
| --- | --- |
| Display | **Appearance** for materials and colors; **Bonds & markers** for connectivity and constraints; **Cell** for periodic images and display-only vacuum compression; **View** for sections, annotations and measurements. |
| Atom table | Filter rows, select atoms in the table and viewport, or color by property. |
| Edit | **Geometry** for positions, rigid selections, constraints and the cell; **Crystal models** for slabs, doping and defects; **Interfaces** for adsorption, interface matching and water layers; **Model tools** for recipes. |
| [Analysis](#analysis-route) | Choose Structure, Trajectory, Interactions or Compare, then a specific tool. |
| Export | **Structure** for the current frame, preflight and batch export; **Graphics** for images and movies. |

**Search by name.** In the workbench, press `Ctrl+K` and enter a title, short name or keyword. Full-width letters work too. For `RDF`, **RDF and coordination** ranks ahead of the network tool, which only mentions RDF in its keywords. Press Enter to open the first available match. Enter while composing text with an input method only confirms the text. Opening a panel does not apply edits.

1. Open a recognized POSCAR/CONTCAR, XDATCAR, LAMMPS dump or data, XYZ/ExtXYZ, CIF, or PDB.
2. The desktop app opens the workbench in a separate window so you can keep browsing in the main window.
3. Available frames display while indexing continues.
4. Use the slider, stepping, playback, or jump by frame number or original step.
5. Frame numbers start at 1 and original steps come from the file.
6. If a step linked from analysis is still indexing, the workbench shows the first available frame. Choosing a frame, searching for a step, or starting playback cancels the pending jump.
7. Jumping back to the displayed frame preserves hidden objects, selection, and undo history. If a link from calculation analysis fails validation, the current working copy stays open.

If a trajectory opens before any frame has been indexed, the first complete frame appears as soon as it is available. Dragging the slider back to the displayed frame cancels a pending jump. If a link is invalid in a newly opened workbench, the warning remains visible and the first readable frame opens.

**Only one frame available?** Check indexing progress. Shortcuts for migration paths, MSD and batch export update when multiple frames become available. If the source trajectory has changed, reopen it before working across frames. Batch export reads original frames. To save edits, use **Export → Current frame**.

**Reopening a local structure.** In the desktop app, opening the same path within the same local file selection retries a failed load. You can also click **Read structure again** on the error page. In a separate local structure window, use **Text preview** to inspect the selected file read-only (up to 256 KiB per view). Close the preview to return to the error page. If a working copy is open, the app checks the source SHA-256 without replacing your edits. If the file changed or cannot be verified, save your changes separately, close the child window and reopen the file. This check runs only on reopening, not in the background or for remote, linked or live trajectories.

**Reopening exports.** A recognized structure extension takes precedence over the original filename prefix. For example, `XDATCAR-1.vasp` opens as POSCAR and `POSCAR.xyz` as XYZ. Names without a recognized structure extension, such as `XDATCAR.large` or `dump.production`, keep their usual interpretation. The same extension rule applies when comparing the previous local version. A name does not validate the contents or expand overwrite permissions. Decompress archives first.

**Start at the canvas**

- The top toolbar handles picking, box selection, rotation, panning, fitting, undo and redo. Choose **View** for projection, orientation and rotation angles. In compact windows **More tools** holds zoom and history.
- Select **Display**, **Atom table**, **Edit**, **Analysis** or **Export**, then choose a task. The workbench retains form settings when you switch tasks. A pending preview keeps its Apply and Cancel actions.
- Press **Ctrl+K** for **Find tools**. Try “highlights”, “coordination” or `SVG`. Enter opens the first available match. Escape closes the search or the active menu.
- The timeline stays below the canvas. In compact windows choose **Frame tools** to jump by frame number or original step. **Analysis** groups tasks by question. Use **Back to analysis** to choose another task.

![Viewport, frequently used controls and inspector](images/211-workspace-en.png)

![Trajectory controls and analysis by question](images/219-analysis-deck-en.png)

![Atom table alongside the canvas](images/229-table-dock-en.png)

<a name="view"></a>

### 2.2 Rotation, panning, projection, and cell lines

1. Drag to rotate, pan to reposition, scroll around the pointer to zoom, and use Fit to recenter.
2. Under **View → View direction**, choose which side to look from. **From +a (right)** places the camera on the positive side of the a axis, looking toward the structure center. Choose **From −a (left)** for the opposite view. Use perspective or orthographic projection.
   Right/left, top/bottom and front/back refer to `+a/−a`, `+b/−b` and `+c/−c` respectively, not to the current screen orientation. You can also view the structure from its Cartesian directions `±X`, `±Y` and `±Z`. Without a valid cell, only Cartesian directions are available.
   In a skew cell, a lattice vector need not be perpendicular to its corresponding face. To face (100), (010) or (001) directly, choose the plane normal `a*`, `b*` or `c*`, respectively. For the opposite side, choose `−a*`, `−b*` or `−c*`.

   **Switch sides quickly.** **Six views** starts open on the canvas toolbar. Click its heading to collapse or expand it. Choose a view basis, then click a face. Changing the basis alone leaves the camera in place. With **Cell vectors** (the default), Front/Back use `+c/−c`, Left/Right use `−a/+a`, and Top/Bottom use `+b/−b`. Choose **Face normals** to use the same signs with `a*`, `b*` and `c*` instead, or **Cartesian axes** for `X/Y/Z`. Clicking a face fits the structure to the window. You can undo the view change. The atomic coordinates stay the same.
   **Front +c** means the observer is on the cell's `+c` side, looking toward the center along `−c`. **Back −c** means looking from the `−c` side toward `+c`. These labels do not change when the viewport rotates.
3. Under **Display → Cell**, set the outline, color, line type, width and opacity.
4. Set the background from the viewport toolbar.
5. Under **View → Rotation axis**, choose **Structure X/Y/Z** for a Cartesian axis fixed to the structure, or **Cell a/b/c** for a lattice vector when the cell is valid. **Screen X/Y/Z** stay fixed to the screen (right, up and toward you). Enter an angle such as `5` or `-37.5` in **Custom angle (°)** and press Enter or select **Rotate view**. Positive angles follow the right-hand rule. The axis passes through the camera’s current rotation center, which moves with the structure when you pan. Rotating the view never changes atomic coordinates.
   Select **Collapse canvas tools** to free space over the canvas and **Expand canvas tools** to restore the controls.
6. The **Element legend** in the toolbar above the canvas shows element colors and counts. Click the heading to collapse or expand it, and scroll horizontally when the list exceeds the available space. It stays available when the side tools are collapsed.
7. Resize the window without reopening the structure. At 960 × 700 the five tool tabs sit beside the canvas. At smaller widths use **Go to structure tools** to open the floating inspector, then **Back to structure view** or Escape to return.

**Move selected atoms in a direction.** Under **Edit → Rigid selection**, choose **Move along direction**, then select a Cartesian axis, cell axis, custom Cartesian vector or direction from atom A to B. Enter a nonzero distance. Review the preview and affected atoms before applying. This edits only the working copy and can be undone; it does not unfold or wrap atoms across periodic boundaries. In Coordination, choose fill-only or edge-only rendering to draw one polyhedron style; **Hide** turns off the polyhedron without changing the structure.

**Shorten vacuum in an illustration**

1. View the slab from the side. Under **Display → Vacuum compression**, check the detected axis and actual gap, then select **Enable vacuum compression**. It is off by default.
2. Enter any positive value smaller than the actual gap in **Displayed vacuum (Å)**. **5 Å and 10 Å are shortcuts only.** For example, a cell height of 25 Å normal to the slab, with 5 Å between the outermost atomic layers, leaves a 20 Å gap. Enter `7.5` to show 5 Å of material and 7.5 Å of vacuum, a displayed height of 12.5 Å. Dashed cell edges mark the compressed region.
3. Detection requires units in Å and a known cell with either full periodicity or just the slab normal open. The estimate uses atom centers projected onto the face normal, not atomic radii or the sloping edge length of a skew cell. It uses the largest periodic gap or adds the two margins on a nonperiodic axis.
4. Only a single clear gap of at least about 8 Å qualifies. The view stays uncompressed if the next gap on that axis is at least half as large, if a secondary or transverse gap exceeds 6 Å, during a structure edit preview, or if the requested thickness is out of range.

Compression affects only the viewport and still images. A caption in the lower right shows the actual and displayed thicknesses. The scale bar is temporarily hidden. Do not measure across the dashed region on the image. Measurements, analyses and exported structures use the original cell and coordinates. Turn compression off before making a movie. To change the actual gap, use the [slab builder](#modeling).

![Trajectory tools in a narrow window](images/223-studio-narrow-en.png)

![Structure workbench in a 960 × 700 window](images/175-compact-workbench-en.png)

[Compact material selector and 3D canvas](images/215-compact-studio-en.png)

To change the size of text and controls, choose **Settings → Appearance & language → Interface scale**. The desktop saves the selected value and applies it to the main window and detached workbench and analysis windows. Use **100%** for the standard layout. Image export dimensions are set in the export panel.

![Interface scale in Settings](images/177-interface-scale-en.png)

![Rotation, panning, projection, and cell lines, figure 2](images/18-cell-appearance-en.png)

<a name="appearance"></a>

### 2.3 Atom and element appearance, material, and lighting

1. In **Display → Atom**, set the overall scale or choose an element and set its size. Expand **Element color** to see the palette and both RGB and HSL. Changing either set of values or picking a color updates the other controls and the structure.
2. Under **Display → Atom**, set the overall opacity. It starts at 100%. Use **Selected atoms**, **Current element**, or **Atom table filter results** to apply a separate value to the matching atoms. **Use overall setting** clears those overrides.

   **Manual colors.** Select atoms in the [atom table or viewport](#selection). Go to **Display → Manual colors**, set **Custom atom color**, then choose **Apply to selected atoms**. To color just two oxygen atoms, for example, check those two rows instead of changing the element color. Checkboxes for restoring hidden or deleted rows do not select atoms for coloring.

   Clearing the selection keeps the colors. Reselect those atoms and choose **Clear colors for selected atoms** to remove just those overrides. **Clear all custom colors** removes every manual override. Property coloring still applies if enabled.

   Open **Display → Markers** to toggle the constraint rings and set their color and width. Fully and partly fixed atoms have yellow rings by default. Opaque foreground atoms hide the parts of rings they cover. Periodic images and image exports use the same rule.
   Under **Markers → Fixed-layer immersion**, enable **Show immersed fixed atoms**. A valid cell and at least one confirmed periodic axis are required. The surface runs parallel to the other two lattice vectors. Auto uses the nonperiodic axis of a two-dimensional periodic slab, or c for other cells. The liquid surface rises above the highest upper edge of the atoms included in immersion. Translucent liquid fills the space below.
   Choose **Turquoise water**, **Ice-blue gel**, **Amber resin**, or **Lavender gel**, then adjust **Liquid color** and **Immersed atom color** independently. By default the tint applies to fully fixed atoms. Enable **Tint partly fixed atoms** to include them in the tint and the automatic liquid level. Mobile atoms at the same height keep their colors. Visible periodic images inherit the tint, including outside-cell endpoints drawn by periodic bonds. PNG and TIFF use the current appearance. Structure exports write coordinates and constraints according to the chosen format.

   Enable **Tint immersed bonds** to tint bonds as well. The half nearest an immersed atom follows that endpoint's cell-relative liquid level and atom tint. When both endpoints are included, each half follows its own liquid level. The option is off by default, can be saved in a workbench session, and applies to image exports.

![Atom constraint appearance with an automatic liquid level and optional bond tint](images/167-immersed-bonds-en.png)

**Sizes and proportions**

Go to **Display → Atom** and choose a radius profile. **Balanced** is the default for new views. Its ball-and-stick display radii for H, He, C, N and O are about 0.228, 0.308, 0.395, 0.369 and 0.343 Å. Select an element to see its scaled display radius. A minimum and maximum screen size apply at extreme zoom levels. **Classic** reproduces earlier proportions. Space filling continues to use van der Waals radii with a visual fallback for missing values.

The profile only changes how the structure looks. Bond cutoffs, coordinates, measurements and exported structures stay unchanged. For background on scaled display radii and covalent radii, see [VMD graphical representations](https://www.ks.uiuc.edu/Research/vmd/vmd-1.8.7/ug.pdf#page=63) and [Cordero and colleagues](https://doi.org/10.1039/B801115J).

![Element sizes, display radius, color and opacity](images/221-atom-size-en.png)

**Materials and lighting**

1. Select **Display → Material**. The swatches share a blue sample for comparison. Choosing one applies the same finish to atoms and bonds while preserving the assigned colors. Start with Resin for routine inspection. Ceramic and Matte soften reflections. Try Pearl, Lacquer, Gloss, Velvet, Metal or Alloy for different highlights. Flat shows the unshaded base colors.
2. Choose Soft studio, Natural diffuse, Side light, Illustration or Classic. Set the light direction, then tune intensity, fill light, highlights, rim light and contact shadows. Increase fill to soften dark areas. Reduce highlights for very bright surfaces. Cast shadows can be switched on independently.
3. Zoom in, choose **Lacquer** and **Side light**, then set contact shadows to 70%. Look at the junction between a bond and an atom. **Reset lighting** restores the material, light and focus defaults while keeping sizes, colors and opacity. Older styles load with classic lighting and radii.

![Lacquer with side lighting at close range](images/225-studio-closeup-en.png)

**Keep the foreground sharp**

In **Depth of field**, try 42% blur, 17% in focus and a 132% blur slope. The in-focus range starts at the front. Raise it to keep more layers sharp. Raise the slope to reach maximum blur sooner. A zero blur or slope switches the effect off. The default slope is 100%. A scene needs depth separation for the effect to show.

The normal renderer uses the depth of each visible surface pixel. Blur can change across a sphere or along a tilted bond. Contact shadows use opaque surfaces. Very large scenes and low-memory devices can fall back to banded focus and omit contact shadows. Labels and controls stay sharp.

![Depth of field across atoms and bonds](images/213-lighting-en.png)

![Blur slope in a two-layer test](images/146-depth-slope-en.png)

![Fixed-atom markers ordered from fully visible to fully covered](images/121-fixed-atom-occlusion.png)

Open **Display → Presets**. Enter a name, choose the scope, and select **Save style**. Open another structure and apply it from **Saved styles**.

- **Basic style** works across structures. It includes cell lines, atom and bond appearance, element-specific colors and sizes, materials, lighting, and global and element-pair bond cutoffs. Cutoffs apply only when length units are verified to match; older basic presets and unknown units leave your cutoffs alone.
- **System style** also includes rotation, zoom, pan, outside-cell atom style, bond cutoffs, image ranges, projection, and filters. Apply it to structures with the same elements, periodic axes and verifiably matching length units. Framing scales with the target structure and canvas. Per-atom, per-bond and retained-object settings also require matching atom IDs, elements and order. Older presets still work when their length units can be verified. Re-save legacy native or reduced-unit presets from a structure with verified units. Set a view and save under the same name to add camera framing. Presets are stored locally.

After applying or saving a preset, click **Style name** to enter another name. To update an existing preset, enter its name, click **Save style**, then click **Replace style** in the panel.

When multiple workbench windows are open, saving or deleting a style updates the list in each window. Apply the style in the window whose view you want to change.

![Screen-axis rotation controls and a system style with a saved view](images/120-system-style-view-en.png)

![Combined appearance tools with HSL and selected-atom opacity](images/108-atom-bond-appearance-en.png)

![Atom and element appearance, material, and lighting, figure 1](images/20-materials-en.png)

![Atom and element appearance, material, and lighting, figure 2](images/28-attribute-colors-en.png)

<a name="bonds-measure"></a>

### 2.4 Bonds, bond lengths, bond styles, and measurement

1. Enable bond detection in Display → Bonds and lengths.
2. Tune the cutoff and turn on bond-length labels when needed.
3. A LAMMPS dump may contain coordinates only, so infer its bonds by distance.
4. In **Display → Bonds**, set bond width, color, style, and overall opacity. Set a separate opacity for the selected bond or for bonds matching an element pair, touching selected atoms, or with both ends matching the atom-table filters.
5. Open **Display → Measure**, choose distance, angle, or dihedral, then pick two, three, or four atoms respectively. On narrow screens, add a point by entering the atom’s 1-based index in the current structure, not its ID. After you switch tools or collapse the sidebar, clicking an atom changes the selection without adding a measurement point. Return to **Measure** to continue picking points.

**Dihedral.** Both A–B–C and B–C–D must define a plane. Direct and MIC modes check the actual measured coordinates. If either triple has coincident or nearly collinear points, the dihedral is undefined and cannot be pinned or included in a measurement DAT.

**Point to local plane (3 + 1 points)** uses A, B and C in that order to set the normal, and measures the signed height from D to its perpendicular foot. Swapping B and C flips the sign. Check the chosen images for direct distances. Minimum-image mode uses A as the anchor for the nearest images of B, C and D. For ties or collinear plane points, pick different sites. To disambiguate images, select them explicitly in **Direct Cartesian** mode.

**Pin measurement** keeps up to 32 completed readings in this workbench: distances, angles, dihedrals and plane heights. Show, hide, copy or remove pins individually. Choose **Copy all** or **Export DAT** before closing. Pinned readings are snapshots: the list retains their frame, sites, image offsets, units, and distance convention. They do not become current picks or appear in exported images; an annotation whose frame or sites no longer match is not drawn.
6. Pick visible periodic images directly. **Direct Cartesian** uses the displayed positions and shows each image's lattice offset. **Minimum image (MIC)** uses the shortest periodic displacement. If hiding an object or changing a boundary threshold removes a point from view, the measurement drops that point.

![Bonds, bond lengths, bond styles, and measurement, figure 1](images/75-bonds-and-measurement-en.png)

[Screenshot 20](images/20-materials-en.png)

<a name="periodic"></a>

### 2.5 Periodic images, individual outside objects, and wrapping

1. Enter the start and end for a, b, and c under **Display → Periodic images and supercell**. Press Enter or leave the field to update the supercell in the working copy. The start is inclusive and the end marks the outer face of the last cell. For example, `−1 to 3` along a and `0 to 1` along b and c give `4 × 1 × 1` cells with the original cell second. The canvas and atom table show the generated atoms, and **Export** writes the same structure. A trajectory frame is copied into the editor when needed. Only confirmed periodic axes expand. The limit is 125 cells and 100,000 atoms.
2. Shift-click or box-select outside atoms, bonds, and boundary endpoints. Keep or hide the entire selection in one action and use Undo to reverse that action.
   A kept atom immediately shows its inferred bonds to visible endpoints. Restore manually hidden bonds separately.
   Resizing a supercell retains outside settings for unique matches with the same source site and spatial position. The status reports how many settings were carried over, moved inside the actual cell, or could not be matched.
3. Choose dashed outlines, full spheres, or translucent spheres for **Outside-cell atom style**.
4. Use the preview markers to identify retained objects.
5. **Wrap to primary cell (display only)** moves the displayed positions of source atoms that crossed a periodic boundary. Bonds and constraint markers follow the display. The periodic image and boundary controls manage virtual images. Confirm whether your analysis or structure export requires an actual coordinate transformation.
6. Turn on **Complete boundary atoms and bonds** in the outside-object controls. It fills the outer faces, edges, and corners of the displayed range. The thresholds also apply to outside atoms drawn by periodic bonds and the bonds that lead to them. Manually kept objects can still be shown. Automatic completion pauses while showing only manually kept objects.
7. Choose **Fractional coordinates** or **Cartesian distance**, enter an optional threshold for each axis, and click **Apply boundary thresholds**. With a single displayed cell, fractional thresholds of `0.1, 0, 0` copy an atom from `(0.1, 0, 0)` to `(1.1, 0, 0)` at the positive a face. A blank or zero threshold matches atoms exactly on the face. Cartesian thresholds use the structure’s length units and the perpendicular distance to the face, including for tilted cells. Enable display wrapping first if source positions have crossed out of the original cell.
8. Toggle **Show surrounding cells** to show or hide neighboring cells in the viewport and image exports. Changing the range preserves relative framing. Toggling neighbors or boundary completion preserves the camera and display mode. The panel reports structure atoms separately from boundary candidates. **Cell outline** sets the original and replica colors and line styles. Clear **Show internal subcell divisions** to draw only the outer outline.

![An asymmetric four-cell supercell and its boundary thresholds](images/129-periodic-range-en.png)

![Independent cell outlines and the internal division toggle](images/133-cell-frame-en.png)

<a name="selection"></a>

### 2.6 Atom table, element groups, Shift selection, and constraints

1. Select **Atom table** beside **Display**. If the sidebar is collapsed, choose **Expand tools** first.
2. Expand an element group to check the whole group or individual rows. The table and viewport share one current selection. A plain click on an atom replaces the selection. Shift-click atoms or toggle checkboxes to adjust it. For rules, expand **Atom sets and property coloring** at the top of the table. See [§3.3](#attributes).
3. Switch between picking and box selection in the viewport toolbar. Hold Shift to add or toggle selection. A picked atom shows Cartesian coordinates and, with a valid cell, fractional coordinates below the canvas. Select **Pick** or **Box select** to exit a geometry preview and resume picking. Dashed cyan rings mark visible copies of the same site that are not selected, such as periodic images or supercell atoms traced to that site. These rings do not increase the selection count. To include the copies in the selection, see step 9.
4. Use **Hide** in the status bar or press Delete on the canvas to hide selected atoms and bonds. They disappear from the canvas and image exports. The atoms remain in structure files.
5. In the **Atom actions** column, use **Delete** to remove an atom from the working copy and subsequent structure exports. The deleted row stays in its original group position. Use **Restore** on a deleted or hidden row to reverse its action.
   Select several rows to use the bulk actions above the table. The buttons show how many checked atoms in the current filter will be affected. Use the **Hidden**, **Deleted**, or **Selected only** filters to find specific rows. In a supercell, filter by lattice index, such as `[1, 0, 0]`.
   Matrix supercells, slabs and termination batches reserve deleted atom IDs for restoration. If an older copy has already reused an ID, the entire restore is blocked without renumbering. Undo the expansion or recover an earlier copy first.
6. Reapply bond detection to regenerate display bonds.
7. To change a constraint, select the atom or group, then open **Edit → Atom constraints**. Use **Single-atom constraints** to set axial mobility. For a trajectory, copy the current frame before editing.
8. In **Batch constraints**, choose **Selected atoms** or **Atom table matches** and check the target count before applying. The table displays the resulting constraint status.
9. Select one atom with a visible copy and use **Select copies of this site**. This includes visible supercell copies and virtual images, including endpoints drawn by periodic bonds. Virtual images are selectable without a supercell. For symmetry, set a tolerance and identify the space group under **Analysis → Space group and standard cell**. Pick an atom or image in the viewport or select one atom row, then use **Select symmetry equivalents** in the atom table. The viewport selects the visible atoms and images in that orbit. The table keeps one row per actual atom.

![Atom-table actions for copies of a site and symmetry equivalents](images/155-atom-site-selection-en.png)

![Symmetry selection highlighting retained periodic images](images/165-boundary-kept-bonds-en.png)

![Atom table beside the viewport with two oxygen atoms selected](images/126-workbench-atom-table-en.png)

![Atom table showing hidden and deleted rows with individual restoration controls](images/131-atom-operations-en.png)

![Atom table, element groups, Shift selection, and constraints, figure 2](images/44-canvas-selection-en.png)

![Single-atom and batch controls under Edit → Atom constraints](images/127-workbench-constraints-en.png)

<a name="edit"></a>

### 2.7 Coordinates, cell matrix, frame copies, and undo

1. Choose Copy current frame, select an atom, enter Cartesian X/Y/Z or fractional a/b/c, then preview and apply.
   When changing one recognized element to another in **Position & Properties → Element, Type and Label**, choose **Preview atom edits** first. For example, changing C to Au removes the carbon mass without guessing a gold mass. Applying keeps the ID, constraints and any new type or label entered in that edit. It clears the old site type, label, charge and velocity, plus forces and magnetic moments for the whole frame. Editing only coordinates or identifying an unresolved X is not a substitution. For LAMMPS data, supply masses separately if the mass table is incomplete. A partial charge column blocks export.
   In **Rigid selection**, select only primary atoms on a working copy. Deselect replicas and bonds. Define a rotation axis by atom numbers A → B, coordinates P → Q or a positive X, Y or Z axis through P. Preview the affected physical atom IDs, displacement or rotation, any fixed-site warnings, and checks for close contacts before applying. Coordinates are transformed as stored; this does not unwrap a group split across periodic boundaries or change constraints. One undo reverts the whole edit.
2. For an XYZ without a cell, add and confirm three lattice vectors before using fractional coordinates or periodic tools.
3. When editing the cell, choose whether to preserve Cartesian or fractional positions. Preview the cell edit or periodic wrapping in the canvas. If the preview fails to render, the edit cannot be applied and the working copy stays unchanged. Canceling restores selected bonds, including image bonds, that still exist and are visible. Applying an edit does not reselect a deleted bond.
   **Preview periodic wrapping** translates atoms by whole lattice vectors along confirmed periodic axes. On a periodic a axis, fractional 1.12 becomes 0.12. Applying updates the working copy and structure exports. The display wrap option affects the viewport.
4. Use **Undo** and **Redo** above the canvas, or press **Ctrl+Z** and **Ctrl+Y** (also **Ctrl+Shift+Z**). Camera gestures, appearance, bond cutoffs, visibility and structure edits share one history. Open **Operation history** to scroll through steps and select one while keeping the canvas in view. Camera drags count as one step and consecutive wheel events are grouped. Ctrl+Z closes a pending preview.
   Point selection, box selection and clearing the selection are undoable. If you clear the selection by mistake, press **Ctrl+Z** to reselect those objects.
   **Operation history** labels steps as **Selection**, **Display**, **Structure**, or **View**. Jumping to a step restores the canvas, atom table, bonds and selection together. You can redo the steps you skipped.

   **A bond is highlighted after Undo.** If the bond was selected when you deleted it, Undo restores both the bond and its selection. Check the two atom IDs, then click empty space in the viewport to see the normal bond color. The highlight does not indicate a second bond or a change to a file on disk.

   **Recover a selection after changing the display.** Under **Display → Periodic images and supercell**, choose **Show surrounding cells** and pick an image visible only in the neighboring cells. Click **Show surrounding cells** again to hide them. The image disappears and is deselected. **Undo** brings back both the image and its selection. **Redo** clears that selection again. The same rule applies when filtering or narrowing the display range hides an atom, image or bond. Manually widening a filter does not reselect objects. Returning to an earlier display step does not bring back measurement points that you cleared or discarded by changing measurement mode.
5. **Restore initial structure** returns the copy and view to their initial state. The reset itself can be undone. The open workbench retains the latest 40 history steps and a separate initial state. Edits affect the working copy only. To write a file, [export the structure](#export).

![Operation history with a selected step and the restore-initial control](images/135-structure-history-en.png)

![Coordinates, cell matrix, frame copies, and undo, figure 1](images/12-coordinate-edit-en.png)

![Coordinates, cell matrix, frame copies, and undo, figure 2](images/13-cell-edit-en.png)

<a name="lammps"></a>

### 2.8 LAMMPS types, units, periodicity, and image flags

1. Open LAMMPS metadata in Edit and verify type-to-element mappings, units, boundaries, and atom IDs.
2. Check whether the dump uses wrapped, unwrapped, or scaled coordinates.
3. Confirm units and image flags before creating a supercell or exporting.
4. Review the format warning for unsupported properties.

![LAMMPS types, units, periodicity, and image flags, figure 1](images/76-lammps-metadata-en.png)

[Screenshot 13](images/13-cell-edit-en.png)

<a name="planes"></a>

### 2.9 Plane and layer views, normals, and coordination polyhedra

1. Set Miller indices and plane position, then select a signed distance range along the normal.
2. Switch to the normal view and sync the atom filter.
3. For coordination, select a center, neighbor elements, and cutoff.
4. Inspect image offsets, the neighbor table, and the polyhedron.
5. These view filters help inspection.
6. Check the actual atom count before exporting geometry.

![Plane and layer views, normals, and coordination polyhedra, figure 1](images/14-planes-en.png)

![Plane and layer views, normals, and coordination polyhedra, figure 2](images/15-coordination-en.png)

<a name="modeling"></a>

### 2.10 Slabs, terminations, vacuum, and matrix supercells

**Check the direction as well as the total.** Under **Edit → Crystal models → Slabs**, vacuum placement follows the c axis of the cut cell. At a window width of about 520 pixels, the selector still shows the full **Above only (+c)** label. Changing languages preserves the choice without applying the preview. In the side profile, check **Lower vacuum** and **Upper vacuum** separately.

![Slabs and Above only in a narrow window, with 12 Å entered for a synthetic structure](images/v256-slab-en.png)

**Entering 0 Å does not force both margins to zero.** It retains the height of the original plane repeats. One repeat can contain several atomic planes. See [three Cu cuts and a hand-checkable one-site cell](ui-round3-surface-reference.md). To shorten an illustration without changing the model, use vacuum compression under **Display → Cell** instead.

[Worked example: vacuum above Cu(111) and constraints in the middle](#model-recipes)

1. Open **Edit → Crystal models → Slabs** on a working copy. In **Cut position**, enter the Miller indices `(h k l)`. The offset moves a plane along the normal over one repeat of the reduced Miller indices.
2. **Suggest a cut between layers** fills the midpoint of the widest gap between projected atom layers. Expand **Candidate terminations** to compare offsets, gap widths, and the elements exposed on each surface. Selecting a candidate marks its plane on the original cell. Edit the offset directly while **Preview cut on original cell** is active to watch it move. The suggestion is geometric. Use the surface compositions to choose the termination you need.
   The side view shows the cut and its neighboring layers on the upper row, and the proposed slab, its two terminations, and vacuum on the lower row. **Lock side-view scale** is on by default for comparing candidates. After **Preview slab**, the lower row uses the generated structure.
3. In **Slab and vacuum**, set the repeat count and total vacuum. Choose **Split equally**, **Above only (+c)**, or **Below only (−c)**. **Preview slab** shows the resulting cell in 3D and reports the two vacuum gaps in the side profile. **Apply edits** updates the working copy for structure export.
4. For a matrix supercell, switch the construction mode, enter three integer rows, and check determinant, volume, atom count, and constraint mapping in the preview.

![Atom-layer candidates and the cut plane on the original cell](images/110-cut-plane-en.png)

![Candidate cut and both surfaces in one side view](images/144-slab-candidate-profile-en.png)

![Resulting slab with vacuum on the upper side](images/112-slab-vacuum-en.png)

![Slabs, terminations, vacuum, and matrix supercells, figure 2](images/31-matrix-supercell-en.png)

<a name="symmetry"></a>

### 2.11 Space groups and cell standardization

1. Open Space group and standard cell and identify symmetry with the chosen tolerance.
2. Verify the international number and symbol.
3. Compare the original, conventional, and primitive cells and lattice transformation.
4. Export the selected cell separately and recompute after changing tolerances.

![Space groups and cell standardization, figure 1](images/27-standard-cell-en.png)

<a name="compare"></a>

### 2.12 Split and overlay comparison

Choose **Compare with original** in **Analysis → Structure and trajectory comparison** or in the **Export** tab. Switch between split and overlay views to review the original structure alongside the working copy. The comparison checks coordinates, elements, and constraints by atom ID and highlights deleted sites and supercell replicas. A matched atom's table row lists all changes affecting it.

![Overlay of the original structure and working copy](images/140-working-copy-compare-en.png)

1. Use the current structure as A. For B, choose another frame, a local file, or a file on the same server. To compare a CP2K input on that server, set B source to **Same server**, enter the server path to `input.inp`, and load it. Companion include, restart or coordinate files must be resolvable from the server folder opened in the workspace. A separately selected local CP2K input is read as self-contained and does not access server companions. This reads and compares geometry; it does not run CP2K.
2. Verify ID or order-based pairing, configure alignment and linking, and select Load comparison. After loading, choose Split or Overlay.
3. When linking by step or physical time, review the matched values and residual and verify time step and atom count.
4. Changing a source, frame, pairing, or alignment clears the previous view and displacement table. Select Load comparison to refresh. Step and time linking update automatically when you change the A frame or time step.

![Split and overlay comparison, figure 1](images/23-comparison-split-en.png)

![Split and overlay comparison, figure 2](images/24-comparison-overlay-en.png)

<a name="structure-changes"></a>

#### Structure changes before export

1. Edit a working copy. For a trajectory, copy the frame you want to edit. Confirm or cancel any pending edit preview, then choose **Structure changes** under **Edit** or **Export**. Opening the report leaves the source file untouched.
2. The cards summarize net changes against the original frame. Click a category such as **Deleted**, **Replicas** or **Constraints** to filter atoms. An atom can change both element and position, so the counts overlap. Replicas are counted separately. Hidden atoms remain in structure exports. Edge images used only for display add no atoms.
3. Expand **Cell and boundaries** to compare origins, vectors, lengths, volumes and periodic axes. PBC uses Y / N / ? for periodic, nonperiodic and unknown. Constraint flags use F for fixed and T for free. A missing side shows —.
4. Search by atom ID or element and sort by distance. Displacement is working copy minus original. RMS and maximum distance use all matched IDs. With matching cells and known periodic boundaries, **Minimum image** removes whole-cell crossings from displacements while both XYZ columns keep their actual Cartesian coordinates. **Compare in 3D** opens the structural comparison.
5. **Export full DAT** saves all atoms including unchanged ones locally. **Export filtered DAT** writes matching rows only. Both headers include the entire copy's statistics and cells. Review the target format's precision and supported properties separately when exporting a structure.

In this example the five-atom SrTiO₃ cell doubles to ten atoms. Deleting ID 1 and hiding ID 2 leaves nine atoms for export, including ID 2.

![Original and edited cells, one deletion and five supercell replicas](images/205-structure-changes-en.png)

<a name="session"></a>

### 2.13 Quick sessions, named sessions, and drafts

1. The workbench opens with defaults. When opened directly from a file, a trajectory starts at its first frame.
2. The header's **Save session** records the current frame, view, selection, and analysis settings. To save your structural edits at the same time, open **Session manager**, select **Include current edited copy**, and save a named or quick session. When you select a saved session, the manager describes its contents. Click **Restore Selected Session** to restore them from local storage.
3. Use **Restore initial structure** in the operation history to revisit the original structure. You can undo that restoration. Saved sessions remain available until you replace or delete them.

During a structural edit preview, the legend above the canvas shows the proposed atom counts. Apply or cancel the preview before saving a quick or named session. When some saved entries are unreadable, intact entries remain available for restoration.
4. Structural editing operates on the frame copy.
5. Export generates a structure file at the chosen destination.

Restoring a session clears unconfirmed single-frame and batch export previews. Preview again using the restored structure, format, frame range and destination. This does not undo confirmed writes.

While an edit recovery point is loading, closing the session manager, choosing a different point or restoring another session cancels the pending recovery. The previous copy will not be applied to the new selection or frame. Click **Recover working copy** again to retry.

![Quick sessions, named sessions, and drafts, figure 1](images/43-session-manager-en.png)

![Saving the camera view and edited copy together](images/137-session-with-draft-en.png)

![Quick sessions, named sessions, and drafts, figure 2](images/21-saved-view-en.png)

<a name="export"></a>

### 2.14 Single frame, batch ranges, precision, and names

To prepare inputs for LAMMPS, VASP or CP2K, see [build from the current structure or trajectory frame](#calculation-input-builders).

[Check contacts, vacuum and species order](#model-checks)

**PDB.** Export uses standard right-handed cell axes. Even with a left-handed source cell, the transformation can rotate and translate a molecule but does not mirror it. Compare distances and handedness rather than individual coordinate columns. If rounding collapses the cell or obscures nearby sites, use ExtXYZ or, where suitable, CIF. When a site has competing alternate-location labels, the reader chooses by occupancy. Supercell copies sharing the retained label stay distinct. Supercells copy only explicit `CONECT` links, matching endpoints by minimum image because the records lack image indices. Cutting a slab removes links across the cut. Bonds inferred for display are not written automatically.

<a name="structure-occupancy"></a>

**Occupancy and coincident sites.** A CIF with explicit unknown occupancy can be viewed as geometry, but not exported as a fully occupied calculation structure. Check the original CIF for occupancies that are unknown or cannot be matched to a site. If the original P1 CIF has coincident sites across periodic boundaries, the workbench warns without moving or merging atoms. Review the sites before calculations. Build an ordered, fully occupied model before generating CP2K inputs, syncing coordinates to a CP2K project, or exporting to formats that require full occupancy. PDB can retain known partial occupancies; for CP2K PDB files, check whether `CHARGE_OCCUP` wrote charge in that column. XYZ and ExtXYZ omit occupancy and write one whole atom per site for geometry review only. You can cancel at the warning for a single frame, a batch or event frames; earlier writes remain in place.

**LAMMPS data** keeps numeric type identifiers. `Masses` and `Atom Type Labels` require complete per-type sections, so check the export review and supply any required masses in the LAMMPS input. If the two printed bounds of an axis coincide, increase the number of decimal places and export again. [LAMMPS data format](https://docs.lammps.org/read_data.html)

1. Check the current-frame export source, atom count, and supercell dimensions. Choose a format, coordinate decimal precision, and destination.
   To replace a single structure file on this computer (desktop app) or in the remote source folder, choose an existing file whose name matches the export format. Check the full path and explicitly select **Replace file**. The replacement includes only the current frame, not other frames or omitted properties. Choose a new name to keep both files. The open remote source, batch exports and multi-file exports do not allow replacement.

   **Restore a local file.** In the desktop app, choose **Export → Current frame → Restore previous local version**. Select the file you replaced, not a backup. Check the full path and click **Restore previous version**. The current version then becomes the one you can restore. Reopen the file if it was already open. To keep the current file and its recovery record intact, use **Compare previous local version** instead. The native dialog shows byte sizes and digests. For verifiable supported files up to 1 MiB it can also show a frame count and first-frame summary. Choose **Save previous version as…** to write a new unencrypted file of the same format only. No per-atom match is inferred when it cannot be verified.

   For a single local structure file, the desktop app keeps one encrypted backup per path (up to 64 MiB) in the local app profile, outside the calculation folder. You need the same system account and app profile. If the backup fails, the app does not replace the file. Restore is unavailable if the file was renamed, deleted, changed externally or replaced by a link. New files, batch or ZIP exports, browser downloads and remote saves do not create this backup.
2. Check whether the cell, periodicity, constraints, forces, charges, and other properties survive.
3. VASP preserves supported selective-dynamics flags.
4. Plain XYZ mainly stores elements and positions.
5. Batch export reads original trajectory frames. Supply start, end, and stride by frame or original step. Use **Export the current frame** for the edited copy.
6. The prefix stru yields names such as stru-1.vasp.
7. Review the names, conflict behavior, and destination before starting.
8. A new local batch that writes no files because it was canceled, skipped every output or failed entirely does not replace an earlier valid audit record.

**Remote batches.** A new plan replaces the previous checkpoint only after its first successful write. Canceling, skipping all files, failing to list a directory or failing the first write preserves the old checkpoint. If none exists, an initial failure can still leave a new plan to resume.

**Resume an interrupted batch.** Resume requires a single supported trajectory of at most 64 MiB with a full-file SHA-256 recorded at opening. The digest, size, modification time, format and column mapping must still match the original record. For older records without a digest, oversized files or inputs with an external structure or supplementary cell, start a new batch. Existing local outputs can still be audited. The checks do not lock the source throughout export. Do not modify it while files are being written.

In the desktop app choose **Audit last local batch** and select its original output folder. The report separates matching, missing, changed, and unverified files. Only a missing output with a verified first-write record can be filled after confirmation, and only if the source and regenerated contents still match. Existing files are never replaced. Older checkpoints and files skipped because of a name conflict do not prove prior contents.

![Single frame, batch ranges, precision, and names, figure 1](images/41-format-review-en.png)

![Single frame, batch ranges, precision, and names, figure 2](images/22-batch-export-en.png)

![Single frame, batch ranges, precision, and names, figure 3](images/51-cp2k-structure-export-en.png)

| Format | Review before exporting |
| --- | --- |
| VASP POSCAR | Cell, species order, Direct/Cartesian mode, and Selective Dynamics axes |
| XYZ/ExtXYZ | Plain XYZ writes an element and three coordinates per row. It does not carry the source column schema, cell or periodic flags into the comment. Event exports add frame and segment numbers and available step and time metadata. Choose ExtXYZ for a cell, periodicity or supported properties and check the export review. |
| CIF | Cell and fractional positions. Expanded symmetry-equivalent atoms can be represented in P1. |
| PDB | CRYST1, serial numbers, and elements. Save constraints in a suitable structure format when needed. |
| LAMMPS data | Box, types, positions, atom style, and units. Check topology and optional columns in the export review. |
| CP2K INC + constraints INP | Include hierarchy, CELL/COORD, and FIXED_ATOMS indices and axes |

<a name="images"></a>

### 2.15 Save PNG, TIFF, SVG or PDF

[Slices and annotations](#illustrate) · [Movies](#movie) · [Figure layout](#figure-layout)

1. Set the camera, background, cell and visible objects. Leave any temporary marking mode that you want to exclude. Open **Export → Image**.
2. Choose a format and scale, or select **Custom pixel dimensions** and enter an exact size such as `2400 × 1800`. Lock the aspect ratio to link the two fields. The dashed outline marks the centered crop. Pan, rotate or zoom to compose the figure.
3. Check the dimensions and select **Save image**. PNG, TIFF and SVG support transparent backgrounds. Choose **Preview vector image** to inspect SVG or PDF before saving. The checkerboard indicates transparency and stays out of the file. PDF uses the current background. The image captures the frame visible when you click Save.

| Goal | Format | Result |
|---|---|---|
| Preserve fine lighting or transparency | PNG or TIFF | Rendered at output resolution with current depth of field and contact shadows. Large images use tiles |
| Edit individual objects | SVG | Circles for atoms, paths for bonds and cell lines, editable gradients and text |
| Place in a manuscript | PDF on desktop | Single page from the vector preview. Each side must be 400 to 5000 px |

All formats have a limit of 8192 px per side and 16 million pixels overall. Vector rendering approximates occlusion, reflection and immersion. It omits per-pixel focus and contact shadows. If the vector file is too large, hide unneeded objects or use PNG. Image export leaves the source structure intact.

![Structure image export settings](images/217-structure-vector-en.png)

![Transparent SVG preview](images/227-vector-preview-en.png)

![Custom dimensions and crop guide](images/142-custom-image-size-en.png)

<a name="substitution"></a>

### 2.16 Substitutional doping

1. Open an ordered structure, or choose **Copy current frame** for a trajectory. Expand **Edit → Substitutional doping**. Choose the host and dopant elements. For **Replace selected sites**, select atoms in the viewport or atom table. The panel shows how many selected atoms belong to the host element.
2. In **Generate variants**, enter the number of sites to replace and the number of configurations to generate. Enable **Use selected sites only** to restrict the search to the selected subset. The number of substitutions is an integer. The review shows the percentages relative to the host sublattice and the whole structure. The same template, site order, parameters, and random seed reproduce the variant order.
3. **Merge symmetry equivalents** is available for cells with three confirmed periodic axes and angstrom coordinates. It uses the symmetry operations of the input cell and checks atom types and fixed directions. For molecules, slabs with nonperiodic axes, and unusually large or ambiguous cells, use site-based generation. You can also choose local structures to exclude. Use single-frame, unrelaxed configurations with the same original cell vectors, periodicity, sites, elements, and substitution count. If fewer variants are available than requested, the highlighted result gives the count and distinguishes an exhaustive check from a limited search that may have missed variants. The replaceable sites must be fully occupied.
4. Click **Generate doping preview**. Drag the variant slider or use the arrow buttons to browse the candidates. Cyan outlines mark only the substitution sites in the visible candidate while preserving the camera orientation. **Apply edits** commits the current variant to the working copy, with undo and redo. Applying another candidate from the same batch continues from the original template. Substitutions preserve coordinates, atom IDs, and fixed axes. Calculated forces and moments are cleared, along with the old type, mass, charge, and velocity of replaced atoms.
5. To keep several variants, use **Export variants ZIP**. Select POSCAR or ExtXYZ, a filename prefix, and the starting number. Watch the packing progress and choose a save location once the ZIP is ready. **Cancel packing** keeps the variants available to retry. The local archive contains the structures and `manifest.tsv`, with the parent-site IDs and applicable export warnings. Use the format that matches your fixed-axis basis. For VASP, check the species order when preparing `POTCAR`.

![Doping preview, highlighted sites, and batch export](images/104-doping-preview-en.png)

In either selection-based mode, changing the selected host sites clears the existing variants. Generate a new preview using the updated selection. When a substituted structure is exported as PDB, the site keeps its residue and atom number, and its previous charge is cleared.

![Background doping ZIP packing and cancellation](images/106-doping-archive-progress-en.png)

<a name="trajectory-analysis"></a>

## 3. Trajectory, local structure and electronic structure results

Open **Analysis** and use **Choose analysis by purpose** to jump to a group. Check the data source in each panel. Tools for the current frame use the working copy while editing. MSD, RDF and trajectory events read the original file. Select **View original trajectory** before tracing paths from an edited copy.

| Question | Group | Tools |
| --- | --- | --- |
| What is the geometry, local coordination or symmetry of this frame? | Inspect the current structure | Planes and layers, coordination analysis, space group and standard cell. For selection criteria, see the [atom table](#attributes). |
| Where did atoms move, how fast did they diffuse, or when did a change occur? | Motion, diffusion and events | Migration paths, MSD and diffusion, trajectory events, LAMMPS per-atom history |
| How are neighbors and hydrogen bonds distributed? What do the electronic results show? | Coordination, hydrogen bonds and electronic structure | RDF, hydrogen bonds, imported electronic results |
| What differs between two frames, structures or cases? | Compare structures and trajectories | Side-by-side, overlay and working-copy comparison |

![Analysis navigator with four groups and source guidance](images/159-analysis-navigation-en.png)

- [3.1 MSD, unwrapping, drift correction, and diffusion](#msd)
- [3.2 RDF, coordination statistics, and presets](#rdf)
- [3.3 Atom sets, property colors, and migration paths](#attributes)
- [3.4 Trajectory events, intervals, and keyframes](#events)
- [3.5 Hydrogen bonds and occupancy](#hydrogen)
- [3.6 Charges, QTAIM, bond orders and weak interactions](#multiwfn)

<a name="msd"></a>

### 3.1 MSD, unwrapping, drift correction, and diffusion

[Check MD equilibration](#equilibration) · [Identify bond events](#bond-events)

**Check atom identity.** Do not mix explicit atom IDs with generated row numbers in an event scan, a migration path for selected atoms or a two-frame displacement comparison. Analyze ranges separately or supply stable IDs. If no frame has IDs, verify the elements and order. Migration paths check the frame used for selection, the start frame and all frames actually read. Use stride 1 to detect brief changes between samples.

**Check run boundaries and sampling first.** In **Analysis → MSD**, neither MSD nor migration paths can cross a known run boundary or a repeated or decreasing source step or timestamp. Narrow the frame range and unwrap each run separately; changing to frame intervals does not remove a boundary. If the source has no clock or run information, check for restarts yourself. MSD also offers **Multiple time origins**, which averages squared displacements from several starting frames at the same time intervals. It requires an evenly sampled trajectory. Use a single reference frame for variable-step trajectories.

**Why are long lags noisier?** Take five equally spaced frames from one run and average over time origins. A lag of one frame gives four pairs (1→2, 2→3, 3→4, 4→5). A lag of four leaves only 1→5. Check how many origins contribute at each lag before fitting. Overlapping pairs share information and are not independent experiments.

Element, atom ID, type, and molecule filters apply together. If an element has no matching atoms, the message identifies it. Adjust the filters and recalculate. Check the actual elements and counts on the chart. The DAT comments record the selection and the composition of each exported group.

The calculation controls show the source, frame range, filters, and length unit. MSD reads the original trajectory. Its chart shows the unwrapping method, drift correction, time basis, and units used for the calculation. Single-frame tools identify the active frame or working copy.

1. Set frame range, stride, time step, atom or element groups, and XYZ combinations in Analysis.
2. If omitted, the UI indicates 1 fs/step.
3. Choose automatic unwrapping for ordinary wrapped coordinates to track motion across boundaries, and choose the appropriate mode for pre-unwrapped data.
4. Set drift removal deliberately and record the reference group.
5. Fit the diffusive interval and check dimension, slope, and fit statistics.
6. Export selected curves, fits, and DAT/SVG.

If MSD, atom paths, RDF, per-atom displacement or LAMMPS atom-property history is waiting for a frame, cancel and restart with the selected range. Shared file reads or computations already in progress may continue.

![MSD, unwrapping, drift correction, and diffusion, figure 1](images/04-msd-en.png)

![MSD, unwrapping, drift correction, and diffusion, figure 2](images/25-msd-fit-en.png)

A manual MSD fit includes both endpoints when they differ from a sample time only by floating-point rounding. The interval still needs at least three samples. This does not establish a physical diffusion coefficient.

<a name="rdf"></a>

### 3.2 RDF, coordination statistics, and presets

Applying the current frame’s radius limit also lowers any cutoff above that limit. Cumulative coordination counts neighbors at distances up to and including the labeled radius. Extra DAT rows give the exact cutoff and maximum radius when these fall outside the bin centers. Histogram entries are blank on those rows. Compare coordination statistics at the exact cutoff.

Equal-width RDF bins include the left edge but exclude the right, except that the last bin includes the maximum radius. RDF, per-atom coordination and coordination-event scans compensate for coordinate roundoff, not a physical tolerance. In a hand-calculable check at a 2.8 Å cutoff, the pairs (0, 2.8) Å and (130, 132.8) Å on the same axis both qualify; a distance of 2.8000000001 Å does not. This is a numerical check, not a measured RDF.

Check the frame range, atom pairs, and length unit beside the calculation button. RDF reads the source structure or trajectory, which also supplies atom-pair suggestions and the radius hint. Use local coordination to inspect neighbors in the current working copy.

1. Choose central and neighbor species, frame range, radial bin width, cutoff, and periodic treatment.
2. Set separate intervals to compare heating and equilibrium.
3. Read g(r), cumulative coordination, and shell statistics with legends and units.
4. Export DAT or SVG and save or reload parameters as a preset.

RDF summarizes the distance distribution for the selected center and neighbor species over the chosen frames. Normalized g(r) uses frames with a defined neighbor density, while cumulative coordination still includes centers with zero neighbors. To inspect each atom’s coordination in one frame, open **Atom table → Atom sets and property coloring**, set **Atomic property** to **Local coordination**, enter a cutoff in the current structure’s length unit, optionally filter neighbor species, and choose **Calculate atomic properties**. Every atom is a center, and periodic images count as neighbors. The histogram and colors can help screen sites. Export the DAT for the current property to retain every coordination center, regardless of filters or color scale.

![RDF, coordination statistics, and presets, figure 1](images/26-rdf-en.png)

<a name="attributes"></a>

### 3.3 Atom sets, property colors, and migration paths

**Select by condition.** Expand **Atom sets and property coloring** at the top of **Atom table**. Applying a rule selects the matches in both the [table and viewport](#selection). Periodic images share one atom row. Physical supercell copies have separate rows. A dashed ring is a hint, not a selection.

1. Enter `Li` under **Select elements**. Editing the element, layer or range leaves the selection unchanged. Choose **Apply selection criteria** to replace the selection with the matches. No matches leave it empty. Use **Clear current selection** to deselect.
2. Under **Atomic property**, choose **Displacement from reference frame** or **Local coordination**. Set the displacement reference frame and coordinate mode, or the coordination cutoff and optional neighbor species, then choose **Calculate atomic properties**. Displacement uses file-unwrapped coordinates when available; automatic handling uses minimum-image displacement where applicable. The coordination cutoff uses the current structure’s length unit and includes periodic neighbors. Calculation updates values and colors but does not select atoms. Drag across the histogram or enter a value range, then choose **Apply selection criteria** to replace the current selection. Displacement and coordination DAT exports keep the full per-atom detail regardless of filters or colors; unavailable displacement values are marked NaN.
3. Give the set a name, choose a save mode and click **Save selection set**. **Keep these atom IDs** saves the current members. **Save filter criteria** reruns the rule on each frame. Changing the selection manually pauses this filtering without editing any saved set or rule. Choose the rule and click **Load selection set** to resume.
4. On the original trajectory, fixed groups and manual colors do not treat explicit file IDs as temporary row numbers. If LAMMPS property history cannot verify a fixed group’s IDs, it clears the ID field. Select the atoms again on a frame with stable IDs.
5. For migration paths, choose the frame range within one run, stride and highlighted atoms. Minimum-image unwrapping still reads every frame. You can cancel a read. Exported path DAT retains the original step numbers.

![Atom sets, property colors, and migration paths, figure 2](images/29-paths-en.png)

For variable-cell trajectories with boundary crossings, save each cell, stable atom IDs and unwrapped positions or image flags. A LAMMPS example is `dump traj all custom 100 traj.lammpstrj id type xu yu zu`. Use `x y z ix iy iz` to write wrapped positions with image flags. Open the dump, use **Return to original trajectory** if editing a copy, and select **Auto unwrap** or **Use unwrapped data from file**. Use **Raw coordinates** when you have confirmed that the positions in the file are continuous. [LAMMPS dump documentation](https://docs.lammps.org/dump.html)

<a name="events"></a>

### 3.4 Trajectory events, intervals, and keyframes

For a CP2K PDB trajectory, select the CP2K time axis to use the times recorded in its frame remarks. The element-filtered coordination mode counts atoms that match the requested element.

1. Set the participating atoms or pairs, reference frame, threshold, and sampling window.
2. Check coordinate provenance and periodic treatment, then read event entry/exit, duration, and peak.
3. Jump to the corresponding frame and export the events or keyframes for review.

**Check periodic axes.** For trajectory events and hydrogen-bond statistics with **Use known periodic boundaries** enabled, the effective periodic axes must match across the frames read. Cell lengths may vary. If the axes change, analyze each range separately or uncheck the option for direct distances. Sparse LAMMPS hydrogen-bond sampling does not force a full frame scan. Use stride 1 to check for brief changes.

Local coordination includes distances at the cutoff. Bond-length and transfer events use ≤ for the near threshold and ≥ for the far threshold. The band between them does not trigger an event. As for RDF, only roundoff is compensated; this is not a physical tolerance.

**Segments and dwell.** Even on a frame axis, trajectory events and solvent shells are split at known run boundaries or when recorded steps or times repeat or decrease. On a frame axis, a missing timestamp is neither zero nor a break by itself. The next known time is checked against the last comparable one. A recorded-time axis requires complete, valid physical times. Dwell counts elapsed time or frame intervals from the first threshold crossing, never across segments. You can restart a canceled analysis. The interface can stop waiting before an underlying file read finishes.

**Solvent-shell exchange and residence** counts neighboring atoms, not molecules, in original frames. Distances must stay at or below the entry radius or at or above the exit radius for the minimum dwell. Between thresholds the old state persists and a pending crossing is interrupted. Confirmed arrivals and departures are grouped by the frame when each crossing began, without pairing individual atoms. Read complete events separately from the censored ends of each segment. Confirm stable row order explicitly if atom IDs are absent. This reports geometric membership, not chemical reactions.

![Trajectory events, intervals, and keyframes, figure 1](images/77-events-en.png)

[Screenshot 29](images/29-paths-en.png)

<a name="hydrogen"></a>

### 3.5 Hydrogen bonds and occupancy

1. Open Hydrogen bonds and set donors, acceptors, distance and D–H···A angle criteria.
2. Verify geometry and boundaries.
3. Use dashed bonds to inspect the current frame.
4. Choose the trajectory range and sampling interval, then export bond and occupancy DAT.
5. Occupancy and means combine samples across runs. The curve breaks at known boundaries. The longest run counts consecutive samples within one segment, not elapsed time. In the per-frame DAT table, `sampled_segment` numbers only segments with samples in the selected range, starting at 1.

While waiting for a segment index or a frame, choose **Cancel Statistics** to stop waiting and retry. Shared reads can continue.

Hydrogen-bond statistics and raw-coordinate paths check for boundaries even between sampled frames. They use a complete LAMMPS segment index when available. Without one, narrow the range if the check would require more than 4,096 additional frames.

![Hydrogen bonds and occupancy, figure 1](images/09-hydrogen-en.png)

<a name="multiwfn"></a>

### 3.6 Charges, QTAIM, bond orders and weak interactions

**Try a built-in example.** Choose **Local → Calculation results → Multiwfn examples**. Open water for charges, critical points, paths and bond orders. Choose a phenol dimer for IGMH or NCI, chlorine trifluoride for CHG, or polyyne for PQR. The five examples open offline. **Save example ZIP** saves the supplied structure and results. Current display edits stay out of that ZIP.

![Five built-in example data sets in the local workspace](images/manual-280-examples-en.png)

![Phenol dimer and a weak-interaction surface](images/manual-280-grid-en.png)

**Use your own results.** Open **Structure Workbench → Analysis → Electronic structure results**. The built-in viewer processes existing results locally. To generate new wavefunction analysis data, use an appropriate external program.

1. Import matching CHG/PQR charges, QTAIM critical points or paths, or bond-order data.
2. Verify atom IDs, coordinate matches, and units before viewing markers, colors, or signed bond orders.
3. Use an RDG or δg CUBE for an isosurface, and a matching sign(λ₂)ρ grid to color it.
4. Inspect the scatter plot and export DAT or PNG.
5. Check the source file and atom mapping again if you switch frames. See [example data and references](../THIRD_PARTY_NOTICES.md#example-data).

![Charges, QTAIM, bond orders and weak interactions, figure 1](images/10-multiwfn-en.png)

![Charges, QTAIM, bond orders and weak interactions, figure 2](images/78-multiwfn-topology-en.png)

<a name="vasp"></a>

## 4. VASP 5.4.4 output and electronic structure

- [4.1 Incremental indexing, run settings, and source audit](#outcar)
- [4.2 Energy, temperature, pressure, forces, moments, and per-step SCF](#vasp-curves)
- [4.3 Linked geometry, atom IDs, and trajectory matching](#vasp-links)
- [4.4 MD interval statistics, energy drift, and presets](#vasp-md)
- [4.5 Run comparison and ENCUT/k-mesh convergence](#vasp-compare)
- [4.6 Bands, DOS/PDOS, projections, gaps, and integration](#electronic)
- [4.7 Band overlays, split views, and Origin columns](#band-compare)
- [4.8 LOCPOT planar potential, vacuum, and work function](#vacuum)

<a name="outcar"></a>

### 4.1 Incremental indexing, run settings, and source audit

Select a run and click **Result checks**. Reopen it after refreshing to see the latest snapshot. The SCF row counts steps with an EDIFF marker and flags steps that reached NELM without one. Relaxation has its own stopping criteria. In the example below, all three recorded steps have SCF convergence markers, only two have position and force tables, and the log has no end marker. Check the missing step, output settings and job status.

![Checking termination, convergence and geometry for one run](images/277-result-review-en.png)

![VASP end markers, SCF evidence and structure coverage](images/195-vasp-review-en.png)

When a concatenated OUTCAR restarts electronic iteration 1 at the same ionic step after an ionic energy, a new segment starts even if the preceding segment lacks `LOOP+`. Inspect forces, pressure, and SCF convergence within the selected segment. Missing values stay separate from earlier results.

1. Open OUTCAR and check indexing, update, and follow controls.
2. Use ionic step for static/relaxation runs and physical time for MD when POTIM and step association are known.
3. Review IBRION, NSW, POTIM, ENCUT, k mesh, and completion in Run settings.
4. Use the source inspector to check provenance.
5. OSZICAR can fill gaps after verification. Noncollinear moments are shown as three components and a magnitude. An electronic iteration sequence cut off by a restart or invalid ionic summary is discarded before the next ionic step. For variable-cell MD, compare `EK` in OSZICAR with `EKIN + EKIN_LAT` in OUTCAR at the same step. In the energy table and DAT, read the lattice term separately as `lattice_kinetic_energy_eV`. If the split is incomplete, inspect the source line before interpreting the ionic value.

![Run segments, curves and sources in VASP analysis](images/249-vasp-en.png)

![Incremental indexing, run settings, and source audit, figure 2](images/33-source-audit-en.png)

![VASP output analysis in English](images/83-vasp-english.png)

<a name="vasp-curves"></a>

### 4.2 Energy, temperature, pressure, forces, moments, and per-step SCF

1. Choose a plot category and units, toggle series in the legend, brush visible ranges, or enter a step ID.
2. Build atom force curves by ID and select components or magnitude.
3. Inspect printed magnetic components by atom.
4. Per-step SCF shows electronic iterations.
5. Select an entry in the force and moment table to locate the atom in the structure.
6. Missing values remain blank.

[Screenshot 05](images/05-vasp-outcar-en.png)

![Energy, temperature, pressure, forces, moments, and per-step SCF, figure 2](images/34-force-history-en.png)

![Energy, temperature, pressure, forces, moments, and per-step SCF, figure 3](images/36-vasp-atom-view-en.png)

![Energy, temperature, pressure, forces, moments, and per-step SCF, figure 4](images/79-vasp-scf-en.png)

<a name="vasp-links"></a>

### 4.3 Linked geometry, atom IDs, and trajectory matching

1. Use View step structure to inspect geometry printed in OUTCAR or open the matched XDATCAR frame.
2. Review step and source evidence and verify uncertain mappings before linking.
3. Jump back to the corresponding output step from the workbench.
4. Matched atom properties can carry force and magnetic moment.

[Screenshot 36](images/36-vasp-atom-view-en.png)

[Screenshot 33](images/33-source-audit-en.png)

<a name="vasp-md"></a>

### 4.4 MD interval statistics, energy drift, and presets

1. Open Interval comparison and drift and set A/B bounds in the current axis units.
2. Review sample counts, temperature fluctuation, and the total-energy drift slope.
3. Compare appropriate intervals for the ensemble and question.
4. Export statistics, fit curves and figures, and save analysis presets.

![MD interval statistics, energy drift, and presets, figure 1](images/35-md-statistics-en.png)

[Screenshot 05](images/05-vasp-outcar-en.png)

<a name="vasp-compare"></a>

### 4.5 Run comparison and ENCUT/k-mesh convergence

1. Supply peer OUTCAR paths or scan a directory.
2. Compare time/step series or static convergence against the selected reference.
3. Confirm complete static records and check controls, especially a changing k mesh in an ENCUT sweep or a changing ENCUT in a k-mesh sweep.
4. Export DAT/SVG after checking energy and force differences and provenance. In **ENCUT × k-mesh convergence**, check POSCAR, KPOINTS and OUTCAR in each folder. The check compares each atom in the initial POSCAR with the POSITION coordinates in a single-step static OUTCAR, in the same atom order. Periodically equivalent positions are accepted within 0.002 Å. Matching cells, species or similar energies alone do not suffice. Missing coordinates, conflicting parameters or atom counts, or unverified SCF convergence for this static step prevent a recommendation. Select at least two cutoff values and two meshes refined component by component. Enter the energy tolerance per atom. Leave force and pressure tolerances blank for display only. A candidate must have a higher setting on each axis, and every combination at or above it up to the reference must meet the tolerances. Use **Export convergence map DAT** to save the checks. Missing, incompatible, and unverified or unconverged cells never produce a recommendation. Use verified, comparable static runs of the same VASP version; no recommendation is made for identified spin–orbit, DFT+U, noncollinear, Hartree–Fock, hybrid-functional or meta-GGA runs. The check is not a complete INCAR or POTCAR audit. Candidates apply only to the sampled grid and tolerances. They do not predict the shortest runtime.

![Run comparison and ENCUT/k-mesh convergence, figure 1](images/40-convergence-en.png)

[Screenshot 32](images/32-cases-en.png)

<a name="electronic"></a>

### 4.6 Bands, DOS/PDOS, projections, gaps, and integration

See [DOS grid and ΔIDOS checks](#vasp-dos-grid-check) for real samples, overlap, separate exports and IDOS comparison.

[Band projections and mass](#mass-fit) · [Elasticity](#elastic) · [Phonons](#phonons) · [COHP](#cohp)

1. Open Bands and DOS from a case.
2. Link EIGENVAL, DOSCAR, KPOINTS, PROCAR, and applicable files.
3. Choose a Fermi, manual, or case-specific reference.
4. Check occupation, spin, band edges and gap before selecting atom/species and orbital projections.
5. Set ranges with the controls or a brush, save multiple DOS regions, and check normalization, units and data sources.
6. Save pairings and settings in an electronic session.

**Check the Fermi reference.** Under **Energy reference**, select the self-consistent calculation file and read its Fermi energy. If the last explicit `E-fermi` or `Fermi energy` record in OUTCAR is malformed, the reader does not substitute an earlier value. Choose a valid file, **Raw energies** or **Custom energy reference**. This check does not establish convergence or change how the DOSCAR reference is read.

**Inspect narrow peaks.** Previews and exported figures sample dense curves in groups, keeping the first, last, high and low points of each group in their original order. Bands do not connect across path breaks. A group may contain other local extrema. Export DAT for the selected energy window to check individual points.

![Band and DOS plot controls](images/255-bands-dos-en.png)

![Bands, DOS/PDOS, projections, gaps, and integration, figure 2](images/37-dos-integrals-en.png)

<a name="band-compare"></a>

### 4.7 Band overlays, split views, and Origin columns

1. Load a comparable case and check the k path and energy reference before choosing Overlay or Split.
2. Pick bands to inspect matching positions and energy differences.
3. Choose curves or projections and export multi-column Origin DAT, SVG, or the offered image format.

![Band overlays, split views, and Origin columns, figure 1](images/38-band-comparison-en.png)

[Screenshot 06](images/06-electronic-en.png)

<a name="vacuum"></a>

### 4.8 LOCPOT planar potential, vacuum, and work function

1. Load LOCPOT and select the normal and energy reference.
2. Review automatically detected plateaus or brush separate regions on both sides. Each manual region must lie entirely in the corresponding half of the largest periodic gap between atom centers. A region on the wrong side or crossing the midpoint is diagnostic only, even if flat. It cannot supply that side’s vacuum level, work function or vacuum reference. The midpoint is a geometric convention, not evidence of zero field.
3. Verify region width, plateau slope, and Fermi reference before reading vacuum potential minus Fermi energy for each side and exporting DAT.

**Check alignment one case at a time.** A missing k-mesh reference in one case does not invalidate a verified LOCPOT vacuum zero in another. Inspect the value and source for each row. Supply the missing case’s own mesh output rather than copying another case’s reference.

![LOCPOT planar potential, vacuum, and work function, figure 1](images/39-work-function-en.png)

<a name="cp2k-analysis"></a>

## 5. CP2K 9.1 logs and scientific analysis

See [velocity interval checks](#cp2k-velocity-interval-check) before pairing MD segments or interpreting suspected gaps.

- [5.1 Custom log names, data sources, and incremental plotting](#cp2k-open)
- [5.2 PDB/XYZ geometry, cells, and independent frame browsing](#cp2k-geometry)
- [5.3 Atom forces, populations, charges, SCF, and source text](#cp2k-atomic)
- [5.4 Restart files, timelines, and run comparison](#cp2k-restarts)
- [5.5 Parameter sweeps and convergence summaries](#cp2k-scan)
- [5.6 CP2K PDOS, bands, and joint aligned plots](#cp2k-electronic)
- [5.7 CUBE isosurfaces and slices](#cube)
- [5.8 NEB paths, vibrations, and IR spectra](#neb-vibration)
- [5.9 Enhanced sampling, COLVAR distributions, and free energy](#metad)

<a name="cp2k-open"></a>

### 5.1 Custom log names, data sources, and incremental plotting

Select **Result checks** to inspect explicit SCF results, optimization stopping conditions and abort markers for the selected run. The app counts SCF messages and force evaluations separately. It retains reported SCF results even when the log stops before the energy appears.

Link a single-segment coordinate trajectory to check coverage from both sides. For example, if two frames match two of four main records, the checks show **Matched trajectory frames 2 / 2** and **Series records with matched coordinates 2 / 4**. That can be expected when coordinates are written every other step. Check run boundaries and source files when steps repeat or the time step, ensemble or output intervals change. Companion files alone cannot confirm normal termination. Verify the model and perform convergence tests separately.

![CP2K result checks. Both records have matching coordinates. One force evaluation has no reported SCF result.](images/199-cp2k-review-en.png)

Before reusing an index, the reader checks the previous content of CP2K logs, OUTCAR, LAMMPS logs, and XDATCAR. For large files it first requests a SHA-256 digest of the old prefix on the server over SSH. If unavailable, it checks blocks over SFTP, which may take longer. Refresh manually after editing earlier records. If XDATCAR reports a replacement, save any working copy before reopening the trajectory.

1. Right-click the actual log and choose CP2K analysis.
2. Verify the case.
3. Switch between available energy, temperature, pressure, or force curves based on run type and PRINT settings.
4. Plot verified MD time or steps.
5. Inspect source coverage, link ancillary files, and read or refresh. When CP2K identifies a unique thermodynamics file, the status shows the linked filename.
6. Brush the range for visible-range or all-column DAT export.

![Custom log names, data sources, and incremental plotting, figure 1](images/45-cp2k-md-en.png)

![Energy against time from a CP2K run](images/251-cp2k-en.png)

In VASP, electronic structure, CP2K and LAMMPS analysis, use **Widen plot** to hide the sidebar. Select **Show sidebar** or press Esc to restore it. In narrow windows scroll below the chart to reach the stacked controls.

![An expanded CP2K chart with the control to restore the sidebar](images/263-wide-plot-en.png)

![CP2K output analysis in English](images/84-cp2k-english.png)

<a name="cp2k-geometry"></a>

### 5.2 PDB/XYZ geometry, cells, and independent frame browsing

1. Select adjacent XYZ/PDB coordinates in Data sources.
2. Choose the format manually for extensionless files.
3. PDB reads the frame's CRYST1 cell. Plain XYZ can inherit the initial cell from the linked run. After editing the linked CP2K input or its included files, choose Refresh to reload the cell. For variable-cell runs, the initial cell is displayed as a reference when the frame has no matched cell.
4. Match records by observed step or time.
5. If a complete matching frame is absent, switch to the independent coordinate sequence and use View this step in the workbench after checking it.

![PDB/XYZ geometry, cells, and independent frame browsing, figure 1](images/63-pdb-link-en.png)

[Screenshot 07](images/07-cp2k-output-en.png)

<a name="cp2k-atomic"></a>

### 5.3 Atom forces, populations, charges, SCF, and source text

1. Read atom data at the current record and inspect available force/population atoms, components, and units.
2. Expand convergence diagnostics for the selected step's SCF iterations and flags.
3. Inspect the raw print block for provenance.
4. Unprinted values are missing.
5. Export rows with their original step IDs.

**Check the whole run.** Case summary and its DAT, job progress and the case timeline match SCF outcomes to `FORCE_EVAL` records within each run. Explicit failure takes priority. Missing matches are counted and leave convergence unverified, but reported energies remain available. For example, `1/1` means the one explicit SCF report shows convergence, not that all force evaluations have a report. A job state or normal exit alone does not prove SCF convergence; check the complete run and matching `FORCE_EVAL` records in CP2K log analysis.

![Atom forces, populations, charges, SCF, and source text, figure 1](images/46-cp2k-atomic-en.png)

![Atom forces, populations, charges, SCF, and source text, figure 2](images/47-cp2k-scf-en.png)

<a name="cp2k-restarts"></a>

### 5.4 Restart files, timelines, and run comparison

1. Open Restarts and case comparison.
2. Read logs, coordinates, energy/cell files, and restart data as separate sources.
3. Inspect coverage, overlaps, missing frames, explicit initial step, and offsets per segment.
4. The last MD log entry may follow the last written coordinate frame.
5. Verify the chosen complete geometry and restart state before exporting the timeline or generating an input.

![Restart files, timelines, and run comparison, figure 1](images/48-cp2k-restart-en.png)

![Restart files, timelines, and run comparison, figure 2](images/49-cp2k-timeline-en.png)

<a name="cp2k-scan"></a>

### 5.5 Parameter sweeps and convergence summaries

1. Open a generated scan manifest in the case directory or load multiple runs from the analysis panel.
2. Confirm the reference, parameter, subfolder, and log associations.
3. Inspect energy, per-atom differences, force differences, and convergence.
4. Keep missing items visible for follow-up and export the convergence DAT.

![Parameter sweeps and convergence summaries, figure 1](images/56-scan-results-en.png)

![Parameter sweeps and convergence summaries, figure 2](images/52-cp2k-scan-builder-en.png)

<a name="cp2k-electronic"></a>

### 5.6 CP2K PDOS, bands, and joint aligned plots

If an appended PDOS file contains a damaged block, the read status reports it. You can still select and plot the usable blocks.

1. Select PDOS files, states and orbitals, broadening, and reference. Both standalone and joint plots sample PDOS at intervals no larger than one quarter of the Gaussian σ, up to 4,001 points per curve. If that limit is exceeded, narrow the energy window or increase σ (eV).
2. Read and redraw before exporting.
3. Load bands and PDOS for a joint view, verify energy references, offsets, and k path, then export DAT with aligned energies. Selecting or typing a different band source invalidates the previous plot and export but keeps the PDOS file list. Read the new bands and confirm again that they come from the same calculation as the PDOS.
4. If an interrupted spin-polarized band sweep has a k-point set missing one spin channel, the status reports the skipped set. Remaining complete sets are available for plotting.

![CP2K PDOS, bands, and joint aligned plots, figure 1](images/50-cp2k-pdos-en.png)

![CP2K PDOS, bands, and joint aligned plots, figure 2](images/60-joint-bands-en.png)

<a name="cube"></a>

### 5.7 CUBE isosurfaces and slices

1. Open a CUBE volume or link it as an analysis source.
2. Verify origin, grid vectors, cell, and coordinate units.
3. Set isovalue, positive and negative surfaces, opacity, and slice direction and offset.
4. Read the color scale and spatial values.
5. Slice DAT includes real-space coordinates.

CP2K may fill an entire 13-character column with a negative value. Open the original file without inserting spaces. To compare two grid spacings, use the Cartesian coordinates in the exported slices to match points on the same plane. Matching grid indices alone can select different positions.

![CUBE isosurfaces and slices, figure 1](images/58-cube-en.png)

<a name="neb-vibration"></a>

### 5.8 NEB paths, vibrations, and IR spectra

1. Open the NEB profile and review iterations, replicas, and matched coordinates.
2. Inspect forward and reverse barriers and select an image to generate a vibration input.
3. In vibration analysis, select a frequency, mode, or IR curve and animate displacement.
4. Export signed frequencies and available printed intensities.

Changing either the Molden or frequency log path clears the plot and animation and disables DAT/PNG export until you read again. Switching log segments recalculates the modes and imaginary frequencies; confirm the IR settings again. The app combines files only if exactly one segment has a complete frequency list of the same length as Molden’s, with each pair differing by at most 0.08 cm⁻¹. Otherwise it prefers valid Molden data. If one file is empty, a warning identifies the single usable source. No usable data means no plot. The DAT identifies the sources used and, for a log, its 1-based `log_segment`.

![NEB paths, vibrations, and IR spectra, figure 1](images/57-neb-en.png)

![NEB paths, vibrations, and IR spectra, figure 2](images/59-vibrations-en.png)

<a name="metad"></a>

### 5.9 Enhanced sampling, COLVAR distributions, and free energy

1. Link COLVAR or native CP2K MetaD data and check CV, time, and energy units. After changing COLVAR files, layout, number of CVs, or input time units, select **Read COLVAR** to regenerate the plot and enable export.
2. Choose columns and intervals for time traces and 2D distributions.
3. For a free-energy estimate, set method and range, review split-half diagnostics and coverage, then export DAT.
4. For well-tempered metadynamics, enter the system temperature `T` and bias temperature increment `ΔT`. Both free-energy curves use `-V × (T + ΔT)/ΔT` and are shifted to their respective minima. `bias_eV` in the DAT records the original summed bias `V`. Recompute estimates made with older versions if you need the corrected energy scale. [Barducci et al., Eq. (6)](https://arxiv.org/pdf/0803.3861)

![Enhanced sampling, COLVAR distributions, and free energy, figure 1](images/61-colvar-en.png)

![Enhanced sampling, COLVAR distributions, and free energy, figure 2](images/62-metad-en.png)

<a name="cp2k-input"></a>

## 6. CP2K inputs, structures, and projects

- [6.1 Import geometry and constraints from INP/INC](#cp2k-import)
- [6.2 Export CP2K cell, coordinates, and fixed-atom fragments](#cp2k-export)
- [6.3 Build CP2K inputs and configure printing](#builder)
- [6.4 Project editor, parameter tree, source, and structure sync](#project)
- [6.5 Preflight, error navigation, and version checks](#check)
- [6.6 Export INP or project ZIP and generate convergence sweeps](#package)

<a name="cp2k-import"></a>

### 6.1 Import geometry and constraints from INP/INC

1. Right-click INP/INC and open the CP2K structure workbench.
2. Check whether coordinates are inline, included, or external.
3. Verify CELL, units, SCALED, and axes and atom lists in FIXED_ATOMS.
4. If the file is a settings fragment, link the actual geometry.
5. The project editor's Structure sync also shows the sources.

![Opening a CP2K input from the remote file menu](images/291-input-commands-en.png)

![Import geometry and constraints from INP/INC, figure 2](images/53-project-sync-en.png)

<a name="cp2k-export"></a>

### 6.2 Export CP2K cell, coordinates, and fixed-atom fragments

1. Confirm the editing changes and select **CP2K structure fragments** under **Export → Export current frame**.
2. Choose Cartesian (Å) or fractional coordinates (`SCALED TRUE`). Fractional export requires a valid cell. If you omit the cell from the fragment, use the same cell in the main input. You can name all files with a shared prefix.
3. Include `.inc` under `&SUBSYS`. If selected, include `-fixed.inp` under `&MOTION / &CONSTRAINT`. The fixed-atom indices follow the exported atom order.
4. The optional `-kind.inc` maps coordinate labels to elements. Merge these KIND definitions into `&SUBSYS` and supply basis sets, potentials and other method parameters.
   Even without the mapping file, one KIND label cannot denote different elements, regardless of case. For example, if a PDB alpha carbon and a calcium ion are both named `CA`, change the carbon label to `C_alpha` under **Element, Type and Label**, then rerun preflight and export. Verify each label’s `ELEMENT` in the main input.
5. Select **Export** and review the files before writing them to a local or remote folder. Use **Generate CP2K input** for a complete input.

![CP2K structure fragment options and file review](images/150-cp2k-export-options-en.png)

[Screenshot 41](images/41-format-review-en.png)

<a name="builder"></a>

### 6.3 Build CP2K inputs and configure printing

See also the [shared calculation input workflow](#calculation-input-builders) and the [velocity interval check](#cp2k-velocity-interval-check).

**Compare with the original before export**

1. Open an input or restart containing a structure. Select **Export → Calculation input → Generate CP2K input**, adjust settings and click **Compare inputs** next to the preview. For a structure from another format, use **Choose local input** to load UTF-8 text up to 8 MiB. Comparison leaves both files untouched.
2. Filter by **Changed**, **Reset**, **Removed** or **Added**, or search for a keyword, section or value. Select a row to locate the source on both sides. Use the line number boxes to jump. **Reset** covers scalar keywords with documented CP2K 9.1 defaults in retained sections. Deleting a whole section does not imply a reset.
3. Imported inputs with includes or variables use the expanded source. Supply a fully expanded file for a separate local comparison. KIND sections match by label. Repeated sections and coordinates match by order. Check the cell when atoms move in the list or fractional coordinates become Cartesian. The viewer falls back to text when parsing fails or the input exceeds 2 million characters, 30,000 lines or 65,536 characters on a line. Use a text editor above 200,000 lines.

![Filtering CP2K changes and locating both source lines](images/193-cp2k-diff-en.png)

**When rebuilding from an existing input**, check external pressure, cell constraints, fixed angles, and force and displacement thresholds in Calculation settings. For MD, review each output switch and interval. Separate controls appear when the main log and trajectory differ for forces or stress. For pressure tensors, unsupported units, or print options that could not be imported, follow the prompt or preserve the original text in the project editor.

Set **KIND-specific potential file** under the relevant KIND. Leave it blank to use the global file. Check `POTENTIAL_FILE_NAME` in the preview, then verify the entry on the target system under **Preflight and scans**. Exporting a new input leaves the source unchanged.

![KIND-specific potential file and input preview](images/189-cp2k-kind-source-en.png)

1. Use Generate CP2K input from the workbench and review the linked structure, elements and constraints.
2. Choose the required run type, such as static, optimization, cell optimization, MD, or vibration.
3. Set the project, cell, basis/potentials, functional, charge/spin, grids, SCF, boundaries and dispersion in their cards.
4. Check ensemble, temperature, time step, and length for MD.
5. Choose PRINT_LEVEL and trajectory, energy, force or restart print intervals suited to downstream analysis.
6. Expand **Parameter value guide** in Electronic structure or Calculation settings. Hover or focus a control to see what it changes, its units, and trial values. For an existing input, open the project editor's parameter tree to see the same help and the CP2K 9.1 defaults.
7. For grid convergence, first test different CUTOFF values at REL_CUTOFF 60 Ry, then test REL_CUTOFF with CUTOFF fixed. Check forces and stress as well as energy when optimizing. Validate final settings on your own system. [CP2K grid convergence tutorial](https://manual.cp2k.org/trunk/methods/dft/cutoff.html)
8. Under Electronic structure, review suggested CUTOFF and REL_CUTOFF values for each KIND. The standard MOLOPT/GTH grid starts at 350 / 50 Ry. Compact valence shells, transition metals, semicore electrons, and larger basis sets use more conservative values. Select **Use suggested starting values** to fill the form. For unmatched custom combinations, enter values appropriate for your basis set and potential.
9. Check the periodic directions, Poisson solver, and remaining box length on nonperiodic axes under System. Three-dimensional cell optimization supports constraining cell components, keeping cell angles, and setting the pressure tolerance. For MD, choose isotropic `NPT_I` or flexible-cell `NPT_F`.
10. Choose independent intervals for positions, cells, forces, stress, thermodynamics, and restart records under Output. Blank intervals follow the shared setting. Restart intervals start at 20 and 100 steps. The variable-cell preset aligns position and cell intervals. To print bands, enter a label and three fractional reciprocal coordinates on each line and use blank lines to split disconnected paths. Charge and real-space output controls include populations, electron density CUBE, electrostatic potential CUBE, and grid stride.
11. Under Calculation settings, choose a fresh run, an MD continuation, or manual restart inheritance. Read the `.restart` file to review atom order, coordinates, cell, velocities, and counters. A `.wfn` supplies the electronic guess. Check compatibility with the calculation and target computer.
12. Choose PBE0 or HSE06 in Electronic structure and review **Hybrid functionals and ADMM**. The presets cover CP2K 9.1 Gamma-point single points for molecules and 3D periodic systems. For periodic PBE0, check the cutoff radius and `t_c_g.dat`. HSE06 uses a fixed screening parameter of 0.11 bohr⁻¹.
13. For a closed-shell single point, optionally enable ADMM. Set the auxiliary library and choose an AUX_FIT basis for each KIND. Suggestions for common elements come from the CP2K 9.1 data files. Use preflight to verify what is available on the target computer.

![HSE06 and ADMM settings](images/185-cp2k-hybrid-en.png)

![CP2K parameter value guide](images/152-cp2k-numeric-guide-en.png)

![Suggested grid starting values by element, basis, and potential](images/177-cp2k-grid-starting-values-en.png)

Check the boundary conditions in **System**. Open **Electronic structure**, **Run settings** or **Output** as needed for the task. Confirm the written keywords in the preview. The next image shows an earlier navigation layout.

![CP2K input builder shortcuts and preview](images/269-cp2k-builder-en.png)

![Build CP2K inputs and configure printing, figure 2](images/80-builder-controls-en.png)

<a name="project"></a>

### 6.4 Project editor, parameter tree, source, and structure sync

1. Open Edit CP2K input from Files.
2. Search the parameter tree for sections or keywords, read the help and stage edits.
3. Edit comments and advanced directives in Source and switch include files from the project tree.
4. Use Structure sync to stage the workbench cell, coordinates, and groups after reviewing a diff.
5. Undo staged edits and review individual project files.
6. In **Fragment library → Whole-project templates**, give the input a name and save it with its readable relative files. Choose **Reuse local CP2K template** from the generator’s System tab. Select coordinates, cell, and fixed axes as needed, and enter a new project name if desired. Review the file-by-file diff and export a copy. When replacing a structure with a different atom count or order, rebuild fixed-atom indices and inspect any remaining indexed references.

[Screenshot 53](images/53-project-sync-en.png)

![Project editor, parameter tree, source, and structure sync, figure 2](images/54-project-source-en.png)

Check the status beside the title. **Source unchanged** means there are no staged changes. With **Unstaged edits**, stage the source edits in the working copy first. When it reads **Changes staged**, review the differences, run preflight and save the project ZIP. Staging leaves the original files intact.

![CP2K parameter tree, source, staging and review](images/271-cp2k-project-en.png)

<a name="check"></a>

### 6.5 Preflight, error navigation, and version checks

1. Review the generated text, required fields and includes.
2. For a local check, choose Local WSL, enter the Linux working directory and the CP2K program name or path, and select Check current input. Set the CP2K data directory if the input needs basis sets or potentials stored there.
3. Select a diagnostic to locate its source line.
4. Confirm the keywords, paths and data files available in CP2K 9.1 and verify settings even after a successful preflight.
5. Expand each atomic kind under **KIND library verification**. Review the file and line for orbital bases, ADMM auxiliary bases, and pseudopotentials. The check follows the configured basis files in input order and recognizes aliases. The GTH entry supplies its valence electron count. A basis label with `qN` is checked against the pseudopotential.
6. Review the working directory and CP2K data directory if a file is missing. If a readable file lacks an entry, check its element and exact name. The library report and syntax result are displayed separately. Rerun preflight after changing the input or target environment.
7. For hybrid inputs, preflight also shows whether the CP2K executable reports Libint support. When build flags are absent from the output, its status is unknown.

![Basis set and pseudopotential checks by KIND](images/183-cp2k-kind-library-en.png)

![Preflight, error navigation, and version checks, figure 1](images/55-project-preflight-en.png)

When the WSL check cannot enter the directory or find CP2K, correct that field and run the check again. Once CP2K starts, syntax errors and file coverage appear in its preflight result.

![WSL preflight shows the working directory error](images/89-wsl-preflight-en.png)

[Screenshot 54](images/54-project-source-en.png)

<a name="package"></a>

### 6.6 Export INP or project ZIP and generate convergence sweeps

1. Save a standalone INP or use project ZIP to keep project files and relative includes together.
2. Choose a parameter and values for a convergence sweep and inspect the subcases and manifest before exporting the scan ZIP.
3. After running the jobs, reopen the manifest to summarize the logs.
4. Open **Project export** in the generator to preview the entry INP and review dependencies. Attach the files you want to include. The input references `method.inc`, `structure.inc`, and optional `constraints.inc`. The `manifest.json` lists packed files and external dependencies. Run CP2K from the extracted project folder and supply the external files recorded in the manifest.

![CP2K project export and dependency review](images/179-cp2k-project-export-en.png)

[Screenshot 52](images/52-cp2k-scan-builder-en.png)

[Screenshot 56](images/56-scan-results-en.png)

<a name="export-help"></a>

## 7. Exports, help, and maintenance

- [7.1 Plot interaction, DAT, and graphics](#origin)
- [7.2 Context help and common faults](#help)
- [7.3 Exit, desktop, and synchronized versions](#desktop)

<a name="origin"></a>

### 7.1 Plot interaction, DAT, and graphics

1. Hover to inspect values, use the legend to select curves, and drag horizontally inside a supported plot to select a range.
2. Verify range, filters, normalization and units before exporting.
3. Import DAT in Origin as tab-separated data.
4. Assign the documented time, step, energy, distance, or k path to X and curve values to Y.
5. Supported plots can export SVG/PDF, and the structure canvas exports PNG/TIFF.

[Screenshot 06](images/06-electronic-en.png)

[Screenshot 04](images/04-msd-en.png)

[Screenshot 45](images/45-cp2k-md-en.png)

<a name="plot-studio"></a>

#### Plot studio, overlays and reusable styles

[Error bars and plot packages](#plot-package) · [Panels and structure insets](#figure-layout)

Already have a numeric DAT, CSV, TSV or TXT file? In **Local**, choose files or a case folder. Set the file's opening mode to **Plot studio** and click **Open**. The first column supplies X in ascending or descending order. Only the first Y column is checked initially. Check units before selecting additional columns. No server connection is required.

![Setting the opening mode of a local CSV file to Plot studio](images/209-local-table-en.png)

1. Choose **Plot studio** beside the main VASP, CP2K or LAMMPS plot, or **Case summary → Overlay curves**. For MSD, RDF, VASP SCF, MD drift, run comparison and vacuum profiles, expand the figure export controls. LAMMPS atom-property history provides the button in its result footer. Specialized band and DOS plots keep their own export controls.
2. **Axes and ticks.** Choose the series and visible range in the analysis first. The studio works on a snapshot. Fill any combination of X and Y minimum, maximum and positive tick interval. Leave a field blank for automatic scaling. **Auto range and ticks** clears all limits. If labels overlap, increase the interval, decrease the font size or widen the canvas.
3. **Font, line width and legend.** Set the typeface, size, stroke width and legend placement. In **Curves and overlays**, toggle individual curves, choose colors, edit names and add dashes or markers. Edit the title, axis labels and footnote. Check the preview for abbreviated text. Missing values and run breaks interrupt the line. Dense series keep the first, last and extreme samples in each pixel column. Use DAT from the analysis for the full numeric data.
4. **Add a numeric table.** Confirm that the axes and units match. Choose a local DAT, CSV, TSV or TXT file of up to 12 MiB with X first and 1–24 Y columns. Tabs, commas or whitespace, one header, `#` or `%` comments and Fortran D exponents are supported. Use `NaN` for missing values. Values retain their units and the table remains local. Restore auto range if the imported trace lies outside the current axes. **Remove** affects the overlay only.
5. **Plot styles.** Enter a name, save it and apply it to another plot. Reuse a name to update a style. Up to 40 styles are stored locally. Colors, dashes and markers follow curve order. Axis limits and ticks are optional. Styles exclude source data, paths and titles. Reset clears current imports while keeping saved styles.
6. **Save plot.** Each side can be 400–5000 px with a total of up to 16 megapixels. **Size and background** offers transparency. Choose SVG, desktop PDF or PNG, then a new local filename to avoid overwriting earlier work.

![Plot studio with axes, line widths, fonts and export formats](images/273-plot-studio-en.png)

![Three silicon energy traces with tick intervals, legend placement and markers](images/203-plot-studio-en.png)

<a name="help"></a>

### 7.2 Context help and common faults

1. [Find tools in Features](#features-240). Hover or focus a heading with Tab to read its help. Move away or press Esc to dismiss it.
2. If a command is unavailable, check the required file or selection.
3. Save useful results before rereading truncated or replaced logs.
4. For frame-match warnings, verify complete frames, step IDs, and related files.
5. For SSH failures, check VPN, credentials or passphrase, diagnostics, and connection history.

[Screenshot 21](images/21-saved-view-en.png)

[View the Settings page](images/247-preferences-en.png)

<a name="desktop"></a>

### 7.3 Exit, desktop, and synchronized versions

1. Launching the desktop app again with the same user profile brings back the main window, even when minimized or hidden in the tray. If the first launch is still in progress, wait for that window. You can still open and minimize separate workbench windows.
2. For a new desktop session, exit fully and wait for the app to stop before reopening it. If it is in the tray, choose **Quit** there. Different profiles can still compete for the same local port.
3. Save edits and allow transfers to finish before upgrading.
4. [Check for updates in About](#updates-240). A guide on the main branch may describe features newer than your installed build.
5. On the desktop, use the local running-version check in **About** to compare available desktop, page and backend evidence and check a standard desktop shortcut. Missing or mismatching evidence is shown as such. The local release marker is not proof of online publication, and the copied diagnostic omits local paths.

[See backup and export controls](images/247-preferences-en.png)

[Screenshot 03](images/03-workbench-en.png)

<a name="lammps-analysis"></a>

## 8. LAMMPS logs and linked structures

See [principal pressure checks](#lammps-pressure-check) for tensor completeness, source lines and a separate DAT.

- [8.1 Open and plot a transcript](#lammps-log)
- [8.2 Open a matching trajectory frame](#lammps-frame)
- [8.3 Export for Origin](#lammps-origin)
- [8.4 Map renamed dump columns](#lammps-mapping)
- [8.5 Use recorded time for MSD](#lammps-time)
- [8.6 Plot and export per-atom property histories](#lammps-history)
- [8.7 Group by LAMMPS type or molecule](#lammps-groups)

<a name="lammps-log"></a>

### 8.1 Open and plot a transcript

Valid thermo rows remain available after a parallel warning or a first record containing `*****`. When mapping custom columns, repeated or decreasing steps and decreasing times start a new segment. Check the selected run and its dump association for each segment before exporting DAT or using log times for MSD.

1. In Files, open `log.lammps` or right-click any file containing LAMMPS thermodynamic output and choose **LAMMPS analysis**. A scheduler transcript such as `production.stdout` works through the same menu. Analysis runs locally and uses the active connection to read the file.
2. Use **Run segment** to switch between equilibration, production, minimization, and restart logs. The summary shows the output style, unit system, and extensive normalization. Block reads support single-line tables, multi-line records and compact YAML in logs larger than 64 MiB. Individual lines can reach 4 MiB. Available memory still limits record counts, column counts and DAT exports.
3. Choose an X axis and a quantity to plot. Use simulation time when the MD output contains a verified `Time` column. Use step or record index with logs that omit time. Minimization uses iteration steps. Curves are available for the columns recorded by the calculation.
4. Click a plotted point or enter a record number. Expand **View source** for the corresponding lines, or **Read diagnostics** for missing values, warnings, and unfinished records. Use **Refresh log** to read completed records while a job writes to the file. Reopening or refreshing a growing log retains the selected record, column settings and trajectory link when the previous content can be verified. If the file was replaced or shortened, or older settings lack a verification hash, confirm column roles and units and link the trajectory again. **Cancel read** stops a refresh in progress.
5. Use **Column roles and units** to confirm missing metadata or identify renamed step and time columns. Column names with spaces can be restored from the echoed `thermo_modify colname` command. If the header remains ambiguous, compare the numbered columns with the raw header and assign their roles. Verified dump matches use the printing precision of the original time values, including trailing decimal zeros. Check units and normalization before comparing segments.

6. **Refresh log** verifies existing content before parsing newly completed lines. Verification may still read the previous content. Use **Full reread** to rebuild the index from the start after edits. Large logs load and verify source lines on demand. Display sampling preserves extrema and breaks. Point selection and DAT export use the full records.
7. **Result checks** shows errors, termination, minimization stops, step resets and changes to units or columns. If a run fails before writing a thermo table, look up the lines under **Errors outside tables**. The preceding segment retains its end marker. With a linked dump, check the selected record’s match. Sparse thermo output alone cannot establish whether trajectory frames are missing.

![LAMMPS result checks, refresh and full reread](images/197-lammps-log-en.png)

A column assigned the time role uses the selected run segment’s time unit in plots and DAT exports. For example, LAMMPS `real` uses fs and `metal` uses ps. The values stay in the units recorded by the simulation.

![LAMMPS run selector, plot, structure matching and export](images/253-lammps-en.png)

<a name="lammps-frame"></a>

### 8.2 Open a matching trajectory frame

1. Choose **Link dump or data** and enter a filename from the remote directory or an absolute path. Select the actual format for custom filenames. Use a native text `dump atom/custom` trajectory or a `data` reference structure.
2. Choose the trajectory segment belonging to the log segment. Check step and time ranges after restarts. If the dump contains `ITEM: TIME` and omits the unit style, confirm it with **Confirm trajectory unit style**. A match checks step uniqueness, available units, and time at the known printed precision. Bindings are saved per log segment. Use **Refresh trajectory** to index a new snapshot of the linked dump.
3. Click **Open matched frame**. When thermo sampled a step with no complete frame, a notice appears. **Open nearby step**, where available, displays the actual step it will open. For a static `data` file, use **Open reference structure**.
4. In the workbench, choose **View LAMMPS log for this frame** to find the frame's unique record in the linked run. Select an atom and expand **Edit → Atoms** to inspect the available velocity, charge, force, and molecule ID. These fields come from `vx/vy/vz`, `q`, `fx/fy/fz`, and `mol` when present in the dump.

![Matched dump frame with atom properties](images/91-lammps-frame-en.png)

<a name="lammps-origin"></a>

### 8.3 Export for Origin

Select **Plotted columns** or **All columns in segment**, then click **Export .dat** and choose a local file. DAT uses tabs and includes unit style, column units, and segment information in comments. The first two columns are the record index and source line. Missing values are represented as `NaN`. Import using tab delimiters in Origin and choose time, step, or record index as X.

<a name="lammps-mapping"></a>

### 8.4 Map renamed dump columns

1. If coordinate names were changed, opening the trajectory offers a column mapping. Available trajectories can also be mapped through **Map dump columns** in log analysis or **Edit → LAMMPS metadata** in the workbench.
2. Select Cartesian or fractional coordinates and choose wrapped or unwrapped based on the dump command. Assign the three coordinate columns and the available atom ID, type, and element fields. Select all three image flag columns when they are available. Applying the map reindexes the file. A malformed frame leaves a diagnostic and preserves the previously validated frames.

![Column mapping for a renamed dump](images/92-lammps-column-mapping-en.png)

<a name="lammps-time"></a>

### 8.5 Use recorded time for MSD

1. Open **Analysis → Mean squared displacement (MSD)** and select frames from one trajectory segment. The default uses `ITEM: TIME` first, followed by uniquely verified thermo time. To select the latter directly, choose **Use verified log time**. A step repeated within the same log segment cannot supply a verified time, even if only one record has `Time`. This also applies to per-atom property histories. When the dump omits its unit style, confirm **Trajectory time unit style**.
2. For files that omit time, enter the actual fs/step after confirming the timestep is constant. Use single-origin MSD with variable timesteps. Multi-origin averaging requires equally spaced frames.
3. The plot, diffusion fit, and DAT include the time source and unit. Physical time is converted to fs. Reduced LJ time uses τ.

![LAMMPS MSD calculated with recorded time](images/93-lammps-msd-time-en.png)

<a name="lammps-history"></a>

### 8.6 Plot and export per-atom property histories

1. Open a native text `dump atom/custom` trajectory and choose **Structure workbench → Analysis → LAMMPS per-atom property history**. In **Property column**, select a recorded field such as `fx`, `vx`, `q`, `mass`, or `c_local[1]`. Choose **Force magnitude** or **Speed** when the file contains all three components. If the header changed after a restart, visit a frame with the new header to make its columns available.
2. **By atom** plots one curve per file ID. Select atoms in the viewport or atom table and click **Use selected atoms**, or load a saved atom group. **Selected atom group** combines the same IDs into one statistic. **By type** and **By molecule** use the `type`, `typelabel`, or nonzero `mol` value in each frame. Click **Use groups from this frame** or enter the IDs or case-sensitive type labels. A calculation can have up to 24 curves.
3. Use **Use current trajectory segment**, then set the range and stride. **Dump time or step** uses increasing `ITEM: TIME` with known units when available, followed by simulation steps or frame numbers if steps repeat. **Verified log time** requires a linked LAMMPS log segment and a unique record for each sampled frame. Both time axes show elapsed time from the first sampled frame.
4. Choose mean, RMS, minimum, or maximum for group curves. A unit label for a custom column leaves its numeric values in the original dump scale. Missing values, absent atoms, or missing explicit IDs leave gaps. ID-based curves skip samples with a detected change in type or element. A reused ID with the same type and element can be indistinguishable in the dump.

![Property history form with columns, groups, and frame range](images/98-lammps-atom-property-settings-en.png)

5. Click **Calculate property curves**. Toggle curves in the legend and click the plot to inspect a frame's values and valid member counts. **Export property DAT** saves the active curves locally with original frame, step, and X columns. Each curve has a value, `n_valid`, and `n_members`. `NaN` denotes a missing value. Import with tab delimiters in Origin and assign elapsed time, step, or frame as X.

![Per-atom property curves, coverage, and DAT export](images/96-lammps-atom-property-chart-en.png)

<a name="lammps-groups"></a>

### 8.7 Group by LAMMPS type or molecule

- **MSD.** Choose **By type** or **By molecule** under grouping. Combine these with **Type filter** and **Molecule ID filter** as needed. Molecule curves average the squared displacements of the member atoms. Select a range with stable assignments when an atom changes type or molecule during the trajectory.
- **RDF and coordination.** Set **Group by** to **By type** and enter pairs such as `1/2, 1/1` or click **Use current types**. The type on the left is the center and the type on the right is the neighbor. Labels are case-sensitive. The recorded `type` takes precedence over `typelabel` when both are present. Export RDF and coordination as separate DAT files. These statistics use geometry and the configured periodic boundaries, so types assigned to the same chemical element can be distinguished.

![RDF calculated with LAMMPS type pairs](images/99-lammps-type-rdf-en.png)

<a name="workflows"></a>

## 9. Cases, verified transfers and job checks

[9.1 Find a tool and resolve remote edits](#remote-review) · [9.2 Resume a transfer or compare two folders](#verified-transfer) · [9.3 Trace a plotted point and review a restart](#timeline) · [9.4 Plan a batch and test convergence](#batch) · [9.5 Check job progress and receive notifications](#workflow-jobs)

<a name="remote-review"></a>

### 9.1 Find a tool and resolve remote edits

1. Press **Ctrl+K** outside the editor or terminal. Search for the page or task, then check the server and path in the destination. Inside Files, **Ctrl+F** puts the cursor in the file filter. Click a column heading again to reverse its sort order.
2. In Files, read **File system used / total** for the current path. Several folders may share one file system. The capacity figure cannot tell you the size of a selected folder or your personal quota.

![Quick access while browsing the synthetic remote file system](images/v230-quick-files-en.png)

1. Use **Edit** for a remote text file. Choose the matching VASP, CP2K, LAMMPS or shell syntax. Jump with **Ctrl+G**, find with **Ctrl+F** and review the draft against the opened version before saving.
2. If another writer changed the file, compare the new remote revision to your draft. Resolve each conflicting part, then apply the choices to the draft. Review the entire result. **Ctrl+S** writes the reviewed text to the server. A second change can require a new comparison.

![Compare changed CP2K parameters before saving](images/v230-editor-diff-en.png)

![Select which revision to use for a conflicting parameter](images/v230-editor-conflict-en.png)

<a name="verified-transfer"></a>

### 9.2 Resume a transfer or compare two folders

1. In **Transfers → Active**, find the source, destination and partial progress. Regular downloads and desktop uploads from disk of at least 8 MiB support verified resume. Use **Pause** to keep a checkpoint.
2. After a disconnect or restart, reconnect and choose **Resume**. Allow time for SHA-256 reads of the source and partial copy, especially over SFTP-only connections. If verification fails, check whether the file was still being written. A new destination conflict may produce a numbered copy. Check the final path.
3. Use cancel or discard only if you no longer want that partial copy. Completed files remain in place.

![Paused transfer and the controls for the partial copy](images/v230-transfer-en.png)

1. Choose **Files → Two panes**. Set a local or remote folder on the left and a remote folder on the right. Check both root paths. Enable recursion only when you need subfolders. Linked navigation follows the same relative path.
2. Start with name, size and time. Use hash comparison or text diff to resolve uncertain rows. Select individual arrows for the intended direction and review every proposed overwrite. A copy keeps its source. Extra files on either side remain.
3. Confirm the preview to write the targets. Stopping keeps completed items. Refresh and compare again if the files changed or the one-use preview expired after ten minutes. Each side can list 20,000 entries. Review up to 2,000 at a time. Links and invalid target names are blocked.

![Compare rows by relative path and choose a direction](images/v230-sync-en.png)

![Review copies and replacements before writing](images/v230-sync-review-en.png)

<a name="timeline"></a>

### 9.3 Trace a plotted point and review a restart

1. Open **Case timeline** from the case folder, job details or an analyzer. Refresh the file list. Select the output and its run segment. Verify what input, structure, submission, restart and export events actually exist.
2. Hover for values and select a point. Expand the source and original record. Verify the step, time unit, segment and value. A repeated step after a restart may refer to several records. Use a linked structure only when its frame is matched.
3. Check the input differences, termination text, last complete record and restart candidates. For CP2K, compare the output stride with those of coordinates and restart files. Choose a restart supported by all the required files. The last printed step alone is insufficient.
4. Reopening a bookmark checks the file version and record evidence. If the target has changed, refresh and locate it again. Export names and references stay on this PC. The timeline by itself never launches a restart.

![Run selection, curve and record evidence in the case timeline](images/v230-timeline-en.png)

<a name="batch"></a>

### 9.4 Plan a batch and test convergence

1. Start from a working structure, selected dopants, slab terminations or the CP2K input generator. Select candidates and supply a VASP ENCUT or CP2K grid series. Keep the other settings fixed. The plan supports up to 128 directories.
2. Review file differences, task count, cores per task and wall time. Save a local ZIP to inspect the generated inputs and `mathpc-batch.json`. Supply licensed POTCAR files in element order or the referenced CP2K basis sets and potentials separately.
3. Creating remote directories writes files on the selected server. Submitting the jobs requires a separate review. Verify the script, partition, paths and upper bound on concurrent resources before confirming. **VASP duplicate check** compares SHA-256 digests for INCAR, POSCAR, KPOINTS, POTCAR, declared inputs, prerequisite outputs and recognized restart files. It does not compare scripts, environments or previous job outcomes. An explicitly supplied prior directory is read-only and is not added to the submission. A warning applies only to the inputs that were hashed and verified; missing or unverified dependencies are not evidence that a run is unique. No job is skipped or started automatically.

![Review the input series, directory names and resources](images/v230-batch-plan-en.png)

1. Open **Batch results** beside the manifest. Refresh after results arrive. Group by structural variant, choose a tolerance in meV/atom and inspect ΔE against the reference. Check actual cutoffs printed by the solver. In CP2K, use PRINT_LEVEL MEDIUM or higher when grid evidence is needed.
2. Expand excluded points. Missing, conflicting or indistinguishable cutoffs cannot support a recommendation. Use comparable static results. Check force and stress evidence separately before adopting a setting for relaxation. Save DAT with the comparisons and exclusions.

**Unconfirmed submission.** In **Batch results**, choose **Refresh results** and check the latest receipt. An older dialog cannot clear the local duplicate guard during submission or after the record changes. If the request has ended but the job ID remains unconfirmed, check live and past jobs. Only if the scheduler never accepted the job should you use **Submission unconfirmed…** to clear that attempt. Clearing the guard neither cancels nor resubmits a job. Select and confirm again to resubmit. This local check cannot prevent duplicate submissions across devices.

![Verified cutoff points and the energy tolerance](images/v230-batch-results-en.png)

<a name="workflow-jobs"></a>

### 9.5 Check job progress and receive notifications

The older **Jobs → Calculation workflow** entry is hidden. It can no longer create or submit dependency workflows. For existing jobs, refresh Slurm/PBS in **Jobs** and open job details to check the working directory and raw scheduler output. **Overview → Watched jobs** shows watched items and the last verification time. For file handoffs, open the matching server folder in **Files** and verify inputs and required products. Check and run your own scripts for cross-directory copies or restarts. Scheduler state, disappearance from the queue or an output file alone does not prove convergence.

Under **Settings → Reminders & background checks**, enable Windows notifications for watched Slurm or PBS jobs if needed. This option starts off. Enable background checks for minimized operation. A verified state change triggers a notification; disappearance from the queue alone cannot establish the result. If a submission receipt is uncertain, follow [Batch results](#batch) to check the queue and history before deciding whether to retry.

[Back to contents](#contents)

<a name="figures"></a>

## 10. Structural changes and publication figures

[10.1 Choose an analysis and inspect a density difference](#analysis-route) · [10.2 Track order and local strain](#local-strain) · [10.3 Locate a change in a periodic network](#bond-events) · [10.4 Choose an MD averaging interval](#equilibration) · [10.5 Slice a view and anchor annotations](#illustrate) · [10.6 Make a trajectory or rotation movie](#movie) · [10.7 Add uncertainty and reopen the plot](#plot-package) · [10.8 Compose panels and link a structure inset](#figure-layout)

<a name="analysis-route"></a>

### 10.1 Choose an analysis and inspect a density difference

**Choose an analysis by purpose.** With focus on a category button, use `←` or `→` to switch categories and `Home` or `End` to go to the first or last one.

| Category | Groups and examples |
| --- | --- |
| Structure | **Planes and coordination** for spacings and neighbors; **Symmetry and diffraction** for space groups or powder XRD; **Local order and networks** for clusters, rings and local changes. |
| Trajectory | **Motion and diffusion** for paths or MSD; **Events and properties** for local geometry, solvent shells, atom properties and structure evolution. |
| Interactions | **Coordination and hydrogen bonds** for RDF and hydrogen bonds; **Electronic structure and spectra** for electronic results, bonding, phonons or density differences. |
| Compare | Align two structures by frame or time before comparing them. |

![Two groups for a synthetic trajectory and the Scan structure evolution shortcut](images/v256-motion-en.png)

**Keyboard navigation in a narrow window.** Open RDF or powder XRD with `Ctrl+K`. The drawer opens before focus moves to **Back to analysis**. Press `Tab` to enter the form, `Enter` on the back button to return to the catalog, or `Esc` to close the drawer and return to the structure view. Restoring a session does not force focus onto the back button.

**Return to the same category.** Open the shared network panel from **Trajectory → Scan structure evolution**. Even after saving and restoring the session, the back button returns to **Trajectory**. If an older session lacks a category or records an incompatible one, the panel uses its default category.

1. In the structure workbench, open **Analysis**. Choose **Structure** for a snapshot, **Trajectory** for changes over time, **Interactions** for fields or bonds, or **Compare** for two structures. Return to the list to switch tasks. For a compact window, collapse the view controls or use the task list instead of scrolling through every form.
2. Open CHGCAR, CHG or CUBE, or choose **Interactions → Charge density difference**. Assign the complete system to A. For a two-fragment example choose A − B − C and load both fragments in the same positions they have in A. Use A − B to compare a pair.
3. Check the field, units, origin, grid and cell before calculating. The first total [CHGCAR density grid](https://vasp.at/wiki/CHGCAR) is used. For CUBE, check that the scalar represents electron density and confirm its units. Review electron counts, potentials and charge states separately.
4. Use matching positive and negative isovalues. Positive Δρ here means electron accumulation. Inspect the planar average along the plane normal and the integral. Export DAT, a plot or a difference CUBE. The limits are 24 million grid points and 64 MiB for the exported CUBE. Reduce the input grid consistently if necessary.

![The selected fields, sign convention and planar density profile](images/v230-charge-en.png)

<a name="local-strain"></a>

### 10.2 Track order and local strain

1. Open **Analysis → Structure → Local order and strain**. Set the neighbor cutoff and inspect a known reference frame. Check FCC, HCP, BCC and icosahedral labels together with Q₄ and Q₆. If many sites are unclassified, review the cutoff. Distances use the structure length unit shown in the interface; compared frames must use the same length unit and periodic axes.
2. Choose a reference frame and scan range. Match by stable atom IDs when available. Without IDs, match by row only after confirming the atom count, elements and ordering. A local deformation fit needs at least three noncoplanar reference-neighbor vectors; sites without a reliable fit remain missing. Review restart or run boundaries, including repeated or decreasing steps and reset times, as separate runs. Do not interpret adjacent samples across a run break as continuous change.
3. Color by local order, strain or D²min and inspect flagged sites. Strain is dimensionless; D²min is a squared nonaffine displacement residual, in the square of the length unit. Export the per-atom and per-frame DAT tables and check valid-site counts, source steps and run breaks. Missing values do not mean zero change. Check temperature, cutoff and sampling interval before interpreting a possible phase change.

![Local environment labels and strain relative to a reference frame](images/v230-local-order-en.png)

<a name="bond-events"></a>

### 10.3 Locate a change in a periodic network

1. Choose **Structure networks and evolution**. Use the visible cutoff settings or enter a common distance. Select a component or ring to highlight its atoms. The rank of independent periodic translations distinguishes finite molecules, chains, sheets and three-dimensional frameworks. A geometric contact alone cannot establish bond order.
2. Hiding an atom or drawing extra images changes the view. The calculation uses the underlying periodic structure. Compare the component list and shortest-path rings before changing cutoffs.

![Periodic components, ring sizes and selected sites](images/v230-network-en.png)

1. Choose **Scan structure evolution**. Set the frame interval, stride and required consecutive samples. Verify IDs or row order. Select OUTCAR, a CP2K output or .ener file, or a LAMMPS log and confirm the run segment and step mapping.
2. Scrub a curve or select an event to return to the corresponding frame. Missing log matches remain blank. Lifetimes run from first presence to first absence. Intervals truncated at the sampling boundaries are excluded from the mean. Contacts with a self-image or multiple images count only in instantaneous statistics.
3. Export the frame, population, site, bond or event DAT table as needed. Record the stride and persistence with the result.

![Structural events aligned with thermodynamic records](images/v230-evolution-en.png)

<a name="equilibration"></a>

### 10.4 Choose an MD averaging interval

1. Open **MD equilibration checks** from a structure scan or the VASP, CP2K or LAMMPS analyzer. Choose one run and a quantity such as temperature, energy or volume.
2. Inspect the rolling mean, drift, block standard error and autocorrelation. Compare several quantities before accepting a suggested starting point. Return to the source record or frame to check for a restart or event.
3. A short, irregular or drifting series may have no candidate. Inspect the missing samples and obtain more data before reporting a mean. Effective sample counts are estimates.

![Sampling interval, drift and correlated data checks](images/v230-equilibration-en.png)

<a name="illustrate"></a>

### 10.5 Slice a view and anchor annotations

1. Under **Display → Slice and inspect**, choose a Miller plane or Cartesian normal. Retain one side or a slab between two planes. Change the offset while watching the surface. The test uses each displayed atom center, including each periodic image. A bond remains when both ends are inside.
2. For exact Cartesian limits, choose **Coordinate range**, select **Z**, enter lower and upper bounds such as **1** and **5 Å**, then enable the slice. The endpoints are included; atoms outside are hidden and the cell wire stops at the boundaries. The origin is the Cartesian coordinate zero, not the cell origin.
3. Enable **Show planes** to style the section guides. Choose the **Section outline style** (solid, dashed or dotted) and set **Section outline width (px)**. To replace the theme colors, check **Custom section color** and choose a **Section color**. This color is used for both the line and the face. Set **Section fill opacity (%)** to 0 for an outline without a fill. Save the workbench session if you want to reuse the settings.
4. Turn the slice off to recover the original view. The original coordinates, cell and structure exports remain complete. For an exported slab with new coordinates use the [slab builder](#planes).

![Cut through a periodic view without deleting atoms](images/v230-slice-en.png)

1. Open **Figure annotations**. Add a label, arrow, dashed line, angle arc, scale bar or magnified inset. Pin it to the frame for a fixed caption, or attach it to an identifiable site so it moves with the structure. Rotate once to check the anchor.
2. Use orthographic projection for quantitative scale bars. A perspective scale depends on depth. Preview the [image export](#images) at the intended size and save a session if you want to edit the annotations later.

![Inspect labels and atom anchors before saving the image](images/v230-annotation-en.png)

<a name="movie"></a>

### 10.6 Make a trajectory or rotation movie

1. Choose **Export → Movie**. Select camera rotation, trajectory playback or both. Set the frame range, stride, camera motion, zoom, frame rate and size. Verify atom identity before playing a file without stable IDs.
2. Preview the first and last frame. Confirm the time label against the original trajectory. Output frame rate controls the playback speed. Use the physical simulation step when labeling elapsed time.
3. Save WebM for video or APNG for a transparent animation. Choose a new local filename and test playback in the intended viewer. Rendering uses a separate scene.

![Preview camera motion, frame labels and output settings](images/v230-movie-en.png)

<a name="plot-package"></a>

### 10.7 Add uncertainty and reopen the plot

1. In [Plot studio](#plot-studio), select the target series and open **Error bars**. Assign X or Y uncertainties, lower and upper bounds, or independent replicate columns with matching X values. Check whether columns contain widths or absolute bounds.
2. Sample SD describes variation across replicates. SEM describes uncertainty of the mean under independence. Check the error source after renaming or removing a column. A new column with the same name does not reassign an existing error series.
3. Choose **Plot package ZIP**. Review all checked series, including points outside the visible axis limits. The `.mathpc.zip` contains values, errors, styles, SVG and checksums. Open the original package from Local to verify it and redraw. Editing or repacking its contents can invalidate it.

![Bind uncertainties to the selected series](images/v230-plot-errors-en.png)

<a name="figure-layout"></a>

### 10.8 Compose panels and link a structure inset

1. Open **Figure layout** from Plot studio or structure image export. Add up to six panels. Reorder them and align the titles, labels and legends. Link axis ranges only for comparable quantities and units.
2. Select a plotted sample to read its matched VASP, CP2K or LAMMPS frame. When no matching coordinates exist, choose a manual snapshot and label it. A phase crossing links to a nearby calculated structure.
3. Drag the inset or use **Avoid curves** after rearranging the panels. Save a local draft to continue in another window. Reopen the sources before requesting new frames from a restored draft.
4. Export PNG, SVG or PDF. Curves in SVG and PDF remain vector paths. The structure inset is embedded as a PNG, so check its resolution at final print size.

![Selected panel, title, inset and shared layout controls](images/v230-layout-en.png)

[Back to contents](#contents)

<a name="vasp-project"></a>

## 11. VASP inputs, pressure and electronic structure

[11.1 Export a VASP project from the working copy](#vasp-files) · [11.2 Compare static enthalpy and fit an equation of state](#phase-pressure) · [11.3 Read VASPKIT tables or compute bands and DOS](#bands-native) · [11.4 Inspect a reciprocal path](#kpath) · [11.5 Check projections and a directional effective mass](#mass-fit)

<a name="vasp-files"></a>

### 11.1 Export a VASP project from the working copy

For the shared entry path, version and build checks, see [calculation input builders](#calculation-input-builders).

1. In **Structure workbench → Export → Calculation input → Generate VASP inputs**, check the current frame, cell and atom count. Review deletions in [Structure changes](#structure-changes). Hiding a site for illustration leaves it in POSCAR.
2. Choose static SCF, atomic relaxation, variable cell with pressure, NVT, NVE, DOS, non-self-consistent bands or Γ phonons. Check ENCUT, the k mesh or path, electronic tolerance, spin and output settings after switching tasks. Some settings are shared across tasks.
3. Compare the generated species order with [POTCAR](https://www.vasp.at/wiki/POTCAR), selective dynamics flags and the site order in MAGMOM. Verify any manual tags in the preview. For a restart, check the prerequisite files and calculation settings yourself.
4. Save the ZIP locally. It contains INCAR, KPOINTS, POSCAR, POTCAR.spec and a checklist. Provide the licensed potentials yourself, in order. For a non-self-consistent run, check that the matching CHGCAR is available. Uploading and submitting are separate actions.

![Task, k mesh and preview for the current structure](images/v230-vasp-project-en.png)

![Potential order and site checks before export](images/v230-vasp-pot-en.png)

<a name="phase-pressure"></a>

### 11.2 Compare static enthalpy and fit an equation of state

1. Choose **Case summary → High-pressure phase stability**. Select static or relaxed cases of the same composition or paste rows in the order phase, pressure, volume, energy. For whole-cell values add the atom count in column five. Keep the blank pressure column when pasting E–V data as tab-separated rows.
2. Choose per-atom or per-cell units. Confirm whether each pressure is an external target, a calculated value or a manual override. Check the energy convention and [PSTRESS](https://www.vasp.at/wiki/PSTRESS). Do not add PV twice.

![Inspect pressure sources and normalization before comparing phases](images/v230-phase-table-en.png)

1. For pressure samples compare H–P, ΔH and volume. To fit an E–V series, choose third-order Birch–Murnaghan and examine residuals and sampled volumes. With energy in eV, pressure in GPa and volume in Å³ the workbench evaluates `H = E + P × V / 160.2176634` on a consistent basis.
2. Change the reference phase to inspect a crossing in the shared pressure range. Check for a third phase with lower enthalpy. Select the crossing to inspect the nearest computed cases and their structures. Refine the sampling and check dynamical stability before drawing a conclusion. Save the fit or comparison as DAT.

![Fit results, their common pressure range and a candidate crossing](images/v230-phase-eos-en.png)

<a name="bands-native"></a>

### 11.3 Read VASPKIT tables or compute bands and DOS

1. Use **Local → Choose case folder → Materials analysis → Electrons and elasticity**. Choose **Read results** for existing [VASPKIT tables](https://vaspkit.com/tutorials.html). Open BAND, reformatted bands or PBAND with matching KLABELS and DOS files. Check the energy zero before applying any shift.

![Projected bands with a linked DOS and energy reference](images/v230-vk-en.png)

1. For raw VASP data use **Calculate**. Choose EIGENVAL and KPOINTS, check the Fermi reference, then add matching PROCAR and POSCAR for site and orbital weights. Validate spin, electron count, point order and band count. Inspect the reported sampled gap, VBM and CBM. A plotted path leaves unsampled regions of reciprocal space.
2. For DOSCAR, select the projected sites and energy window. For a Gaussian DOS, use a weighted k mesh and vary the broadening to check sensitivity. Zero-weight path points do not enter the mesh integral. Export selected series or integrals as DAT.

![Built-in electronic analysis and sampled edges](images/v230-electronic-en.png)

<a name="kpath"></a>

### 11.4 Inspect a reciprocal path

1. Choose **Brillouin zone, paths and inputs**. Select the cell and KPATH.in or enter fractional waypoints in the reciprocal basis. Check each segment and label against the actual primitive basis and atomic symmetry. A lattice-metric example needs review.
2. Rotate the first Brillouin zone and select a segment. Save the diagram as SVG or save the path bundle with optional SCF and band templates. Supply the potentials and check the mesh and convergence settings before execution.

![Reciprocal lattice, selected segment and path export](images/v230-brillouin-en.png)

<a name="mass-fit"></a>

### 11.5 Check projections and a directional effective mass

1. Open PROCAR, EIGENVAL or DOSCAR in [VASP electronic structure](#electronic). Group by element, site range and orbital, then compare two groups. Select a point on the band plot to read the DOS at the same energy. Selecting an energy in DOS shows intersections with the displayed bands.

![Compare projection weights on the plotted bands](images/v230-projected-bands-en.png)

1. Open **Band edges and directional mass**. Start at VBM, CBM or a selected point. Supply a matching cell and line-mode KPOINTS. Select the band, spin, path direction and nearby samples within one continuous segment.
2. Compare curvature, fit residuals and the mass in units of the electron mass. Change the window and check the stability of the result. Inspect crossings and degeneracies visually. Treat the result as a directional estimate. Export the fit DAT to retain the points and residuals.

![Selected band, fit window and residuals](images/v230-effective-mass-en.png)

[Back to contents](#contents)

<a name="elastic"></a>

## 12. Elastic tensors and directional response

[12.1 Verify the tensor before using it](#elastic-source) · [12.2 Compare averages and plane sections](#elastic-plane) · [12.3 Read the 3D surface and test refinement](#elastic-space)

<a name="elastic-source"></a>

### 12.1 Verify the tensor before using it

1. Try the [synthetic elastic example](examples/README.md). Open the `docs/examples/elastic` folder under **Local**, then `ELASTIC_TENSOR.in`. Alternatively, choose **VASP analysis → Elastic properties** or **Materials analysis → Electrons and elasticity → Calculate → Elastic tensor and directional moduli**.
2. Select an OUTCAR run and a complete block, or load or paste six matrix rows. Distinguish the [rigid-ion tensor, ionic correction and total tensor](https://www.vasp.at/wiki/Phonons_from_finite_differences). A correction term alone cannot give the relaxed-ion response. If the last block is incomplete, inspect its message before explicitly selecting an earlier one.
3. Confirm GPa or kbar and the printed shear order. The example is in GPa with **XX YY ZZ YZ XZ XY**. Match both rows and columns. The solver uses engineering shear strain. A stiffness matrix and a compliance matrix have different units.
4. Read the stability message before interpreting the moduli. Excess asymmetry above 1% of the largest absolute entry, a negative Kelvin eigenvalue or a near-singular response can block the calculation. Recheck units, ordering and convergence. This check applies to three-dimensional bulk material at zero initial stress. Slabs with vacuum, 2D sheets and finite-pressure stability need separate treatment.

<a name="elastic-plane"></a>

### 12.2 Compare averages and plane sections

1. Read the Voigt, Reuss and Hill values for K, G, E and ν. Hill averages the Voigt and Reuss bulk and shear estimates. Compare the universal anisotropy index with the directional behavior.
2. Choose **Plane sections**, a property and an angle. Compare XY, XZ and YZ. Use Cartesian n for loading and a perpendicular m for a specific transverse response. Crystallographic indices may require conversion in a nonorthogonal cell.
3. Export the summary or angular table as DAT. Use the header to distinguish GPa, TPa⁻¹ and dimensionless ratios.

![Plane curves and the polycrystalline estimates](images/v230-elastic-en.png)

<a name="elastic-space"></a>

### 12.3 Read the 3D surface and test refinement

1. For a valid positive-definite tensor choose **3D response**. Start with E, then inspect linear compressibility β, shear modulus G and Poisson’s ratio ν. Rotate the surface and select a visible point. To inspect the back, rotate that side into view.
2. For the example set **n = (1, 0, 0)**. Expect E ≈ **147.9661 GPa**, β ≈ **3.150057 TPa⁻¹** and a transverse G range of **50–65 GPa**. Inspect the m reported for each minimum and maximum. G and ν can reach their limits at different m. Copy n and m to the inputs to check a particular orientation.
3. Read the color scale for signs. For mixed signs, the unit sphere keeps positive and negative values distinguishable. Compare **866 → 3,458 → 9,602** directions. The changes between grids describe sampled extrema. They cannot certify a global extremum or bound the numerical error.
4. Save the surface PNG and the DAT for sampled directions. Include the input block, units, n, the chosen transverse rule and the sampling level when reporting a value.

![The synthetic matrix with n along X and 3,458 directions](images/v230-elastic-space-en.png)

[Back to contents](#contents)

<a name="phonons"></a>

## 13. Phonon modes, branch tracking and thermal properties

[13.1 Open a spectrum and animate one mode](#phonon-source) · [13.2 Find which sites and directions move](#phonon-participation) · [13.3 Track one branch and review ambiguous matches](#phonon-trace) · [13.4 Generate displacements and compute harmonic results](#harmonic) · [13.5 Compare thermal data and fit QHA](#qha)

<a name="phonon-source"></a>

### 13.1 Open a spectrum and animate one mode

**Check the source before changing views.** The phonon panel separates file selection from the views. Use `←`, `→`, `Home` or `End` to move focus among available views, then press `Enter` to switch. Choosing the active view again does not reset it. For example, inspecting another point and clicking **Trace branch** again does not use that point as a new trace origin.

[Export a mode as GIF or WebM](#xrd-modes)

**Changing files before a thermal calculation.** Once you select or load a file manually, a late folder listing adds choices without replacing yours. To switch from `band.yaml` to `mesh.yaml`, load the new file successfully before opening **Thermal & compute**. This separate dialog uses the most recently loaded primary file, then the loaded DOS file, falling back to the initial source. Typing a filename or failing to load it does not switch sources. The direct preview of a built-in result does not offer this shortcut.

1. Open the [sample folder](examples/README.md) `docs/examples/phonons` in Local, then open `band.yaml`. For your own data, choose a [Phonopy output](https://phonopy.github.io/phonopy/output-files.html) or the vibration analysis in VASP. Check the q count, branches, units and source cell.
2. Use `band.yaml` for a path, `mesh.yaml` for a sampled grid and `qpoints.yaml` for a list. A vibrational OUTCAR covers Γ of the cell used. Frequency-only data still allow a spectrum and a check for negative frequencies. A clean sampled path cannot rule out instabilities away from that path.
3. Pick a point and mode. Check any flagged negative frequencies with the chosen threshold. Inspect the eigenvectors and match the primitive cell, site order and masses. If only frequencies are present, obtain a file containing eigenvectors to enable motion.

![Selected q point, signed frequency and displacement preview](images/v230-phonon-en.png)

1. Pause the animation and change phase, amplitude, arrows and repeat counts. For a fractional q, choose cell repeats compatible with its components to see the phase continue across the boundary. An imaginary mode illustrates a displacement pattern. Its playback speed and amplitude have no physical time or temperature interpretation.
2. Switch to **Vibrational DOS** for `total_dos.dat` or `projected_dos.dat`. A click on the DOS finds a nearby sampled frequency when modes are available. Multiple modes may share that frequency. Export mode frequencies, flagged points, vectors or DOS from the DAT selector.

![The DOS and the nearest sampled mode](images/v230-phonon-dos-en.png)

<a name="phonon-participation"></a>

### 13.2 Find which sites and directions move

1. Select **Participation**. Compare **Squared displacement** with eigenvector power. For mass-weighted [Phonopy eigenvectors](https://phonopy.github.io/phonopy/formulation.html), squared motion uses the squared magnitude divided by the atomic mass. The reader distinguishes VASP tables that already include a mass correction.
2. Read the contributions by site, element or Cartesian component. Select a row to locate a site. The structure must match the cell and ordering before markers can be applied. Changing playback amplitude does not affect the weights.
3. With normalized site weights w and N input sites, `IPR = Σw²`, `effective sites = 1/IPR` and `PR = 1/(N × IPR)`. Equal weight on all sites gives PR = 1. One active site gives PR = 1/N. Compare results on the same cell and weighting convention.
4. For nearly degenerate modes at one q, inspect the grouped contribution. The grouped subspace is more informative when individual eigenvectors can rotate within it. Playback and the spectrum-wide export still refer to individual modes. Save the selected contribution table separately.

![Site weights, directions, effective count and participation ratio](images/v230-participation-en.png)

<a name="phonon-trace"></a>

### 13.3 Track one branch and review ambiguous matches

1. Open `band.follow.yaml` in the sample folder. Select **q 25** and a mode, then choose **Trace branch**. Inspect the range **q 18–34**. A path with eigenvectors is required. An isolated q list, a grid or a Γ-only file has no continuous branch to follow.
2. From the seed the tracker looks in both directions for the largest squared normalized complex overlap at the next q. It stops at a segment boundary or repeated distance. A mode number can change between points. Following the same index can miss a crossing.
3. Change the group to element **He** or enter selected sites. Recompute and switch between frequency, overlap, overall PR and X/Y/Z contributions. The group share uses the whole input cell as denominator. Select a point or move the slider to inspect that mode and its motion.

![One continuous segment and the currently inspected q point](images/v230-phonon-branch-en.png)

1. Check the lowest overlap and **Next flag**. The defaults flag a near-degeneracy within 0.0001 THz, a squared overlap below 0.7 or a lead over the runner-up of 0.1 or less. Also inspect reverse matches and the sum of overlaps. Warnings propagate away from the seed.
2. Try another seed near an ambiguous crossing and review the nearly degenerate group. Changing a threshold changes the review flags. It cannot guarantee a unique eigenvector. Export **Branch and review flags** to retain the seed, frequencies, weights, best and alternate matches and the flags along the path.

<a name="harmonic"></a>

### 13.4 Generate displacements and compute harmonic results

1. In **Materials analysis → Phonons and thermal → Calculate**, select the reference POSCAR and the displacement task. Set supercell dimensions and displacement magnitude. Step through the preview, confirming site order and the actual displacement. Preview magnification is only for visibility.
2. Save the displacement bundle locally. Run consistent static force calculations separately with your authorized software and potentials. Keep the corresponding displacement IDs and directories. The generator does not supply POTCAR or start a calculation on a cluster.

![Review each displaced atom before saving the local bundle](images/v230-harmonic-displacements-en.png)

1. Collect forces using `phonopy_disp.yaml` and matched `vasprun.xml` files. Alternatively, load type-1 `FORCE_SETS` or text `FORCE_CONSTANTS` with matching structural information. Inspect residual forces and dimensional checks before continuing.
2. For a dispersion choose a path and samples per segment. For example, enter `Γ 0 0 0; X 1/2 0 0` when that path fits the basis. Select a branch and choose **Motion and participation**. A complete primitive-cell BORN dataset supports a directional correction at Γ only.
3. For DOS and thermodynamics, use a converged q mesh or load a compatible `mesh.yaml`. Check weights, mesh offsets, negative modes and the excluded low-frequency interval. Review the DOS and heat capacity before saving the data bundle.

![Dispersion computed from a matched force set](images/v230-harmonic-result-en.png)

<a name="qha"></a>

### 13.5 Compare thermal data and fit QHA

1. Read `thermal_properties.yaml` or a supported QHA table. Choose a quantity, basis and unit. Move the temperature slider and check the actual sampled temperature. Compare runs only after matching the reference cell and normalization.

![Free energy at the nearest sampled temperature](images/v230-thermal-en.png)

1. For a local quasi-harmonic fit, place `e-v.dat` beside at least five indexed structure and thermal pairs such as `POSCAR-1` and `thermal_properties.yaml-1`. Match compositions, cell normalization, volumes and temperature grids.
2. Choose pressure and compare the Vinet and third-order Birch–Murnaghan fits. Check that the minimum stays inside the sampled volume range. If a valid minimum is missing, expand the volume grid or reduce the requested range. Review the fitted volumes before interpreting derivatives. The linked snapshot is an input structure near the fitted volume.

![QHA volume curve and the nearest input structure](images/v230-qha-built-in-en.png)

[Back to contents](#contents)

<a name="cohp"></a>

## 14. COHP, periodic bond groups and A/B differences

[14.1 Check sources and identify one periodic contact](#cohp-input) · [14.2 Compare groups across all pages](#cohp-groups) · [14.3 Compare A and B in the same snapshot](#cohp-ab) · [14.4 Compare lengths and element pairs in bins](#cohp-bins) · [14.5 Compute from a localized Hamiltonian](#cohp-model)

<a name="cohp-input"></a>

### 14.1 Check sources and identify one periodic contact

1. Open [the COHP example](examples/README.md) from `docs/examples/cohp`. Select `COHPCAR.lobster`. In **Materials analysis → Bonds and COHP → Read results**, verify the curve file, `ICOHPLIST.lobster`, POSCAR and `lobsterout`. Inspect energy zero, spin channels, projection quality and site order.
2. A list supplies the reported integrated values. Window integration and spectral comparison require curves. If a companion file cannot be matched, inspect the available data and reselect the matching calculation. Avoid combining results from different structures merely because their labels match.
3. Choose **Individual bonds**. Find records **11** and **17**. Both connect N1 and N2 at 1.5 Å. Their translations are (0, 0, 0) and (−1, 0, 0). The latter crosses the cell boundary. Pin one curve, select the other and check the two spin channels. Their listed spin sums at EF are −2.0 eV and −2.6 eV.
4. Choose the total bond or an available orbital pair. Read the vertical-axis sign before interpreting [bonding and antibonding contributions](https://digimatchem.github.io/LobsterPy/fundamentals/index.html). In raw COHP, negative values indicate bonding. The −COHP display reverses the plotted sign. A window integral need not equal the reported ICOHP at EF.

![Individual bonds, energy window, spin and linked structure](images/v230-cohp-en.png)

<a name="cohp-groups"></a>

### 14.2 Compare groups across all pages

1. Choose **Group analysis**. Filter total bond records by element pair, sites, IDs or length. Review the number of matched records and the number of unique periodic bonds. The selection covers all pages. Average and orbital rows are excluded from total-bond counts.
2. When translations and spectra agree, the reversed endpoints with reversed translation can be counted once. Without translation data use record counts. Avoid interpreting repeated labels or a legacy multiplicity as individually resolved contacts.
3. Set the spin and common energy window relative to EF. Choose a sum to compare total contributions or a mean to compare typical contacts. Check the counts with the result. Inspect **Ranking**, select a bond and locate the translated endpoint in the matched structure.
4. Compare **Combine first** with **Split first**. Combining curves can cancel contributions of opposite sign at the same energy. Splitting each bond into positive and negative parts before summing preserves these contributions. Save the spectrum, integral summary and ranked bond table as separate DAT files.

![Compare the two integration orders and review counts](images/v230-cohp-groups-en.png)

<a name="cohp-ab"></a>

### 14.3 Compare A and B in the same snapshot

1. Choose **A/B comparison**. Inspect the example split before interpreting it. Open the filters. Clear the default criteria for each group, including length filters, and enter record IDs `11,20` for A and `17,20` for B. Select all endpoints unless a site filter is intended. Apply the filters.
2. For a site-based comparison specify whether either endpoint, both endpoints or exactly one must belong to the set. With matched coordinates choose the target group and click sites in the structure. Recheck the group definition after changing the target.

![Group membership, common window and aligned difference curves](images/v230-cohp-ab-en.png)

1. Keeping shared contacts gives two bonds in each group with one in common. Excluding shared contacts from both leaves 11 versus 17. Check the membership export for the status of record 20. The example compares groups within a single snapshot. It does not align two unrelated output files.
2. Keep the shared bond, sum both spins (↑+↓), set `[-2, 0] eV`, count unique bonds, and select **Sum** and **Combine first**. The net values for A and B are −1.071 and −1.449 eV. **A − B** is +0.378 eV. Swap the two groups and verify that it becomes −0.378 eV. Differences between antibonding shares are in percentage points. Export the curves, members and summary DAT files together.

<a name="cohp-bins"></a>

### 14.4 Compare lengths and element pairs in bins

1. Keep the swapped groups and choose **Binned statistics**. Group by element pair, length or both. Record the bin width. The lower edge is included, the upper edge excluded. For a bin width of 1.5 Å, a bond at exactly 1.5 Å enters [1.5, 3.0).
2. Each bond is integrated separately. Compare counts, sums, means and sample standard deviations. With only one member there is no sample deviation. A bin missing one group has no A − B. Keep missing values as missing when plotting in Origin.

![Binned counts and statistics for each group](images/v230-cohp-ab-bins-en.png)

1. Switch between the mean plot and the aligned table. Select a bin to inspect its members. The chart shows the current page. Export all nonempty bins and the paired difference table for a complete comparison.

![A and B means in the displayed bins](images/v230-cohp-ab-chart-en.png)

<a name="cohp-model"></a>

### 14.5 Compute from a localized Hamiltonian

1. Choose **Bonds and COHP → Calculate**. Load an orthogonal Wannier `*_hr.dat` file, a matching structure and the correct Fermi energy. Include matching `*_wsvec.dat` corrections when required by the model. For separate spin files, verify the orbital order and energy reference in both.
2. Review any proposed orbital-to-site mapping from the centers. Resolve ambiguous sites, then choose the mesh, broadening, energy window and contact range. Enable orbital detail if needed. Test mesh and broadening sensitivity.
3. Use the same individual, group and A/B views to inspect the result. Report the basis and model with the exported data. This calculation uses the supplied localized Hamiltonian. It cannot recover LOBSTER PAW projections from WAVECAR.

![Inspect localized-model spectra and the translation convention](images/v230-cohp-built-in-en.png)

[Back to contents](#contents)

<a name="workflows-240"></a>

## 15. Working through 2.5.0: from a crystal to a handoff

For a first run, try [15.2](#new-structure) and [15.3](#model-recipes). Use the Cu template to cut a (111) slab, compare two vacuum placements and check the fixed atoms. No server or input files are needed.

[Find a tool](#features-240) · [Build or import](#new-structure) · [Recipes](#model-recipes) · [Model checks](#model-checks) · [XRD and modes](#xrd-modes) · [NEB and thermal corrections](#vasp-prep) · [Adsorption and free energy](#surface-energy-240) · [Jobs and restarts](#restart-240) · [Stitching and handoff](#handoff-240) · [Resuming work](#review-240) · [Additional checks](#checks-241) · [Atom numbers, recipe sources and electrolyte counts](#modeling-242)

<a name="features-240"></a>

### 15.1 Find a tool in Features

Selecting the current category again does not close expanded tool details. Switching languages keeps the category, search text and expanded results. Category badges show where the search has matches; keywords in either language still work.

1. Choose **Features** between **Transfers** and **Settings** in the sidebar. Search for `vacuum`, `COD` or `CHE`. Expand a title to see its purpose and route. Use the button inside to go there. Searching and expanding a result do not run the tool.
2. If the button opens a picker or a parent page, follow the prerequisites to select a structure, case folder or job. Clear the category or press Esc in the search field to reset an empty search.
3. In the structure workbench, hover over a heading or field label for help. Move away to dismiss it, or focus with Tab and dismiss with Esc. Warnings that affect the result, input errors and current status stay visible.

**Find a local category.** Under **Essentials**, choose **Structures and trajectories**, **Calculation results**, **Calculation inputs & cases** or **Plot studio**. The category opens in Local. Choose a command there, or press Esc to return to your file list.

![Features with all four Local categories in Essentials](images/v262-features-en.png)

**Using `Ctrl+K` in the main window.** Type a query, highlight a command with the arrow keys or mouse, then press Enter or click it. If you highlight **VASP thermal corrections**, late catalog results will not move the selection to NEB. Editing the query resets the selection. Without an explicit choice, the first result may change. An old search result cannot run a command that has become hidden or unavailable. If another window changes the language, the open results update in place and retain the query, selection and keyboard focus.

<a name="new-structure"></a>

### 15.2 Create a cell or import from COD

1. Choose **Local → Structures and trajectories**. For an existing POSCAR, CIF, PDB, XYZ, XDATCAR or LAMMPS trajectory, select **Open structure**. One file opens directly. For several, choose from the file list. Retry there or inspect the text if a format is not recognized.
2. Choose **New structure → Template → Cu · FCC**. Keep the default lattice constant of 3.615 Å. Space group 225 expands one independent Cu site at the origin. Select **Refresh preview** and check for **four Cu atoms** in the conventional cell. Select **Open in workbench** for an unsaved editable copy. Save a CIF or POSCAR first if you want to keep the original cell.
   Use **Analysis → Space group and standard cell** on this copy. In the desktop app, after a successful local export of the current frame as a single structure file (e.g. POSCAR or extended XYZ), you can close that unchanged copy without a prompt. Exporting a standardized cell, canceling the save or editing the structure during export does not mark the current frame as saved.
   For an unsaved new structure in the main window, including one imported from COD, **Close workbench** asks for confirmation. Choose **Cancel** to keep editing. Discarding closes without saving. In the desktop app, × hides the main window when **Minimize to tray when closing** is on. With it off, × asks before discarding an unsaved new structure, as does **Quit MatHPC Workbench** from the tray. The default is to cancel.
3. To build another crystal, start from a blank cell, Fe · BCC or NaCl. Choose the space group, then match the Hall setting, axes, origin and cell parameters to your source. The 230 space groups have 530 settings in total. A Hall serial is not a space-group number. Enter one independent site per row. Fractions such as `1/2` are valid. Check axes and angles if the cell is incompatible. Do not repeat symmetry equivalents. Partial and mixed occupancies can be saved as CIF only, not as an integer-occupancy POSCAR.

**Online alternative.** In **New structure → Import from database**, enter a case-sensitive formula such as `TiO2` or a seven-digit COD ID. **Search COD** sends the query to the public Crystallography Open Database. Several structures can share a formula. Check the cell, space group and publication first. **Save original CIF** preserves the original record. **Import as P1 copy** uses expanded, fully occupied sites without reapplying the source symmetry. If expansion is unavailable, do not discard occupancy information to bypass the warning.

<a name="model-recipes"></a>

### 15.3 Cu(111): put vacuum above the slab and fix the middle two layers

**Change languages without reopening the recipe.** Under **Edit → Model tools → Model recipes**, changing the interface language updates the title and field labels in place. Focus, parameters, filenames, original JSON and generated results stay intact. The workbench does not translate imported data or replay the recipe automatically.

1. In the Cu working copy, open **Edit → Model tools → Model recipes**. For a read-only trajectory, [copy a frame](#edit) first. Enable only **Slab & vacuum** and the constraint step. **Turn off Supercell and Place adsorbate** for this example.
2. Set the plane to `1 1 1`, repeats to `4`, **Cut offset** to `0`, total vacuum to `15` Å and slab position to **Bottom**. Select **Region → Middle**, **Select by → Layers**, two layers and a layer tolerance of `0.15` Å. Click **Replay & preview**.
3. Expect 16 Cu atoms in four planes of four atoms each. Before applying anything, change placement or selection and replay. Each row below starts from the **same unconstrained Cu cell**.

| Slab position | Region and selection | Vacuum below / above | Fixed atoms |
| --- | --- | --- | --- |
| Bottom | Middle, two layers | 0 / 15 Å | 8, in the second and third planes |
| Center | Middle, two layers | 7.5 / 7.5 Å | 8, in the second and third planes |
| Bottom | Middle, 30% | 0 / 15 Å | 5, rounding 16 × 0.30 up |
| Bottom | Middle, five atoms | 0 / 15 Å | 5, which can include part of a plane |

**Middle** starts halfway between the slab surfaces regardless of vacuum placement. Equal distances favor the lower side. **Bottom** starts at the lowest site along the normal to a and b pointing toward +c. Plane repeats in a cut are not necessarily the number of atomic layers. Choose layers to hold complete planes. Existing constraints remain in place. Leave at least one atom mobile.

**Compare terminations.** The cut offset is a fraction of the plane period along its normal: `0.25` moves the cut by one quarter of a period. Enter a value from `0` up to but not including `1`. To compare several cuts, choose **Vary → Cut offset (0–1)** and enter `0,0.25,0.5`, then replay and inspect the top and bottom faces of each model. Different offsets need not produce different surfaces for every crystal. Older recipes without an offset replay at zero.

**Reuse the recipe.** Inspect intermediate results with **Show step**. Enable **Supercell** and enter `2 2 1` for in-plane replication. Vary one parameter, such as total vacuum with `12,15,18`, for up to eight variants from the same source. To replay a saved recipe, choose **Save recipe ZIP**, extract `recipe.json` and select it under **Import or edit recipe JSON**. If the source differs, [check the source before replay](#modeling-242). **Export models ZIP** saves the final structures. For POSCAR, review the conversion to 3D periodicity and a zero origin. To keep editing, preview the desired step and apply the change to the working copy. The source file stays unchanged.

<a name="model-checks"></a>

### 15.4 Check surface models, interfaces, defects and exports

Choose the relevant tool under **Edit**. These are separate tasks, not a required sequence.

| Goal | Start here | Review |
| --- | --- | --- |
| Compare initial CO or CHO geometries | **Adsorption** on a slab: choose sites, C height, tilt and azimuth | Height is measured along the surface normal, not as a nearest bond length. Check close contacts before exporting candidates. Stability requires a separate calculation. |
| Place water and salt | **Explicit water and electrolyte**: confirm a neutral, planar slab that does not cross the c boundary. Enter the counts or [calculate them from targets](#modeling-242). | Inspect the space on the +c side and the placement report. Geometry is unequilibrated and has no force field, charges or bond topology. |
| Combine two slabs | **Interface matching**: use the copy as lower slab A and load a local POSCAR or CONTCAR as upper slab B | Compare in-plane mismatch, strain and atom count together. |
| Enumerate vacancies or substitutions | **Defect enumeration** in the 3D periodic parent crystal: choose the element and defect type | Inspect a representative of each inequivalent site. Geometries do not give charge states or formation energies. |

Apply the change. Open **Export → Export preflight**, choose a close-contact threshold and vacuum direction for the target format, then select **Run checks**. For a POSCAR order check, enter only element or potential labels from `POTCAR.spec`, never POTCAR contents. Click an atom number to locate the **current frame** row. Export can reorder it. Run the checks again after corrections and save a DAT report if needed. Preflight does not repair the structure or check calculation convergence.

<a name="xrd-modes"></a>

### 15.5 Compare powder XRD and export a phonon mode

**Start with the simulation. A measured trace is optional.** Use a cell in Å with confirmed periodicity in all three directions and 1–2,048 atoms. Set the wavelength to 0.5–3 Å and select at least 1° of 2θ within 0–179°. For example, 127.2°–128.2° is valid. A span of 0.999999° is still rejected and clears the old peaks. If there are too many candidate reflections, use a smaller cell or lower the upper angle.

You can inspect or export simulated peaks without experimental data. Overlaying or refreshing a measured trace and exporting data keep the current page of the peak table. For a numerical example, see the [independent Si peak calculation](ui-round2-si-reference.md).

- **Powder XRD:** Open a 3D periodic crystal, such as the original Cu cell rather than the slab with vacuum. Choose **Analysis → Structure → Powder XRD** and match the wavelength to the source. The Cu Kα default is 1.5406 Å. Supply two measured columns in strictly increasing or decreasing angle order: 2θ (degrees), intensity. Click a peak or curve for hkl, then export peaks or traces as TSV. The simulated blue and measured orange traces each scale to 100. The overlay cannot give phase fractions or replace refinement.

Experimental input without a header, or with a 2θ header that omits the unit, is interpreted as 2θ in degrees. In recognized headers, the axis declaration still applies when the signal has a different name, as in `# 2theta [mrad], I_obs`. Convert explicit radians, θ, q or d values to 2θ in degrees and update the header before importing. The workbench does not convert these axes automatically.
- **Mode animation:** In [Phonons and dynamical stability](#phonon-source), choose a q point and a mode with eigenvectors. Verify the cell, masses and site order. Preview replication, amplitude and arrows. Choose **Mode animation**, render and save GIF or WebM. Frequencies alone cannot animate a mode. An imaginary mode illustrates displacement directions, not a physical oscillation period.

<a name="vasp-prep"></a>

### 15.6 Check atom pairs, an initial NEB path and thermal corrections

1. For independently saved or reordered structures, use element and distance matching in [structure comparison](#compare). Check periodic axes, the maximum distance and all unmatched or ambiguous rows. A unique mutual nearest neighbor indicates a geometric correspondence, not the identity of a diffusing atom.
2. In **Local → Structures and trajectories → VASP initial NEB path**, choose the two endpoint POSCARs. Review the cell, species counts, constraints and atom pairs. Inspect each linearly interpolated image for incorrect boundary crossings and close contacts before saving the initial path ZIP. It contains neither an optimized path nor a barrier.
3. In **Local → Calculation results → VASP thermal corrections**, load a set of OUTCAR frequencies or paste wavenumbers (cm⁻¹). Choose a harmonic adsorbate, linear ideal gas or nonlinear ideal gas. Check temperature, mode count, imaginary modes and low-frequency treatment. The total correction includes ZPE. Do not add ZPE twice.

<a name="surface-energy-240"></a>

### 15.7 Rank adsorption sites and draw a custom free-energy path

1. Scan the parent folder in [Case summary](#case-summary). Review units, comparable groups, convergence and termination. Only checked rows in the current filter reach the analysis. Clear filters if a row is missing.
2. For **Adsorption energies**, select at least three VASP records: the clean slab, one isolated CO or CHO molecule and an adsorbed system. Use E(σ→0), energy without entropy or TOTEN consistently. The energy per molecule is `(E_adsorbed − E_slab − n × E_gas) / n`. Compare ranks only within a group with the same substrate and molecule count n. Site names are annotations. Review the relaxed structures before exporting DAT.
3. Open **Custom reaction free-energy diagram** from **Local → Plot studio** or **Case summary**, then select **CO₂RR template**. Choose the endpoint (stop at `*CO`, release CO or continue to `*CHO`), water reference, temperature, pH and RHE/SHE scale. Include a separate `*CO₂` step if appropriate. Use whole-cell energies for surface states and single-molecule energies for references. Case links supply electronic energies only.
4. Check ZPE, thermal enthalpy increments, entropy units and other corrections. A blank is missing. Enter 0 only for a deliberately omitted contribution. Do not combine itemized corrections with their total or add a second pH term on the RHE scale. Review and export SVG and DAT. The diagram shows thermodynamic steps under the stated references, not kinetic barriers.

**Draw your own path.** Open **Local → Plot studio → Custom reaction free-energy diagram** (also in **Case summary**). Name the initial and final states, add any intermediates, and use ↑ / ↓ to set the order. Choose **Free energy per state** or **ΔG from previous state**. For example, `0, 0.30, −0.20` eV as state energies gives the same diagram as step energies `0.30, −0.50` eV. In step mode the first state is fixed at zero. Recheck the energies after moving or removing states, confirm the inputs, and export DAT or SVG. Blank values are not zero. The curves connect known states; they do not show activation barriers.

**Optional CHE correction.** Enable this only for base energies referenced to H₂ and 0 V vs RHE, and for matched proton–electron pairs. Enter positive values for pairs consumed, negative for pairs released and zero for chemical steps. Set the potential and reference scale. The program applies the signed voltage term; it does not balance reactions, compute solvation, or add a correction you already applied. Select **CO₂RR template** to use the original Cu CO₂RR workflow, including supported VASP energy links from Case summary.

<a name="restart-240"></a>

### 15.8 Respond to a wall-time warning and restart safely

1. In **Jobs → Details / Actions → Calculation progress**, read this job’s output. Compare remaining scheduler time with the log estimate. For example, if the job needs 18 minutes and only 10 remain, check the latest checkpoint first. No estimate is not a guarantee. A completed queue entry is not proof of convergence. A warning never cancels or submits a job.
2. **For review only**, use **Case timeline → Restart preview**. Select the log, checkpoint and input. Verify completeness and the actual step, not just the filename. Preview does not write files.
3. **For a remote restart**, open **Safe restart** from a verified stopped Slurm VASP ionic relaxation. Only IBRION 1, 2 or 3 is supported. PBS, MD and other engines cannot submit through this route. Check CONTCAR, INCAR, the target step and resources. Choose **Review remote files and script**. Verify NSW in the copy, the new folder and the fixed script. Compute nodes must have `srun` and `vasp_std` on PATH. The old script is not copied.
4. **Create folder only writes to the remote server without submitting.** The original folder stays intact. **Submit new job separately** requires another confirmation and may incur charges. Inspect the target after an interrupted creation. If submission is uncertain, check the queue and job records before doing anything else. Do not submit again.

<a name="handoff-240"></a>

### 15.9 Stitch resumed trajectories and choose what to hand off

- **Trajectory:** In **Local → Structures and trajectories → Stitch trajectories**, add 2–16 UTF-8 LAMMPS text dumps in time order, up to 16 MiB combined. Require unique positive integer IDs, matching column names and order, and consistent boundary flags. Choose **Check & preview**. Review retained frames, duplicates and gaps at each seam. Only verified continuous overlaps are removed. Steps are not shifted and missing frames are not interpolated. Check units and stride before saving a new trajectory or JSON report.
- **Summaries only:** In **Case timeline → Research handoff**, read runs first to include final records. Review the file categories and summaries, then save a local ZIP. Raw calculation files are not included.
- **Calculation files for the next stage:** In **Local → Calculation inputs & cases → Calculation file handoff**, choose CONTCAR → static POSCAR or SCF CHGCAR → DOS. The latter requires the target POSCAR. Check species order, size and SHA-256 before saving a local ZIP. This does not modify originals or submit a job. Inspect files and case names before sharing. On the receiving computer, use **Check handoff ZIP** on an original, uncompressed Workbench artifact or research handoff bundle (up to 64 MiB and 128 entries). It works offline without extracting, executing or uploading contents. Check missing, extra, changed and unverified entries. A matching hash is not proof of who created the bundle. A second bundle dropped during a check is not queued or checked automatically. Wait for the first check to finish, then drop or select the second file again.

<a name="review-240"></a>

### 15.10 Resume unfinished work

See the [2.4.1 change history](../CHANGELOG.md#source-241-en) for the origins of the workflows in sections 15.10 and 15.11.

**From search to the tool.** In the main window, press **Ctrl+K**, type `XRD` and press Enter. Choose a POSCAR, CIF or trajectory with a cell. The workbench reveals **Analysis → Structure → Powder XRD**. Check Å units and periodic boundaries on all three axes before starting a simulation yourself. If you select several files, open the intended structure in the list. For a folder, follow the instructions above the list to find the matching inputs. Buttons in **Features** follow the same route. Cancel the picker, dismiss the hint or open an unrelated file to clear this choice. Searching does not calculate, export or submit anything.

![Quick access showing Powder XRD in the Local workspace before any file is chosen](images/feature-intent-en.png)

**Modeling and analysis**

- **Modeling recipes → Replay and preview:** compare cut offsets, top and bottom compositions, fixed counts, shortest distances and gaps along the normal. For example, fix two Cu(111) layers and sweep layer counts `4,1,5`. Change the failed second variant to `6` and select **Retry this model**. The other variants stay intact. Switching ExtXYZ/POSCAR reruns preflight on the actual export copies. Inspect warnings and unchecked items. Failed or blocked models cannot be exported. Explicitly exclude them to save the rest. The ZIP retains original indices and per-variant outcomes in `manifest.json`.
- **Custom reaction free-energy diagram:** one draft autosaves locally, including state order, both G and ΔG columns, empty fields and CHE settings. Reopening restores inputs, not approval. Review them again before plotting. Use **Export draft JSON** for multiple versions or another machine. If storage fails or another window changes the draft, export your inputs before deciding whether to restore the local version.
- **VASP electronic structure → Energy zero:** when aligning each case independently, review ready, stale and missing counts. Retry just the affected case. A stale value for the same reference is excluded by default. Confirm it explicitly to use it and reconfirm after a new failure. Check `case_reference_status` in DAT, Origin and comparison tables.
- **Trajectory events:** when time stops increasing or steps go backwards, select a segment. Click a point to locate the original frame, or change frames on the main timeline to switch segments. DAT covers the selected segment; event XYZ includes the source frame and segment. In **MSD**, choose **Fit each curve automatically**. Check each interval, D, R² and neighboring windows. Fewer than nine points or failed growth or linearity checks prevent an automatic fit. For **Phonons → Branch tracking**, use **Runner-up motion** at a non-seed point on a continuous band path with eigenvectors. Comparing frequency and participation does not change the tracked branch or its DAT.

**Check before retrying**

- **Overview → Watched jobs** and job details show the last verification time. A disconnect, denied access or missing scheduler record does not imply completion. Cancellation and safe restart in details are disabled after a failed refresh. If a submission result is uncertain, refresh the job and check the candidate ID, account, actual directory and submission time. Without enough evidence, leave it unverified. After restoring missing outputs, reload the relevant analysis and check the complete run segment. Jobs are not resubmitted automatically.
- **Remote files:** return to the same server and folder in this session to restore the filter, sort, position and unchanged selections. Use **Show selected only** to review selections outside the filter. **Transfers → Active → Batch reports → Retry unfinished only** covers failed, cancelled and unstarted items. Resume paused transfers separately and verify unknown outcomes manually. Reselect upload originals by name, size and modification time, or choose a fresh download destination. Recheck conflicts.
- **Two panes → Last sync report:** return to the same servers, paths and recursion setting. **Reselect unfinished** scans again. Check sources and destinations, preview the changes and confirm replacements before copying. Reports stay in this local app profile. Nothing retries automatically. Transfers and sync write to the destination you confirm.

<a name="checks-241"></a>

### 15.11 Check inputs and provenance before continuing

**Find a file outside the listing.** In **Files**, a truncated folder shows **Partial folder listing**. The filter and sort operate only on the first 20,000 entries read. Enter a literal name fragment (up to 256 characters, no slash) and choose **Search more names**. This reads the current folder again, without recursion. It uses case-insensitive matching and follows the current dotfile setting. The scan checks up to 100,000 entries and returns up to 200 matches. If a limit, timeout or read failure interrupts it, no match is not proof of absence. Narrow the query or use **Go to path** with an absolute path. Search results open separately and do not change bulk selections.

![Example: a folder at entry 20,001 appears in the separate search while the loaded list has no match](images/directory-search-en.png)

**Check a log without assuming progress.** In **Local → Text preview**, move between chunks of up to 256 KiB, or jump to the end and refresh the current chunk. Ctrl+F searches just that chunk. A failed refresh leaves the previous text marked as old. In a remote reader, choose **Follow updates** for the latest 64 KiB or **New lines only** to start from your first check. Both are off by default. Click the active button to pause. About every five seconds the reader checks the header and retained tail, not the full file or inode. It stops on a suspected replacement, truncation, an unread gap over 64 KiB or a connection error. Reopen the tail to verify it. A new line is not a scheduler status.

**Check an old job or restart.** If a Slurm job has left the live scheduler, **Jobs → History → Details** can show a unique terminal accounting record for the same user. Review source, state, exit code, signal and available paths. Missing or unresolved output paths are not guessed. History cannot cancel or restart a job. **Restart records** stores the original and new directories, child job, input mapping, settings and checksums in the local app profile by server. Watch the child or, for an uncertain receipt, check the candidate ID against the account, directory and submission time (within two minutes). Confirm the link separately. Missing evidence, including a missing timestamp, prevents linking. Recovery never resubmits.

**Reuse a site without changing it.** In **Edit → Adsorption configurations**, select a conflict-free CO or CHO candidate, then send it to the recipe. This uses the current candidate, not every checked export. Replay before applying. Existing preparatory steps and batch settings stay in place when replacing the final adsorption step. Undo the transfer or keep only that step. A bound recipe checks the surface basis, supporting sites, periodic images and collisions. It stops on ambiguous or incompatible sites rather than substituting a new one. Switch to ordinal mode only if you want a single molecule with reset angles.

**Resolve a trajectory seam.** In **Local → Structures and trajectories → Stitch trajectories → Check & preview**, locate both segments at the first mismatch. Compare original frames, steps and, when available, atom rows and values. Compare coordinates by Cartesian distance and box components individually. Other fields require an exact match. A conflict blocks trajectory export. The optional JSON report omits full raw rows and full paths. Changing inputs, order or settings requires a fresh check.

**Trace a scientific result.** In **COHP**, select a bin, then a member to inspect its signed integral, source and original spectrum. Shared A/B membership is labeled in the table. Export `cohp-bin-members` for review. In VASP and built-in electronic analysis, locate partially occupied states by k point, band and spin. Review the original and displayed energies; the gap is left undetermined. For elastic response, select a reference POSCAR/CONTCAR or use a uniquely associated direct lattice. Confirm the tensor axes match before entering a direction such as `[0 1 0]`. Inspect the Cartesian vector in Å and its unit vector. Conflicting or degenerate cells and nonperpendicular direction pairs are not silently corrected.

<a name="modeling-242"></a>

### 15.12 Number atoms, check a recipe and choose water and salt counts

These examples do not require a server. See the [2.4.2 change history](../CHANGELOG.md#source-242-en).

**Which oxygen is O2?** In the structure workbench, open **Display → Atom → Atom numbers**. The default is **Off**. For a structure ordered `O, H, O, H`:

- **Overall index** gives `1, 2, 3, 4`.
- **Index within element** gives `O1, H1, O2, H2`. Set **Element to number** to O to label just the oxygen atoms.

Hiding O1 leaves O2 unchanged. Periodic images reuse the source number. A new frame, deletion or reordering can change the numbers: they reflect the current list, not permanent atom IDs. Up to 300 labels fit in one view. Zoom or rotate to separate crowded or obscured labels. The labels appear in exported pictures, not in the structure data.

**Why did replay stop?** On a working copy, open **Edit → Model tools → Model recipes → Import or edit recipe JSON**. Select `recipe.json` from a recipe or models ZIP and click **Check source**.

1. A different source fingerprint blocks replay. Check the cell and origin, periodic boundaries, atom IDs and order, elements, coordinates, constraints and their basis, other atom properties and reserved IDs. Matching is exact, not a test of physical equivalence. If the ID sets differ, comparisons of atom properties are unordered and cannot identify a specific changed atom.
2. Choose **Keep original binding** to return to the original source, or **Confirm current source** to change the binding in this recipe. The latter does not edit the structure. Select **Replay & preview**, then review adsorption sites, batch variants and export checks again.
3. Save a new ZIP locally to keep your changes. The optional `sourceProof` field in version 1 recipes holds SHA-256 summaries, not source paths or a full coordinate list. A models ZIP still contains the exported structures. Older recipes with only the overall fingerprint cannot explain individual differences.

**Can this cell fit 1 mol/L of NaCl?** Under **Edit → Explicit water and electrolyte**, confirm a neutral, planar, geometry-only slab that does not cross the c boundary. Use Å, periodic a/b and a known c axis normal to the surface. Leave space above the slab for the gap and layer, plus at least 2 Å between the layer and the next slab image.

1. Enter the surface gap and thickness. Open **Find counts from targets** and enter the target nominal density in g/cm³ and NaCl concentration in mol/L. The volume is the surface area `|a × b|` times thickness, not the whole cell. Density includes only the added water and salt.
2. Compare the nearby integer combinations and signed differences (candidate minus target). For example, 144 Å² × 4 Å gives 576 Å³. At a target of 1 g/cm³, 16 waters and one pair give about 0.99944 g/cm³, but **2.88288 mol/L**. Zero pairs give 0 mol/L. For exactly 1 mol/L with one pair, the layer would need about 1,660.54 Å³. The tool does not resize the cell.
3. **Use counts** fills the fields without placing atoms. The limits are 1–128 waters, 0–16 NaCl pairs and at most 1.6 g/cm³. Collapse the target panel for manual counts. Select **Build and preview** to check placement with the chosen seed. A suggested count can still fail the contact checks.
4. **Apply edits** affects only the working copy. **Export placement JSON** saves a separate local report including the adopted targets and deviations. This is an unequilibrated starting geometry, not a prediction of solution properties.

<a name="checks-256"></a>

## Reference checks and limitations

- **Published data and independent calculations.** [Cu and CuO](ui-science-reference.md) cover eight published Cu spacings and the ideal peak positions and extinctions of a specified CuO cell. For [Si](ui-round2-si-reference.md), the NIST SRM 640f lattice parameter yields 11 powder lines and 238 signed reflections for each of two origin choices. The certificate lists calculated reference positions, not a measured pattern. These checks do not validate intensities, line widths, phase identification, quantification or refinement. [Cu(111), (001) and (110)](ui-round3-surface-reference.md) check ideal cuts, spacings, vacuum placement and a structure round trip, not relaxation, surface energy or vacuum convergence.
- **Hand-checkable synthetic fixtures.** In the [two-atom phonon example](ui-science-reference.md), equal x eigenvector components with masses 1 and 4 give normalized squared-displacement weights of 4/5 and 1/5 and a participation ratio of 25/34. This is neither a measured spectrum nor an independent phonon solution. A [one-site cube](ui-round3-surface-reference.md) of side 2 Å repeated three times retains 1 Å on each side at zero added vacuum. Splitting 10 Å equally gives 5 Å on each side.
- **Interface comparisons.** With the same synthetic inputs, adjacent builds showed the English vacuum direction correctly and restored the bond with its selection after Undo. The vacuum test now checks the visible slab panel. The lower label was corrected to **Lower vacuum**. The LOCPOT check distinguishes verified values, missing references and cache reuse. The Undo check distinguishes selection highlighting from the normal bond color. These test corrections do not change vacuum calculations, LOCPOT reads or what Undo restores. 2.5.7 separately keeps keyboard focus in the workbench when the last Undo or Redo disables its button. Synthetic folders, trajectories and loopback services do not establish performance on a live cluster.

[Back to contents](#contents) · [Check for updates](#updates-240)
