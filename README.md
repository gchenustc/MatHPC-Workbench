# MatHPC Workbench

**English** · [中文 README](README.zh-CN.md)

[English illustrated guide](docs/user-guide.en.md) · [中文图文操作手册](docs/使用手册.md) · [Changelog](CHANGELOG.md#252--2026-12-15) · [GitHub Releases](https://github.com/gchenustc/MatHPC-Workbench/releases)

**Current version: [2.5.2](https://github.com/gchenustc/MatHPC-Workbench/releases/tag/v2.5.2)** · [Windows x64 downloads and checksums](#windows-downloads) · [Local updates and release notes](docs/local-update-notes.md#english)

[See what’s new and how to use it](docs/user-guide.en.md). Start at **Features** to find tools by task, or open **Local → Structure and trajectory** to create or open a model. The guide also covers surface placement, atom constraints, phonon animations and in-place updates.

<!-- Release-note format: use New features and Fixes as H2 sections, two H3 categories per section, and an H4 with a brief action and outcome for each change. Keep both languages in the same order. -->

## New features

### Structure, trajectories and convergence

#### Pin several measurements

Pin up to 32 distances, angles or dihedrals. Show, hide or copy each reading and export the list before closing.

#### Measure height above a local plane

Pick A, B and C in order, then D to see its signed height and projection. Swapping B and C reverses the sign.

#### Move a selection as a rigid group

Preview the move on a working copy, inspect close contacts and undo the whole change in one step.

#### Track solvent exchange and residence

Set entry and exit distances and a minimum stay. Separate complete visits from those cut off by the sampled interval.

#### Check ENCUT and k-mesh convergence together

Compare energy per atom, force and available pressure across the sampled grid. Missing or unverified results block recommendations.

### Files, projects and desktop updates

#### Fill gaps in a local batch export

Compare the output folder against saved SHA-256 digests. Regenerate only verified missing files after confirmation, without replacing existing ones.

#### Save a previous local version separately

Compare a single-frame file with its previous version. Save the earlier version in the same format without changing the current file.

#### Freeze reviewed results across servers

Add cases to a local project. A manual reread shows what changed or could not be verified without replacing the original snapshot.

#### Spot duplicate VASP inputs before submission

Review matches in a batch or workflow preview. A match does not skip or submit a job automatically.

#### Verify a handoff ZIP and check the running version

Inspect a handoff without extracting or running it. In About, compare the desktop, page and backend versions and see which could not be verified.

#### Preview the release notes before installing

In **Settings → About → Check for updates**, a newer version shows its release notes first. Checking does not download it. **Download and install** appears only for a matching package with verification data.

## Fixes

### Structure files and scientific results

#### Preserve handedness and explicit PDB bonds

Exporting a left-handed cell no longer mirrors the molecule. Supercells map explicit bonds to the right copies, and slab cuts remove bonds across the cut.

#### Keep CP2K element labels unambiguous

A PDB alpha carbon and a calcium ion can both be named `CA`. Preflight identifies the rows, and fragment export stops until different elements have distinct KIND labels.

#### Flag partial occupancy before conversion

CP2K input generation rejects known partial occupancy. XYZ and extended XYZ exports warn before writing each site as a whole atom.

#### Respect trajectory restarts and changes of identity

Event and solvent-shell analyses respect known run boundaries even on a frame axis. Migration paths do not match file IDs to temporary row numbers.

#### Avoid undefined dihedrals and missed neighbors

Coincident or nearly collinear points no longer produce a spurious dihedral. Rounding after a translation no longer drops a neighbor exactly at the coordination cutoff.

#### Check the evidence behind convergence

VASP grid checks compare input and output structures. A CP2K force evaluation without an SCF result no longer counts as proof that the run converged.

#### Use the correct source for a CP2K spectrum

Changing a frequency log or Molden file invalidates the old plot and exports. The DAT identifies the sources used and, when applicable, the matching log segment.

#### Check which side of the slab a vacuum window covers

A LOCPOT selection on the wrong side or spanning both sides no longer yields a work function for that side, even when the curve is flat.

### Desktop sessions, exports and jobs

#### Reopen without losing unsaved work

Launching again with the same desktop profile brings back the existing window. Canceling a discard prompt keeps the unsaved new structure open.

#### Discard stale previews, not current work

Failed structure previews cannot be applied. Restoring a session clears pending export confirmations so the previous coordinates cannot be sent by mistake.

#### Preserve evidence for interrupted exports

A new batch that writes nothing no longer displaces a previous local audit or remote checkpoint. Resume requires verified source content.

#### Keep job details tied to the current server

After a server or scheduler switch, a late reply cannot replace the new list’s details, even when both clusters use the same job number.

#### Recheck dependencies before submission

A missing prerequisite removes the blocked step from the selection without clearing unrelated ready branches. An uncertain submission receipt is not retried automatically.

<a name="windows-downloads"></a>

## Windows x64 downloads

| Download | Choose this edition if… | Verify |
| --- | --- | --- |
| **[Installer EXE](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.5.2/MatHPC-Workbench-2.5.2-Windows-x64-Setup.exe)** | You want a Start menu entry and a private Java 21 runtime. Setup runs under your Windows account. | [SHA-256](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.5.2/MatHPC-Workbench-2.5.2-Windows-x64-Setup.exe.sha256) |
| **[Portable ZIP](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.5.2/MatHPC-Workbench-2.5.2-Windows-x64.zip)** | You already have Java 11 or newer and prefer to run from an extracted folder. | [SHA-256](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.5.2/MatHPC-Workbench-2.5.2-Windows-x64.zip.sha256) |

[Installation and upgrades](docs/user-guide.en.md#upgrade) · [Release notes](https://github.com/gchenustc/MatHPC-Workbench/releases/tag/v2.5.2) · [Changelog](CHANGELOG.md#252--2026-12-15)

**Try it locally.** Choose **Local → Choose case folder → Materials analysis**. Open an elastic tensor to explore stiffness by direction, a phonon path to follow a mode, or COHP curves to compare two sets of bonds. Work with your existing outputs without setting up SSH.

Both editions include [three offline exercises](docs/examples/README.md). Open a subfolder of `docs/examples` in the app directory and compare your readings with the guide for elastic moduli, phonon branches or periodic bonds.

MatHPC Workbench, formerly RemoteDrive-Term, is a local Windows workbench for remote SSH access, structure editing, job management, and results analysis. Its main uses are preparing and editing structures for first-principles calculations, analyzing VASP and CP2K outputs, and examining molecular dynamics trajectories from LAMMPS and other supported formats. Use the desktop interface to build supercells and slabs, set atom constraints, prepare CP2K inputs, plot energies, forces, stress and temperature, and export structures, figures and DAT tables. Files, Terminal, and Jobs connect to the selected remote server through SSH/SFTP. Switch between English and Simplified Chinese in **Settings → Appearance & language → Display language**.

## Start from your data

Choose **Open local workspace** to work with files on this PC. You can also add an SSH connection to browse a remote folder, check a job or open a terminal. Click the chemical formula on Overview to cycle through ZnS, NaCl and CsCl example cells. Drag or use the arrow keys to rotate. Double-click or press Home to reset. Reduce motion in **Settings → Appearance & language**.

![Welcome screen with local and remote entry points and an interactive crystal](docs/images/231-welcome-en.png)

The overview keeps your recent cases, watched jobs, folders and downloads together. Collapse the sidebar for more space. **Ctrl+F** focuses the filter in a file listing or finds text in the reader and editor.

Choose **Quick access** in the sidebar or press **Ctrl+K** to search for pages and available tools. Text fields and the terminal keep their own shortcuts. In Files, click Name, Size or Modified to reverse the sort order. Case tools sit beside the filter. Below a VASP, CP2K or LAMMPS plot, check the selected record and bookmark it to revisit from the case timeline.

Jobs shows unrecognized scheduler lines and flags incomplete totals after truncation. Terminal uses the directory reported by the remote shell when available. It labels paths inferred from simple `cd` commands as estimated. After disconnecting by hand, choose Connect to reopen a session.

![Dark overview with synthetic data and quick links to cases and remote folders](docs/images/293-dashboard-dark-en.png)

## Inspect a calculation

Open a structure for a large 3D view. Pick a task in the side panel or use **Ctrl+K** to find a tool. **Analysis** groups tools by Structure, Trajectory, Interactions and Compare. Returning to the list keeps your place and form entries. In VASP, CP2K and LAMMPS analysis, use **Widen plot** to hide the sidebar temporarily. **Esc** restores it while the plot has focus.

![Structure workbench showing a synthetic Si–O–N framework and the material picker](docs/images/211-workspace-en.png)

![CP2K energy and running average with source and record details](docs/images/251-cp2k-en.png)

## What you can do

| Task | Entry point | Results |
| --- | --- | --- |
| Work offline | [Local → Choose files or Open case folder](docs/user-guide.en.md#offline) | Inspect structures, trajectories, OUTCAR, CP2K output and LAMMPS logs with no SSH connection. Save working copies separately. |
| Compare many calculations | [Files or Local → Case summary](docs/user-guide.en.md#case-summary) | Scan selected folders, sort by quantity and unit, overlay comparable runs and save the selected rows as DAT. |
| Follow a calculation | [Jobs → Details / Actions → Calculation progress](docs/user-guide.en.md#job-progress) | Check the output behind a Slurm or PBS job, see the latest step and estimate time left when timing evidence is available. |
| Review edits before export | [Structure workbench → Edit or Export → Structure changes](docs/user-guide.en.md#structure-changes) | Compare atoms, constraints, cell vectors and displacements against the original frame. Export a full or filtered report. |
| Prepare a figure | [Local or analysis results → Plot studio](docs/user-guide.en.md#plot-studio) | Open numeric tables, overlay curves, customize axes and legends, reuse styles and save SVG, PDF or PNG. |
| Check calculation results | VASP, CP2K or LAMMPS analysis → Result checks | Review convergence evidence, termination, repeated steps, frame coverage and changes from the previous run. |
| Compare CP2K inputs | Generate CP2K input → Compare inputs | Filter changes, additions, deletions and resets to documented defaults. Inspect the source lines side by side. |
| Manage Overview entries | Overview → Research cases, Recent activity, or Recent downloads | Preview two entries per group. Remove entries from the display while preserving files, case settings, and transfer history. |
| Manage remote calculations | Files, Terminal, Jobs, Transfers | File-system capacity, numbered copies for conflicting downloads, preview and diff, pending and allocated resources, daily core-hours |
| Trace a calculation | Case timeline in a folder, job details or analysis | Follow a plotted point to a log record and a matched structure, compare input settings and review errors and restart candidates. Hover for values. New bookmarks check the file digest when available. Export names and references stay on this device. |
| Batch calculations and convergence | Workbench → Export current frame, doping, terminations or CP2K input generator | Choose variants and [VASP ENCUT](https://vasp.at/wiki/ENCUT) or [CP2K grid cutoffs](https://manual.cp2k.org/cp2k-9_1-branch/CP2K_INPUT/FORCE_EVAL/DFT/MGRID.html). Review inputs and core-hours. Save a local ZIP or confirm server folder creation and job submission separately. Provide [POTCAR](https://www.vasp.at/wiki/POTCAR) in species order for VASP. Open **Batch results** beside `mathpc-batch.json` to compare static energies within each variant, review exclusions and export DAT. Use PRINT_LEVEL MEDIUM or higher to report CP2K grid cutoffs. Points with missing, conflicting or indistinguishable cutoff values are excluded from recommendations. |
| Pause and resume large files | Transfers → Active | Desktop uploads from disk and regular downloads of 8 MiB or more are verified. Resume after pausing, disconnection or a restart by checking SHA-256 for the source and the partial copy. Conflicts on resume get a numbered name. Cancel or discard removes only the partial copy. SFTP-only hosts require extra reads for verification. |
| Compare electron densities | Open CHGCAR, CHG or CUBE, or use **Analysis → Interactions → Charge density difference** in the structure workbench. Calculate A − B or A − B − C on matching grids, cells and origins. Inspect signed isosurfaces and planar averages along the plane normal. Save DAT, CUBE or plots. | Read the first total density grid of [VASP CHGCAR](https://vasp.at/wiki/CHGCAR). Verify the field and density units of each [CUBE](https://h5cube-spec.readthedocs.io/en/latest/cubeformat.html). Positive means electron accumulation. Check fragment positions, potentials and charges. Up to 24 million points and 64 MiB per difference CUBE export. |
| Find local environment changes | Under **Analysis → Structure → Local order & strain**, choose a frame, compare to a reference or scan a trajectory. Set neighbor cutoffs, color by template, Q₄/Q₆, strain or D²min, then inspect flagged frames or export per-site and framewise DAT. | [Conventional CNA](https://docs.lammps.org/compute_cna_atom.html) matches FCC, HCP, BCC and ICO. Temperature and cutoffs can change labels. Confirm phase transitions independently. [Local strain](https://www.ovito.org/docs/current/reference/pipelines/modifiers/atomic_strain.html) requires tracked atoms and at least three noncoplanar reference vectors. Confirm row order if IDs are absent. |
| Add error bars and save a reproducible figure | In **Plot studio → Error bars**, assign uncertainty columns or bounds with matching X values, or compute a mean with sample SD or SEM across replicates. Select **Plot package ZIP** and reopen the `.mathpc.zip` from Local. | Includes all plotted data from checked series, even outside manual axis limits, plus errors, style, SVG and SHA-256 checksums. Renaming a column keeps the link. Removing a source or reopening a package preserves existing errors until you explicitly choose new inputs. Review labels and data before sharing. Original files and login settings are excluded. Fonts may affect appearance. |
| Track structural evolution | In **Structure workbench → Analysis**, choose **Structure networks and evolution** or **Scan structure evolution**. Use display cutoffs or specify a uniform distance for a snapshot or frame range. | Identify molecules, chains, sheets and 3D frameworks by [periodic translation rank](https://doi.org/10.1103/PhysRevMaterials.3.034003). Count [Franzblau shortest-path rings](https://mushroomfire.github.io/mdapy/2.2/user-guide/analysis/rings/) and highlight components, rings and events. Hiding objects and displaying images only affect the view. Distance alone does not establish bond order. |
| Link bond events to thermodynamic series | Verify atom IDs or row order and choose the persistence in samples. Optionally select OUTCAR, CP2K output or `.ener`, or a LAMMPS log from the same folder. Confirm the run and step mapping. Unmatched samples stay blank. | Scrub up to six series to locate a structure. Lifetimes span first presence to first absence. Censored intervals do not enter the mean. Self and multiple-image contacts contribute to instantaneous counts only. Export DAT tables for frames, populations, atoms, bonds and events. |
| Review an MD sampling interval | Open **MD equilibration checks** from a scan or any of the three output analyzers. Inspect rolling means, drift, block SEM and autocorrelation. Return to the corresponding frame or record. | The diagnostic uses an [effective sample size heuristic](https://pymbar.readthedocs.io/en/master/timeseries.html) with drift and split-mean checks. Verify candidates across several quantities. Short, incomplete, uneven or drifting series may yield no candidate. |
| Compare phases at pressure | Files or Local → Case summary → **Phase stability** | Read static or relaxed cases, or paste phase, pressure, volume and energy. For cell totals put the atom count in column 5. A blank pressure cell in a tab-separated table selects E–V fitting. Verify per-cell or per-atom units, composition, energy convention and the role of [PSTRESS](https://vasp.at/wiki/PSTRESS). Compare E–V, H–P, ΔH and volume, fit a third-order Birch–Murnaghan equation and inspect cases near crossings. Export DAT. Static enthalpy comparisons stay inside the shared pressure interval. |
| Prepare VASP inputs | Structure workbench → Export → **Generate VASP inputs** | Preview static SCF, position or cell relaxation, applied pressure, NVT, NVE, DOS, non-SCF bands or Γ phonons for the working copy. Check [k meshes and paths](https://vasp.at/wiki/KPOINTS), constraints, moments and potential order. The local ZIP contains INCAR, KPOINTS, POSCAR, POTCAR.spec and a checklist. Supply your licensed [POTCAR](https://vasp.at/wiki/POTCAR), check convergence and supply CHGCAR when required. |
| Locate imaginary modes | Open [Phonopy output](https://phonopy.github.io/phonopy/output-files.html) such as `band.yaml`, `mesh.yaml`, `qpoints.yaml`, `total_dos.dat` or `projected_dos.dat`, or choose **Phonons and dynamical stability** in VASP analysis | Inspect sampled frequencies and vibrational DOS. Save frequency or displacement DAT. Playback needs eigenvectors, geometry and the appropriate mass information. Verify the primitive structure before attaching a companion file. OUTCAR covers Γ of its own cell. Imaginary-mode animation illustrates displacement directions. |
| Compare orbital contributions and fit masses | Open [PROCAR](https://vasp.at/wiki/PROCAR), EIGENVAL or DOSCAR → **Orbital colors** or **Directional mass** | Group projections by element, site, range and orbital. Click a band to read the DOS at its energy, or click the DOS to mark intersections. Fit at the VBM, CBM or a selected sample using a single verified line-mode KPOINTS segment and matching structure. Review direction, band order, curvature and residuals. Export weights or fit details as DAT. |
| Slice and annotate | Structure workbench → Display → **Slice and inspect** or **Figure annotations** | Use Miller indices or a Cartesian normal to retain one side or a slab. Each periodic site is filtered by its center. A bond needs both ends visible. Slicing leaves structure data intact. Attach labels, arrows, dashed lines, angle arcs, a scale bar or a magnifier to the view or atoms. Prefer orthographic projection for scale measurements. |
| Make a structure movie | Structure workbench → Export → **Movie** | Rotate the current view, play a trajectory or combine both. Set the frame interval, camera path, zoom, timestamps, resolution and rate. Preview and save [WebM](https://www.webmproject.org/docs/container/) or [APNG](https://www.w3.org/TR/png-3/) with optional APNG transparency on this PC. Confirm consistent atom order if IDs are unavailable. |
| Assemble plots and structure insets | Plot studio or structure image export → **Figure layout** | Combine up to six panels with shared typography, legend style, numbering and compatible axis ranges. Select a data point to load a matching OUTCAR, CP2K or LAMMPS frame or insert a manual snapshot. Phase crossings use a nearby calculated structure. Insets initially avoid data where possible. Drag one to reposition it or choose **Find space** after changing the layout. SVG and PDF retain vector curves and embed PNG structures. Save a draft locally to work across windows. Reopen sources to read new frames. |
| Compare and sync folders | Files → **Two panes** | Select a local or remote folder on the left and a remote folder on the right. Compare names, sizes and times, then optionally recurse, check SHA-256 or compare text. Review each copy direction and approve replacements separately. Sync writes to the selected destinations and keeps extra files on either side. Stopping leaves completed items in place. |
| Check dependent jobs | Jobs → **Calculation workflow**, Settings → Reminders & background checks → **Windows job alerts** | Review dependencies, scripts, convergence evidence and new outputs before confirming a batch of ready jobs. Your scripts handle [CONTCAR](https://vasp.at/wiki/CONTCAR) or CHGCAR transfers between folders. Optional alerts monitor watched Slurm or PBS jobs on the connected server. Enable background checks separately to keep polling when minimized. |
| Resolve remote text edits | Files → Open a remote file in the editor | Highlight VASP, CP2K, LAMMPS or shell syntax. Ctrl+G jumps to a line or parameter, Ctrl+F finds text and Ctrl+S saves. Compare outside changes side by side and resolve conflicting sections in the draft before saving to the remote server. |
| Inspect and edit structures | Open a recognized structure file | Trajectories, supercells, bulk atom operations, working-copy sessions, before-and-after comparison, and a searchable task panel (Ctrl+K). XYZ, LAMMPS and VASP notices flag missing atom IDs, uncertain units or incomplete frames. If reading stops, expand the notice to see the original diagnostic. |
| Control periodic images | Structure workbench → Display → Periodic | Boundary thresholds, selective retention with automatic bonds, and symmetry selection including visible images |
| Visualize constraints | Structure workbench → Display → Markers | Adjustable constraint rings, automatic liquid level, and optional tint for bonds and partly fixed atoms |
| Build doped structures | Structure workbench → Edit → Doping | Manual substitutions, reproducible variants, symmetry and reference exclusions, highlighted previews, POSCAR and ExtXYZ ZIP |
| Light a structure | [Display → Material](docs/user-guide.en.md#appearance) | Ten finishes, five lighting styles, adjustable highlights and contact shadows, and depth of field across atoms and bonds |
| Prepare a figure | [Export → Image](docs/user-guide.en.md#images) | Exact-size PNG and TIFF, editable SVG and desktop PDF. Preview the vector rendering first |
| Analyze structures and trajectories | Structure workbench → Analysis | Compare structures and study motion, diffusion, and local interactions. Check the elements and counts used in an MSD calculation or read cumulative coordination at the labeled radius. |
| Inspect VASP output | Open OUTCAR or a case's electronic analysis | Energies, temperature, forces, moments, bands, DOS, work functions, and DAT |
| Inspect CP2K output | Right-click the actual output → CP2K analysis | Time series, matching PDB/XYZ frames, restart comparisons, NEB, vibrations, and free energy |
| Compare CP2K stresses | CP2K analysis → Data sources → Attach a .stress file | Plot FORCE_EVAL and MOTION separately. In MD, [MOTION stress](https://lists.cp2k.org/archives/cp2k-user/2022-August/017335.html) can include kinetic and constraint contributions. DAT uses `sxx` for the main log and `fileSxx` for .stress, both in GPa. |
| Inspect LAMMPS output | Open log.lammps or right-click any transcript → LAMMPS analysis | Incremental reads beyond 64 MiB, full reread, source lines, thermo plots, column mapping, DAT export and linked structures |
| Plot LAMMPS atom properties | Open a text dump → Structure workbench → Analysis → LAMMPS per-atom property history | Signed components and custom columns, force magnitude and speed, statistics by atom group, type or molecule, and selected curves in DAT |
| Prepare CP2K input | Structure workbench → Export | Imported cell optimization and MD print settings, grid starting values, KIND-specific potential files and library checks, PBE0/HSE06 and ADMM presets, modular ZIP, templates, and restart checks |
| View Multiwfn results | Structure workbench → Analysis → Electronic structure results (Multiwfn) | Charges, QTAIM, bond orders, weak-interaction isosurfaces, and scatter plots |

The guide gives menu paths, steps, screenshots, and expected outputs. [Read the English illustrated guide](docs/user-guide.en.md)

![CP2K basis set and pseudopotential preflight by KIND, with English controls](docs/images/183-cp2k-kind-library-en.png)

## Built-in materials analysis

| Start with | What to inspect | Walkthrough |
| --- | --- | --- |
| OUTCAR or ELASTIC_TENSOR.in | Stiff and compliant directions, transverse limits, signs and stability checks | [Elastic response](docs/user-guide.en.md#elastic) |
| band.yaml with eigenvectors or force constants | Atomic motion, participation and ambiguous branch matches | [Phonons and QHA](docs/user-guide.en.md#phonons) |
| COHPCAR.lobster or a localized Hamiltonian | Bonding and antibonding contributions, shared contacts and A − B by distance | [COHP groups](docs/user-guide.en.md#cohp) |

![Selecting a loading direction on the elastic surface and reading the transverse range](docs/images/v230-elastic-space-en.png)

[Follow a case and review a batch](docs/user-guide.en.md#workflows) · [Analyze structural changes and compose a figure](docs/user-guide.en.md#figures) · [Prepare VASP inputs and inspect bands](docs/user-guide.en.md#vasp-project)

Choose a case folder in **Local** or **Files**, then **Materials analysis**. In a structure window use **Analysis → Interactions → Bonding, bands and thermodynamics**. Pick an atom or bond first to find a matching projection or periodic contact. Check the reference cell and site order before attaching results. The highlights leave the working copy and source files unchanged.

Choose **Read results** for existing curves or **Calculate** for the built-in tools. The workbench processes the selected inputs locally and sends intensive calculations to background workers. No external analysis executable is launched. Reading remote inputs uses the existing connection. Saving DAT, images and ZIP bundles writes to a local destination. Generating inputs does not run DFT, upload a file or submit a job.

| Goal | Inputs and actions | Checks and outputs |
| --- | --- | --- |
| Bands and DOS | Read BAND, PBAND, reformatted bands, KLABELS or DOS tables. Alternatively, choose EIGENVAL or PROCAR with KPOINTS and an energy reference, or read DOSCAR. | Compare orbital and site contributions, inspect sampled edges, integrate a window and export DAT. Gaussian DOS uses a weighted mesh. A line path cannot establish the full Brillouin-zone gap. |
| Reciprocal space | Choose a cell and KPATH.in or enter fractional waypoints. Check the first Brillouin zone and path before saving. | Export paths and optional SCF and band input templates. Check the basis, convergence and potential order. No pseudopotentials are included. |
| Bulk elasticity | Choose **VASP analysis → Elastic properties** or **Electrons and elasticity → Calculate → Elastic tensor and directional moduli**. Read an OUTCAR or a [VASPKIT](https://vaspkit.com/tutorials.html) `ELASTIC_TENSOR.in` matrix, or paste six rows. Confirm GPa or kbar and the shear order. | Check the [VASP tensor type](https://vasp.at/wiki/Phonons_from_finite_differences) and positive definiteness before interpreting the [Voigt, Reuss and Hill averages](https://docs.materialsproject.org/methodology/materials-methodology/elasticity). Plot Young’s modulus, shear modulus, Poisson’s ratio and linear compressibility by direction. Export the matrix, summary and directional data. The stability check assumes a 3D solid at zero initial stress. |
| 3D elastic response | Open **3D response** for a positive-definite bulk tensor. Rotate the surface, pick a visible point or enter a Cartesian load direction n. Compare Young’s modulus E, linear compressibility β and the [transverse limits of shear modulus G and Poisson’s ratio ν](https://arxiv.org/abs/cond-mat/0606810). | Each G or ν limit has its own transverse m, perpendicular to n. Mixed signs use a colored unit sphere. Compare a coarse grid with 866, 3,458 or 9,602 samples. Global extrema may fall between samples. Save a PNG or DAT of directions, selected response, extrema or refinement changes. |
| Bonding | Read ICOHPLIST.lobster, COHPCAR.lobster and optional lobsterout. To calculate, supply an orthogonal Wannier Hamiltonian (`*_hr.dat`), matching structure, orbital-to-site mapping and Fermi energy. Keep matching `*_wsvec.dat` alongside it when applicable. | Check center assignments, spin multiplicity and lattice translations. Select a bond or orbital pair, switch COHP sign for display and export integrals. Results depend on the localized basis. The workbench does not reconstruct LOBSTER's PAW projections from WAVECAR. |
| Compare bonds | In **Bonds and COHP → Group analysis**, filter total bond curves by site, pair or length, choose the spin channel and set an energy window relative to EF. | Compare [bonding and antibonding contributions](https://digimatchem.github.io/LobsterPy/fundamentals/index.html) before and after cancellation. Rank the bonds, locate a periodic contact and save the group spectrum, integrals or ranking. Reverse records count once when translations and spectra agree. With unknown translations only record counts are available. |
| A/B comparison | Choose **Bonds and COHP → A/B comparison**. Edit the example split for one snapshot by element pair, record IDs, site sets, endpoint rule and length. Use the same spin and energy window. Keep shared contacts in each group or exclude them from both. | Compare sums or per-bond means, then inspect A − B. **Binned statistics** groups by element pair and/or length in left-closed, right-open intervals. Bins integrate bonds separately. Missing groups have no difference, and singletons have no sample deviation. Save DAT for curves, membership, integration, bins and aligned differences. |
| Phonons | Prepare displaced supercells. Load phonopy_disp.yaml with matched static vasprun.xml files, type-1 FORCE_SETS or text FORCE_CONSTANTS. Use mesh.yaml for an existing mesh. | Inspect residuals, dispersion, mode motion, vibrational DOS, free energy, entropy and heat capacity. Full primitive-cell BORN tensors give a directional correction at Γ only. Check imaginary modes and the excluded frequency range before interpreting thermal curves. |
| Mode participation | In **Phonons and dynamical stability → Participation**, use band.yaml, mesh.yaml, qpoints.yaml or a vibrational OUTCAR with eigenvectors. For computed modes choose **Motion and participation**. | Compare site, element and Cartesian contributions using [mass-adjusted displacements](https://phonopy.github.io/phonopy/formulation.html) or eigenvector power. Inspect near-degenerate modes together at one q point. Highlight sites or export the contributions and individual [participation ratios](https://alamode.readthedocs.io/en/latest/anphondir/formalism_anphon.html). Equal contributions from every site give PR = 1. |
| Trace a mode | In **Phonons and dynamical stability → Trace branch**, start at a q point and mode in a band.yaml with eigenvectors or a computed dispersion path. Follow one [eigenvector-based connection](https://phonopy.github.io/phonopy/setting-tags.html#band-connection) in both directions within the same continuous segment. | Inspect the best and next-best squared overlaps, frequency, whole-cell PR and element or site weights along X, Y and Z. Select a point to animate it. Near degeneracy, weak or ambiguous matches need review. Later points inherit warnings. Export the trace and flags as DAT. Meshes, isolated q points and Γ-only files have no path to follow. |
| Thermal expansion | Read thermal_properties.yaml or QHA tables. For a local fit pair e-v.dat with at least five indexed POSCAR and thermal_properties.yaml files, e.g. POSCAR-1 and thermal_properties.yaml-1. | Match cells and temperature grids. Compare Vinet and third-order Birch–Murnaghan fits at the chosen pressure. Inspect sampled equilibrium volumes before using derivatives. |

<details>
<summary>Development history and examples</summary>

[2.5.0 source changes](CHANGELOG.md#source-250-en) · [2.4.4 source changes](CHANGELOG.md#source-244-en) · [2.4.3 source changes](CHANGELOG.md#source-243-en) · [2.4.2 source changes](CHANGELOG.md#source-242-en) · [Number atoms, check recipes and choose water and salt counts](docs/user-guide.en.md#modeling-242) · [2.4.1 source changes](CHANGELOG.md#source-241-en)

</details>

## Run or build

Start the installed app from the Start menu. For the portable edition, extract all files together and run `MatHPC-Workbench.exe`. Quit from the tray before upgrading. The editions have separate data folders by default. [Read about installation, uninstallation and retained data](docs/user-guide.en.md#upgrade).

To build, install JDK 11 or newer and Node.js 22 or newer on Windows. Extract an Electron Windows runtime, then adapt and run these PowerShell commands.

```powershell
$env:ELRUN = 'C:\tools\electron-runtime'
$env:RDT_PACKAGE_OUT = Join-Path $PWD 'build-desktop-release'
Remove-Item Env:RDT_DATA -ErrorAction SilentlyContinue
node tools/build_desktop.js
node tools/test_package.js
```

When sourcing Electron from a previous desktop package, set `RDT_ELECTRON_EXE` to the executable it contains. Use `MatHPC-Workbench.exe` for current packages or `RemoteDrive-Term.exe` for older packages. The build output launches with `MatHPC-Workbench.exe`.

For an installable build, start with a clean, committed checkout and the tested portable tree above. Use [NSIS 3.13](https://nsis.sourceforge.io/) and place the Windows x64 HotSpot JRE and `OpenJDK21U-jdk-sources_21.0.13.1_2.tar.gz` from [Temurin 21.0.13.1+2](https://github.com/adoptium/temurin21-binaries/releases/tag/jdk-21.0.13.1%2B2) in the same directory. The builder checks both SHA-256 values and copies the corresponding source archive to the release directory.

```powershell
git rev-parse HEAD | Set-Content -Encoding ascii -LiteralPath (Join-Path $env:RDT_PACKAGE_OUT 'RELEASE-COMMIT.txt')
$env:RDT_MAKENSIS = 'C:\tools\nsis-3.13\makensis.exe'
$env:RDT_JRE_ARCHIVE = 'C:\tools\java\OpenJDK21U-jre_x64_windows_hotspot_21.0.13.1_2.zip'
$env:RDT_INSTALLER_OUT = Join-Path $PWD 'build-install-local'
node tools/build_installer.js
```

Use `tools/test_installer.ps1 -Setup <installer-path> -Portable <portable-directory>` in 64-bit PowerShell on a separate Windows test account without a registered copy. This test installs, upgrades and uninstalls the app, checks file hashes and exercises retention of synthetic data. Publish the [matching Java sources](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.5.2/OpenJDK21U-jdk-sources_21.0.13.1_2.tar.gz) and [its SHA-256](https://github.com/gchenustc/MatHPC-Workbench/releases/download/v2.5.2/OpenJDK21U-jdk-sources_21.0.13.1_2.tar.gz.sha256) alongside the installer.

Run the parser tests and the isolated renderer regression. The renderer uses local Edge and a loopback fixture with synthetic files and connections.

```powershell
node --test tools/test_cp2k_output.js tools/test_structure_workbench.js tools/test_multiwfn_results.js
node tools/test_structure_live.js 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
```

## Connection data

The repository starts with an empty connection configuration. Add your servers in the app. Keep accounts, credentials, SSH keys, history, and calculation data in your own environment. The default desktop data path is `resources/app/runtime/data`.

Users manage VASP, CP2K, and Multiwfn installations and their licensing separately. This repository provides the viewer, parsers, and workflow interface. [Third-party notices](THIRD_PARTY_NOTICES.md) · [Maintenance handoff](HANDOFF.md)

## Citations and acknowledgments

### Multiwfn

We thank Tian Lu, Feiwu Chen, and the Multiwfn developers for the wavefunction analysis software, documentation, and examples. MatHPC Workbench reads Multiwfn charges, QTAIM topology, bond orders, and weak-interaction grids and associates them with a structure. [Official Multiwfn website](https://www.umsyar.com/multiwfn/)

The CP2K input builder uses the Multiwfn generator’s 350 / 50 Ry setting as a reference for its standard grid starting values.

When using Multiwfn for research results, cite both software papers. See *How to cite Multiwfn.pdf* in the distribution for method-specific papers. [Official citation instructions](https://www.umsyar.com/multiwfn/download.html)

1. Tian Lu and Feiwu Chen. “Multiwfn: A multifunctional wavefunction analyzer.” *Journal of Computational Chemistry*, **33**, 580–592 (2012). [DOI 10.1002/jcc.22885](https://doi.org/10.1002/jcc.22885)
2. Tian Lu. “A comprehensive electron wavefunction analysis toolbox for chemists, Multiwfn.” *The Journal of Chemical Physics*, **161**, 082503 (2024). [DOI 10.1063/5.0216272](https://doi.org/10.1063/5.0216272)

### VASP

We thank the VASP developers for the Vienna Ab initio Simulation Package and its documentation. MatHPC Workbench reads VASP structure and output files, including VASP 5.4.4 OUTCAR files. VASP itself is licensed separately. [VASP website](https://vasp.at/) · [VASP documentation](https://vasp.at/documentation/) · [Official citation guidance](https://vasp.at/learn/papers/)

- G. Kresse and J. Furthmüller, *Phys. Rev. B* **54**, 11169–11186 (1996). [DOI](https://doi.org/10.1103/PhysRevB.54.11169)
- G. Kresse and J. Furthmüller, *Comput. Mater. Sci.* **6**, 15–50 (1996). [DOI](https://doi.org/10.1016/0927-0256(96)00008-0)
- For PAW calculations, G. Kresse and D. Joubert, *Phys. Rev. B* **59**, 1758–1775 (1999). [DOI](https://doi.org/10.1103/PhysRevB.59.1758)

### Electronic structure and chemical bonding

The local readers and calculations are independent implementations. Please cite the methods and software that generated your data.

- [VASPKIT](https://vaspkit.com/) documents its [band and DOS tables](https://vaspkit.com/tutorials.html). V. Wang et al., *Comput. Phys. Commun.* **267**, 108033 (2021). [DOI](https://doi.org/10.1016/j.cpc.2021.108033)
- COHP was introduced by R. Dronskowski and P. E. Blöchl (1993). [Original paper](https://doi.org/10.1021/j100135a014). For [LOBSTER](https://schmeling.ac.rwth-aachen.de/cohp/index.php?menuID=6) results see S. Maintz et al. (2016). [DOI](https://doi.org/10.1002/jcc.24300)
- [Wannier90](https://wannier.org/) documents [real-space Hamiltonians and translations](https://wannier90.readthedocs.io/en/latest/user_guide/wannier90/files/). G. Pizzi et al. (2020). [DOI](https://doi.org/10.1088/1361-648X/ab51ff)

### Phonopy and numerical methods

We thank [Phonopy](https://phonopy.github.io/phonopy/) for documenting its output and [mode animation convention](https://phonopy.github.io/phonopy/setting-tags.html). Phonopy also generated independent test spectra. Please follow the [project's citation guidance](https://phonopy.github.io/phonopy/citation.html) when using its results. See the [formulas for the dynamical matrix and thermal properties](https://phonopy.github.io/phonopy/formulation.html).

- A. Togo, L. Chaput, T. Tadano, I. Tanaka. *J. Phys. Condens. Matter* **35**, 353001 (2023). [DOI 10.1088/1361-648X/acd831](https://doi.org/10.1088/1361-648X/acd831)
- A. Togo. *J. Phys. Soc. Jpn.* **92**, 012001 (2023). [DOI 10.7566/JPSJ.92.012001](https://doi.org/10.7566/JPSJ.92.012001)

The [VASP finite-difference guide](https://vasp.at/wiki/Phonons_from_finite_differences) describes the mode tables. See the [mass-corrected vector example](https://vasp.at/wiki/Improved_dimer_method) and the [effmass discussion of parabolic fits](https://effmass.readthedocs.io/en/latest/Implementation.html). MatHPC fits a local quadratic with a free linear term. We thank [ASE](https://docs.ase-lib.org/_modules/ase/eos.html), [NumPy](https://numpy.org/) and [SciPy](https://docs.scipy.org/doc/scipy/reference/generated/scipy.optimize.minimize_scalar.html) for tools used in independent equation-of-state checks. The desktop performs these analyses locally without Python.

### CP2K and Moyo

We thank the CP2K developers. MatHPC Workbench uses the CP2K input reference for its parameter catalog and CP2K 9.1 output to validate analysis workflows. See your calculation's `REFERENCES` for the methods you used. [Official CP2K website](https://www.cp2k.org/) · [Official citation guidance](https://manual.cp2k.org/trunk/getting-started/foreword-and-faq.html)

1. T. D. Kühne et al. “CP2K: An electronic structure and molecular dynamics software package – Quickstep: Efficient and accurate electronic structure calculations.” *The Journal of Chemical Physics*, **152**, 194103 (2020). [DOI 10.1063/5.0007045](https://doi.org/10.1063/5.0007045)
2. M. Iannuzzi et al. “The CP2K Program Package Made Simple.” *The Journal of Physical Chemistry B*, **130**, 1237–1310 (2026). [DOI 10.1021/acs.jpcb.5c05851](https://doi.org/10.1021/acs.jpcb.5c05851)

We thank Kohei Shinohara and the Moyo contributors. The structure workbench uses Moyo to identify crystal symmetry, standardize cells, and find the parent-cell operations used in doping. The maintainer’s `dope` script and its use of pymatgen `StructureMatcher` informed the variant-generation workflow. [Official Moyo website](https://spglib.github.io/moyo/) · [Official Moyo citation guidance](https://github.com/spglib/moyo#how-to-cite-moyo-and-its-interfaces) · [Official pymatgen documentation](https://pymatgen.org/pymatgen.core.html)

1. Kohei Shinohara. *moyo: A fast and robust crystal symmetry finder, written in Rust*. Figshare software record (2026). [DOI 10.6084/m9.figshare.31081162.v1](https://doi.org/10.6084/m9.figshare.31081162.v1)

### LAMMPS

We thank the LAMMPS developers and contributors. MatHPC Workbench reads LAMMPS outputs using the published thermo, dump, and data conventions. [Official LAMMPS website](https://www.lammps.org/) · [Output documentation](https://docs.lammps.org/Howto_output.html) · [Citation guidance](https://www.lammps.org/about/citing/)

A. P. Thompson et al. *Computer Physics Communications* **271**, 108171 (2022). [DOI 10.1016/j.cpc.2021.108171](https://doi.org/10.1016/j.cpc.2021.108171)

### Other open-source projects and tools

We thank the maintainers and contributors of these projects. Argos Translate helped prepare the English catalog offline. The desktop uses the bundled catalog. [Third-party notices](THIRD_PARTY_NOTICES.md)

| Project | Use | Official website |
| --- | --- | --- |
| Electron | Windows desktop runtime | [electronjs.org](https://www.electronjs.org/) |
| OpenJDK | Java runtime and compiler | [openjdk.org](https://openjdk.org/) |
| Node.js | Build and test tooling | [nodejs.org](https://nodejs.org/) |
| mwiede JSch | SSH/SFTP connections | [Official repository](https://github.com/mwiede/jsch) |
| Bouncy Castle | Java cryptography | [bouncycastle.org](https://www.bouncycastle.org/) |
| xterm.js and Fit addon | Terminal rendering and resizing | [xtermjs.org](https://xtermjs.org/) |
| PDF.js | PDF preview | [Official website](https://mozilla.github.io/pdf.js/) |
| Argos Translate | Offline translation catalog preparation | [Official repository](https://github.com/argosopentech/argos-translate) |

### LAMMPS bonds and metadata

In the structure workbench, Display > Bonds lets you prefer the file bond topology or explicitly switch to distance-based bonds. LAMMPS bond length labels are shown by default and the preference is remembered. Confirmed per-file unit and element mappings follow later frames and are restored on reopening the same file version. Literal, unambiguous companion input or log files may fill missing metadata; mass-based element candidates are advisory only. A corrupt bond table does not prevent opening the geometry.

### Research workflows

- **Job diagnosis** separates scheduler state from observed output progress. Inspect the last simulation step, timestamp, original source and the reason for any stall or access warning.
- **Restart preview** compares the reached step with the available checkpoint evidence. It previews a new directory and the work that would be repeated; it does not write remote files or submit jobs.
- **Case comparability** separates rows that cannot safely share a comparison. Incomplete evidence stays visible and is not treated as a compatible result.
- **Local > Stitch trajectories** previews LAMMPS text-dump seams and writes a separate local result. Review gaps or conflicting overlaps before exporting.
- **Case timeline > Research handoff** previews a local ZIP with an anonymized report and a checksum manifest. Private connection details and original files are not copied by default.

## Local structure and VASP workflows

Open the Structure workbench to preview adsorption candidates, match two periodic slab lattices, or compare independently saved structures by element and distance. Geometric candidates do not predict adsorption energies. For interfaces, review strain, the fixed side, overlap and physical boundary conditions before export. Geometric pairing flags ambiguity and does not infer atom identity.

Local and the tool finder provide VASP initial NEB paths and thermal corrections. NEB exports checked linear POSCAR images only, not input parameters or submitted jobs. The frequency tool separates adsorbate and ideal-gas models and keeps excluded or imaginary modes visible. The defect panel enumerates representative symmetry-inequivalent vacancy and substitution candidates; charge states and formation energies are not calculated.

Use **Settings > About > Check for updates** for the project's official stable GitHub releases. Startup checks are optional. **Update now** automatically chooses the portable ZIP or the installer for the current edition, shows progress, verifies the package, replaces program files in the current location, and offers a restart. Open editors, active transfers, or terminals prevent the app from closing. If GitHub rate-limits the API and a verifiable package cannot be found, the app offers the official release page without attempting an update.

## Feature directory and structure preparation

The **Features** sidebar page sits between **Transfers** and **Settings**. Expand a tool to see what it does and how to open it. Tools that require a structure, remote connection, or case show the prerequisite instead of pretending the context is already available.

- **Structure workbench → Edit → Modeling recipes:** replay an ordered slab, supercell, fixation, and adsorbate workflow on a working copy. Center the slab or place it at the bottom with vacuum above. Fix bottom or middle sites by layer count, atom percentage (round up to the next whole atom), or atom count. Vary one supported parameter across a batch, review each candidate, then save a recipe or geometry archive. Imported JSON is data, not executable code.
- **Structure workbench → Edit → Explicit water and electrolyte:** preview seeded H₂O placement with optional equimolar Na⁺/Cl⁻ pairs above a confirmed slab. Check thickness, clearances, contacts, and nominal density. The result is an unequilibrated geometry, not a force-field setup or equilibrated solution.
- **Structure workbench → Export → Structure preflight:** check the active structure against the chosen format and export settings. Review boundary conditions, close contacts, cell geometry, species order and format limits. Save the report independently. This is not an electronic-structure run or a guarantee of a valid calculation.

## Create a structure and carry results forward

- **Local → Structures and trajectories → New structure:** start with a blank cell or a Cu FCC, Fe BCC, or NaCl template. Search all 230 space groups, select the appropriate Hall setting/origin and enter independent sites. Preview in 3D, save CIF/POSCAR, or open a fully occupied structure in the workbench without saving. Partial occupancy requires CIF.
- **Phonons and dynamical stability → Mode animation:** select a q point and a mode with eigenvectors. Save a full illustrative cycle as GIF or WebM. An imaginary-mode animation shows a displacement direction, not a physical oscillation frequency.
- **Case summary → Adsorption energies:** select the matching clean slab, isolated gas molecule, and adsorbed VASP calculations. Compare only compatible candidates within the same coverage group and export per-molecule energies as DAT.
- **Jobs → Details → Calculation progress:** compare the scheduler's remaining wall time with an independent log estimate. A checkpoint candidate is not proof that a restart is possible. This panel never cancels or submits a job.
- **Local → Calculation file handoff:** check CONTCAR → static POSCAR or SCF CHGCAR → DOS, then confirm to save a local ZIP with a checksum manifest. The source is unchanged; no remote copy or submission is made.

## Structure data and follow-on calculations

- **New structure → Import from database:** search the [Crystallography Open Database](https://www.crystallography.net/cod/) by formula or ID. Review the CIF source before explicitly importing the expanded sites into a P1 copy. Save the original CIF separately when its disorder or size prevents editing.
- **Structure workbench → Analysis → Structure → Powder XRD:** simulate an ideal powder pattern from the active 3D-periodic cell. Overlay a local two-column experimental trace and inspect hkl. This is for comparison, not proof of phase identity or a refinement.
- **Edit → Modeling recipes:** set or sweep the cut offset in `[0,1)` to compare surface terminations. Check the selected layers, fixed sites and vacuum placement.
- **Local or Case summary → Custom reaction free-energy diagram:** enter G for each of 2–24 states or ΔG for each step. CHE correction and the CO₂RR template are optional. Export DAT or SVG; missing energies and kinetics are not inferred.
- **Slurm job details → Safe restart:** for a verified stopped VASP job, review the checkpoint, input list and changes before creating a new directory. Submission uses a separately confirmed fixed script and never touches the source directory. Other scheduler/engine cases remain preview-only.
