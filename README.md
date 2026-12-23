# Warehouse Simulator

Set up a warehouse, then watch it run a day in 3D. Every truck, person, vehicle and pallet is simulated, and the dashboard says whether the orders will make their trailers and what to change if not. **[Open the live simulator](https://carlchah.github.io/Warehouse-Simulator-/)**

![Warehouse Simulator](docs/simulator.jpg)

## Run it

Use the live link above, or download the repo and open `index.html`. It is one self-contained page: no install and no server. The files you load stay in your browser.

## What it does

- **Choose the setup first:** who does the work (a crew, a crew with robots, or cranes and robot arms), how pallets are stored, the kind of day, and sample data or your own. Everything can be changed while it runs, from the bar above the floor.
- **Watch it live, in 3D or as a floor plan:** turn, zoom, follow a picker or a truck, take the guided tour, or color the floor by storage fill or traffic.
- **Run the floor your way:** pick single orders, batches, zones or waves; walk an S-shape, return, largest-gap or shortest route; place products by speed, by category or at random; one or two pallets a trip; lead-acid or lithium trucks; sick calls and new hires. Click a picker to see the rest of the route.
- **Break something and see if the shift copes:** a reach truck fails, the wrapper jams, a spill closes an aisle, a rush order lands, a carrier moves its pickup forward. Then step in: call temps, move a receiver to picking, or ask a trailer to wait. "Rough day" throws several at you.
- **A dashboard with only what matters:** the numbers a control room watches first, on one screen under the floor. Work progress by area with a projected finish, every departure against its cut-off, orders at risk, crew load, and one recommendation you can apply with a click. Pick the Floor, Dock or Manager view, or choose your own 6 numbers and 3 panels.
- **Find the best setup:** say how many orders must leave on time and what may change. It runs 50 to 80 whole shifts in the background, adds help where work queues and trims it where people wait, then checks the finalists over five days. On the sample data it goes from 84% on time to over 99% while the day costs 14% less.
- **Compare setups side by side:** save up to four, or try a ready idea such as a second wrapper. Each one runs the same orders for 1, 5 or 10 days.
- **Go deeper:** dock timeline, storage layouts compared, 12 months of seasonality with a crew plan, and headcount, capital and payback of automation against the manual floor.
- **Your own data:** drop in an Excel or CSV export. Order history becomes real days you can replay, order by order. The file is checked and explained on the spot, and never leaves the browser.

It opens with generated sample data for a generic consumer-goods distributor. Results are model estimates for comparing options, not quotes or achieved savings.

## Your data

Products or Orders is enough to start. Ready-made files are in `templates/`, and column names from most warehouse systems are recognized.

| Sheet | One row per | Needed columns | Optional columns |
|---|---|---|---|
| Products | item | SKU, cases per day, order lines per day, cases per pallet | stock, pick type, units per case, case weight, pallet height |
| Orders | order line | order number, SKU, quantity | unit, ship date, release time, carrier |
| Carriers | departure | carrier, cut-off time | type, share of orders, trailer arrival |
| Inbound | truck appointment | time | supplier, pallets, live or drop |
| Monthly | month | month, outbound cases | lines, inbound pallets, stock, working days |
| Settings | setting | setting, value | |

With an Orders sheet, cases and lines per day can stay blank: they are worked out from the orders. Returns, blank rows and unknown items are skipped or filled in, and listed.

## Code

| Path | What it is |
|---|---|
| `index.html` | The built page |
| `build.js` | Builds `index.html` and `templates/` from the sources |
| `tools/warehouse/pages/sim.src.html` | The page: controls, floor view and dashboard |
| `tools/warehouse/src/engine.js` | The shift simulation: orders, trucks, people and vehicles |
| `tools/warehouse/src/events.js` | Problems during the shift and the ways to respond |
| `tools/warehouse/src/ops.js` | Shift control: work progress, projected finish, departures and orders at risk |
| `tools/warehouse/src/site.js` | Building geometry: racks, dock, yard |
| `tools/warehouse/src/simdata.js` | Sample data, templates, file reader and seasonality |
| `tools/warehouse/src/lab.js` | Whole days in the background: averages over several days, and the search for the best setup |
| `tools/warehouse/src/costs.js` | Capital, labor and payback |
| `tools/warehouse/src/view3d.js` | The 3D floor, drawn with three.js |
| `tools/warehouse/src/xlsx.js` | Small Excel reader and writer |
| `tools/shared/` | Scorecard, one-page report and file checks |
| `tests/engine.js` | Runs whole simulated days with many setups and checks that stock, pallets and time add up |
| `tests/ui.js` | Clicks through the built page in a headless browser |
| `vendor/three.min.js` | three.js 0.188.0 (MIT), bundled from `vendor/three.entry.js` with esbuild |

After changing a source file, run `node build.js` (Node 18 or newer, no packages to install).
