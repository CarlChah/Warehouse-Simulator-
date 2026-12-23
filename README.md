# Warehouse Simulator

Simulates one shift on a warehouse floor, in the browser. **[Open the live simulator](https://carlchah.github.io/Warehouse-Simulator-/)**, also at [gehirn.cc/warehouse-sim](https://gehirn.cc/warehouse-sim).

![Warehouse Simulator](docs/simulator.jpg)

## Run it

Use the live link above, or download the repo and open `index.html`. It is one self-contained page: no install and no server. The files you load stay in your browser.

## What it does

- **2D or 3D:** watch the same shift as a floor plan or as a live 3D warehouse. Turn, zoom, follow a picker or a truck, or play the guided tour. Daylight follows the simulated clock.
- **Traffic map:** see where people and vehicles travel, from blue (quiet) to red (busy).

- **Layout and crew:** choose the storage layout (single-deep, double-deep, a mix, or push-back), building size, dock doors, crew, shift and labor standards.
- **Orders and trucks:** run the average day, the peak day or any month, or several days in a row. When orders miss their trailer, it names the bottleneck.
- **Automation:** add AS/RS, robotic picking, autonomous forklifts, AMRs, pick-to-light and pallet shuttles, then compare headcount, capital and payback with the manual floor.
- **Your own data:** load an Excel or CSV file in the format of the files in `templates/`.

It opens with generated sample data for a generic consumer-goods distributor. Results are model estimates for comparing options, not quotes or achieved savings.

## Code

| Path | What it is |
|---|---|
| `index.html` | The built page |
| `build.js` | Builds `index.html` and `templates/` from the sources |
| `tools/warehouse/pages/sim.src.html` | The page: controls, floor view and dashboard |
| `tools/warehouse/src/engine.js` | The shift simulation: orders, trucks, people and vehicles |
| `tools/warehouse/src/site.js` | Building geometry: racks, dock, yard |
| `tools/warehouse/src/simdata.js` | Sample data, templates, file reader and seasonality |
| `tools/warehouse/src/costs.js` | Capital, labor and payback |
| `tools/warehouse/src/view3d.js` | The 3D floor, drawn with three.js |
| `tools/warehouse/src/xlsx.js` | Small Excel reader and writer |
| `tools/shared/` | Scorecard, design brief, file checks and navigation |
| `vendor/three.min.js` | three.js 0.188.0 (MIT), bundled from `vendor/three.entry.js` with esbuild |

After changing a source file, run `node build.js` (Node 18 or newer, no packages to install).
