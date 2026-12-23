# Warehouse Simulator

[![Tests](https://github.com/CarlChah/Warehouse-Simulator-/actions/workflows/test.yml/badge.svg)](https://github.com/CarlChah/Warehouse-Simulator-/actions/workflows/test.yml)

What does a warehouse need to run efficiently and ship on time? Plug in your orders, describe the warehouse you have, and watch it run the day in 3D: every truck, person, vehicle and pallet. Then see what another picking style, better slotting or automation would change, and the smallest crew that still meets your service level. **[Open the live simulator](https://carlchah.github.io/Warehouse-Simulator-/)**

![Warehouse Simulator](docs/simulator.jpg)

## Run it

Use the live link above, or download the repo and open `index.html`. It is one self-contained page: no install and no server. The files you load stay in your browser.

## What it does

- **Start with your data, your warehouse and your goal:** drop in an Excel or CSV export (or use the sample), say who does the work, how pallets are stored and how many people you have today, and choose how many orders must leave on time. Everything can be changed while the day runs, from the bar above the floor.
- **"Show me around":** a six-stop walkthrough on the real screen that teaches how to use it, from loading your data to reading the answer. You can try each part as it is explained.
- **Watch it live, in 3D or as a floor plan:** turn, zoom, follow a picker or a truck, take the guided tour, or color the floor by storage fill or traffic.
- **Run the floor your way:** pick single orders, batches, zones or waves; walk an S-shape, return, largest-gap or shortest route; keep products where they are today, or place them by speed, by category or by what is picked together; one or two pallets a trip; lead-acid or lithium trucks; sick calls and new hires. Click a picker to see the rest of the route.
- **Break something and see if the shift copes:** a reach truck fails, the wrapper jams, a spill closes an aisle, a rush order lands, a carrier moves its pickup forward. Then step in: call temps, move a receiver to picking, or ask a trailer to wait. "Rough day" throws several at you.
- **A dashboard with only what matters:** the numbers a control room watches first, on one screen under the floor. Work progress by area with a projected finish, every departure against its cut-off, orders at risk, crew load, and one recommendation you can apply with a click. Pick the Floor, Dock or Manager view, or choose your own 6 numbers and 3 panels.
- **See what your warehouse needs:** the Improve tab runs your days as they are, then the same days with another picking style, better slotting and three levels of automation. For each one, and for all of them together, it finds the smallest crew and the equipment that still meet the service level you ask for (95 to 100% of orders on time). About 160 whole shifts run in the background, in a minute or two. On the sample data, 29 people ship 81% of orders on time today; 24 people ship all of them, for 16% less a day, once picking, slotting and the crew are right.
- **Better slotting, with the list of moves:** it learns from your orders which products are picked together and says which ones to move where, in order of what each move saves. On the sample data, moving 401 of 900 products cuts walking by 25%.
- **Compare setups side by side:** save up to four, or try a ready idea such as a second wrapper. Each one runs the same orders for 1, 5 or 10 days.
- **Go deeper:** dock timeline, storage layouts compared, 12 months of seasonality with a crew plan, and headcount, capital and payback of automation against the manual floor.
- **Your own data:** drop in an Excel or CSV export. Order history becomes real days you can replay, order by order. The file is checked and explained on the spot, and never leaves the browser.

It opens with generated sample data for a generic consumer-goods distributor. Results are model estimates for comparing options, not quotes or achieved savings.

## Your data

Products or Orders is enough to start. Ready-made files are in `templates/`, and column names from most warehouse systems are recognized.

| Sheet | One row per | Needed columns | Optional columns |
|---|---|---|---|
| Products | item | SKU, cases per day, order lines per day, cases per pallet | stock, pick location, pick type, units per case, case weight, pallet height |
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
| `tools/warehouse/src/slot.js` | Slotting: where products are today, and better pick locations worked out from past orders |
| `tools/warehouse/src/lab.js` | Whole days in the background: averages over several days, the what-ifs, and the search for the smallest crew that meets the service level |
| `tools/warehouse/src/costs.js` | Capital, labor and payback |
| `tools/warehouse/src/view3d.js` | The 3D floor, drawn with three.js |
| `tools/warehouse/src/xlsx.js` | Small Excel reader and writer |
| `tools/shared/` | Scorecard, one-page report and file checks |
| `tests/engine.js` | Runs whole simulated days with many setups and checks that stock, pallets and time add up |
| `tests/ui.js` | Clicks through the built page in a headless browser |
| `.github/workflows/test.yml` | Runs both on GitHub for every change |
| `vendor/three.min.js` | three.js 0.188.0 (MIT), bundled from `vendor/three.entry.js` with esbuild |

After changing a source file, run `node build.js` (Node 18 or newer, no packages to install).
