# Warehouse Simulator

[![Tests](https://github.com/CarlChah/Warehouse-Simulator-/actions/workflows/test.yml/badge.svg)](https://github.com/CarlChah/Warehouse-Simulator-/actions/workflows/test.yml)

**Built for a distribution center or 3PL that keeps missing its ship times and has to choose: more people, a better way of working, or automation.**

Plug in your orders and your building, and watch the day run in 3D: every truck, person, vehicle and pallet. The simulator then runs the same days with each option, finds the smallest crew that meets your service level, and writes the business case: what doing nothing costs, what each option takes to start, when it pays back, and what could go wrong. **[Open the live simulator](https://carlchah.github.io/Warehouse-Simulator-/)**

![Warehouse Simulator](docs/simulator.jpg)

## Run it

Use the live link above, or download the repo and open `index.html`. It is one self-contained page: no install and no server. The files you load stay in your browser.

**In a hurry?** The first screen has a link straight to the finished business case for the sample. The days behind it were simulated beforehand, so it opens at once; press **Run again** to watch them run live, as your own data does. From there, **Watch it next to today** shows the difference in motion.

## How it works

### 1. Start with your data, your warehouse and your goal

Drop in an Excel or CSV export of your orders or products, or use the sample. Drop in an AutoCAD drawing (DXF) of the floor plan to get your own building, dock doors and racks, or say how pallets are stored. Then set how many people you have today, and how many orders must leave on time. If your file does not describe the warehouse, one click sizes a building, doors and crew for your volumes. The **Your data** tab then shows which products make the picks, how long stock would last, which pallets are slow and how much money sits in them, and what that means for the floor.

New to it? **Show me around** is a six-stop walkthrough on the real screen that teaches how to use the tool.

### 2. Watch the day run

- **In 3D or as a floor plan:** follow a picker or a truck, or color the floor by storage fill or traffic. On a slow computer the 3D picture lowers its own detail to stay smooth; the Key has the setting.
- **A dashboard with only what matters:** progress and projected finish by area, every departure against its cut-off, orders at risk, crew load, and one recommendation you can apply with a click.
- **Break something:** a reach truck fails, the wrapper jams, a rush order lands, a carrier comes early. Then call temps, move people or ask a trailer to wait, and see if the shift copes.
- **Change anything:** how many rows of single-deep and double-deep racks, doors, crew, picking method, walking route, pallet jacks, robots, labor standards. The same orders run again, so any difference comes from the change.

### 3. See what your warehouse needs

The **Improve** tab runs your days as they are, then the same days with four picking styles, better slotting and three levels of automation. For each one, and for all of them together, it finds the smallest crew and the equipment that still meet your service level and get the day's pallets into the racks. About 180 whole shifts run in the background, in a minute or two.

![The Improve tab: today, then picking style, slotting, automation and what the warehouse needs](docs/improve.jpg)

On the sample data, 26 people ship 76% of the orders on time today, and it would take 28 to reach 99% by working the same way. With wave picking, the shortest walking route, longer pallet jacks and 543 products moved to better places, 23 people do it, for 11% less a day than today.

The list of moves can be downloaded, setups can be compared side by side over 1, 5 or 10 days, and a report prints the result. Other tabs go deeper into the dock, storage layouts, twelve months of seasonality, and the payback of automation.

### 4. Take the decision to your boss

The **Business case** tab turns those runs into one decision, on screen and on paper.

![The Business case tab: what doing nothing costs, the options, the recommended one and when it pays back](docs/case.jpg)

On the sample data:

| Option | On time | People | To start | Better than today, a year | Pays back in |
|---|---|---|---|---|---|
| Do nothing | 76% | 26 | $0 | | |
| Later pickups, every truck leaving half an hour later | 89% | 26 | $0 | $153K | at once |
| Overtime, starting an hour and a half earlier | 100% | 26 | $0 | −$130K | never |
| More people | 100% | 28 | $35K | $130K | 6 months |
| Better picking only, products where they are | 100% | 25 | $23K | $358K | 2 months |
| **Better picking and slotting** | **100%** | **23** | **$170K** | **$508K** | **5 months** |
| Crew with robots | 100% | 23 | $1.20M | $453K | 3.1 years |
| Better picking, then robots | 100% | 19 | $1.32M | $759K | 1.9 years |
| Crane storage and robot arms | 99.7% | 3 | $39.72M | $462K | never |

**Watch it next to today** runs any of these options and today's warehouse side by side, on the same orders and by the same clock, with the missed trucks and the late charges counting up:

![Today's warehouse and the recommended one side by side at 1:23 PM: 30 orders have missed their truck in one, none in the other](docs/side-by-side.jpg)

Robots look good next to today. Next to better picking and slotting, their extra $1.15M takes almost five years to come back, so the advice is to change the way of working first. A crew only counts as enough when it also puts the day's pallets away: one that ships every order and leaves the dock full is not a saving. The tab also shows:

- **What to ask the carriers:** what later pickups are worth. In the sample, half an hour takes orders on time from 76% to 89% for free, and an hour to 93%. That is not the goal, but it is a phone call.
- **Until it runs:** what overtime would do from next week. In the sample, the same 26 people starting an hour and a half earlier ship 100% on time, but that costs $34K a month in extra pay and saves $23K in late charges. It is a stopgap, and the case says so.
- **If the numbers are off:** whether the same option still wins when late orders cost nothing or twice as much, equipment costs 30% more, or only half of the labor saving comes true.
- **When automation would win:** the price, the hourly pay or the number of shifts at which robots become the better choice. In the sample that is $860K for equipment priced at $1.31M, which is a number to take to a vendor.
- **If the day is harder:** each option on the busiest day of your peak month, with 20% more orders, and with people off sick or a crane down. In the sample, November needs 3 more people for the month, about $19K.
- **How much more you could take on:** how many orders each option can ship before they run late. In the sample, today's warehouse keeps 99% on time up to about 81% of its busiest day, and the recommended one up to about 101%. A 3PL can hold a new customer's volume against that before quoting a price, next to the running cost of each option per case.
- **What a late order has to cost:** when a fix costs more than it saves in late charges, the case says how much that is for every late order it prevents. Whoever signs can hold that against a refund, a second shipment or a lost customer.
- **What to do first:** steps by week or month, and the risks with a way to handle each one.

It prints on a few pages, and **Excel with formulas** saves the same case as a workbook: type a vendor's quote or another wage over the blue cells and the payback follows.

Every price is either published or marked as an assumption, and can be replaced with your own: [Walmart's 3% fine](https://www.supplychaindive.com/news/walmart-on-time-in-full-87-suppliers/550083/) for late cases, [SHRM's $5,475](https://www.shrm.org/mena/about/press-room/shrm-releases-2025-benchmarking-reports--how-does-your-organizat) to hire one person, [time and a half](https://www.dol.gov/agencies/whd/overtime) for overtime, [12 to 36 months](https://www.cisco-eagle.com/vector/3210/asrs-faqs) to build crane storage. Lost customers are not counted.

It opens with generated sample data for a generic consumer-goods distributor. Results are model estimates for comparing options, not quotes or achieved savings.

### Which businesses it fits

The day follows from the orders, so it looks different for each kind of site. These three have a test with made-up orders (`node tests/engine.js parcel`, `node tests/engine.js pallets`):

| Site | A day of orders | What the floor does |
|---|---|---|
| Consumer goods distributor, the sample | 114 orders of many cases | Cases are picked onto pallets for 14 trailers |
| Online shop, or the 3PL that ships for it | 1,120 parcels of an item or two | Parcels for one carrier share a pallet: 21 pallets, one outbound door, 11 people on the floor. Costs are shown per order. Packing stations are not simulated |
| Bottler or other maker of bulk goods | 32 customers, 536 full pallets | Seven reach trucks work by departure and fill 23 trailers |

## Is it realistic?

People, trucks and pallets move on the floor twice a second, and the time for each task can be changed. The **Is this realistic?** button runs the whole day of your setup and puts it next to published figures. The sample day:

| | This day | Published | Source |
|---|---|---|---|
| Cases a picker picks an hour, while on a trip | 122 | 100 to 175 | [Lucas Systems](https://www.lucasware.com/warehouse-order-picking-introduction/what-is-case-picking/), [Carter & Burgess](https://www.cisco-eagle.com/blog/2014/02/12/quick-guide-to-order-picking-methods-productivity), [ASCM](https://www.optioryx.com/blog/improving-warehouse-picking-performance) |
| Picking time spent travelling | 42% | 50 to 55% | [Bartholdi and Hackman](https://www.informs-sim.org/wsc17papers/includes/files/263.pdf), [Axioms 2023](https://www.optioryx.com/blog/improving-warehouse-picking-performance) |
| Pallets a reach truck moves an hour | 34 | about 32 | [Carter & Burgess](https://www.cisco-eagle.com/blog/2014/02/12/quick-guide-to-order-picking-methods-productivity) |
| Loads a stretch wrapper turns out an hour | 24 | 20 to 25 | [Uline](https://www.uline.com/Product/Detail/H-1675/Stretch-Wrap-Machines/Uline-Semi-Automatic-Stretch-Wrap-Machine), [Lantech](https://www.lantech.com/product/q250/) |
| Dock to stock | 0.9 h | under 3.1 h at the best sites | [WERC 2026](https://www.yale.com/4a4034/globalassets/coms/yale/north-america/documents/white-papers/yal-1558_werc2026updates_improvingdcmetricswhitepaper.pdf) |
| Trucks kept over two hours | 0% | 9.9% of stops | [ATRI](https://www.truckinginfo.com/10227983/truck-driver-detention-study-shows-some-improvement) |

Breaks, battery swaps, crowded aisles, empty pick faces and late trucks are part of the day. Damaged goods, inspection holds and missing paperwork are not, which is why pallets reach their racks sooner than at most sites.

### Match it to your own warehouse

Published figures are a start; your own reports are better. In the same place, type what you measure: cases a picker picks an hour, pallets a reach truck moves an hour, pallets a dock worker handles an hour. The simulator works whole days until its crew gets the same rates, in about ten seconds, and keeps that pace on the floor and in every what-if.

The share of orders you really shipped on time is never fitted. It is the check: if a sim that works at your pace misses about as many ship times as you do, you can trust it with the next question. Within 5 points it says so, and further apart it says what else to look at. The business case states the result for whoever signs.

![Match it to your warehouse: the measured rates, the pace that was found, and orders on time in the sim against the real ones](docs/match.jpg)

A test holds it to that: a made-up site with a hidden pace for each crew tells only its measured rates, and the simulator has to find the paces and the share of orders on time.

## Your data

Products or Orders is enough to start, as Excel or CSV, straight out of your system. Ready-made files are in `templates/`.

The columns are found by name and checked by what is in them. An export of orders with the usual column names of SAP, NetSuite, Oracle, Dynamics 365, Manhattan, Blue Yonder, Extensiv, Fishbowl, Shopify, ShipStation or Amazon loads as it is; `tests/exports.js` has one of each, with made-up rows and where the names come from. So do titles above the table, order numbers only on the first line of an order, day-first dates and decimal commas. When a name says nothing, the page shows the first rows of your file and asks which column is which.

| Sheet | One row per | Needed columns | Optional columns |
|---|---|---|---|
| Products | item | SKU, cases per day, order lines per day, cases per pallet | stock, pick location, pick type, units per case, case weight, value per case, pallet height |
| Orders | order line | order number, SKU, quantity | unit, ship date, release time, carrier, description, category |
| Carriers | departure | carrier, cut-off time | type, share of orders, trailer arrival |
| Inbound | truck appointment | time | supplier, pallets, live or drop |
| Monthly | month | month, outbound cases | lines, inbound pallets, stock, working days |
| Settings | setting | setting, value | |

Orders of an item or two, as an online shop ships them, are treated as parcels: those for one carrier share a pallet and a trailer, and the case shows the cost per order. Packing stations and labels are not simulated, so the packers come on top; the page says so.

With an Orders sheet, cases and lines per day can stay blank: they are worked out from the orders. Two separate files work too: load the orders first, then your item list. On time is measured against the cut-off of each departure; when the file does not hold those times, the page says so and you type them in. Returns, blank rows and unknown items are skipped or filled in, and listed.

## Your building, from a drawing

Save the floor plan from AutoCAD as DXF (**Save As**, "AutoCAD DXF", or type `DXFOUT`) and drop it on the page. DWG files are a closed format that a web page cannot read; the page says so and explains how to save one as DXF.

| The drawing needs | What is recognized |
|---|---|
| Drawn to scale, in model space | Inches, feet, millimeters, centimeters, meters; a turned building is fine |
| Outer walls on a layer of their own | Names such as WALLS, BUILDING, OUTLINE |
| Racks as rectangles, lines or blocks, by row or by bay | RACKS, RACKING, STORAGE, PALLET; single-deep, double-deep and deeper, with cross-aisles and short rows |
| Dock doors along a wall | DOCK, DOORS, LEVELER; receiving or shipping from the name or a text next to them |
| Good to have | A text such as `32' CLEAR HEIGHT` |

The page shows the drawing with everything it found in color, and lists what it had to change. Layers with other names, the unit and the dock wall can be corrected there. `templates/sample_warehouse.dxf` is a drawing to try.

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
| `tools/warehouse/src/cad.js` | Reads a DXF drawing and finds the building, racks and dock doors in it |
| `tools/warehouse/src/simdata.js` | Sample data, templates, file reader and seasonality |
| `tools/warehouse/src/columns.js` | Finds which column is which in an export, and the row its table starts on |
| `tools/warehouse/src/slot.js` | Slotting: where products are today, and better pick locations worked out from past orders |
| `tools/warehouse/src/lab.js` | Whole days in the background: averages over several days, the what-ifs, and the search for the smallest crew that meets the service level |
| `tools/warehouse/src/case.js` | The business case: what each option costs, when it pays back, which one to choose, and how sure that is |
| `tools/warehouse/src/reality.js` | The published warehouse figures, their sources, and how a simulated day compares |
| `tools/warehouse/src/match.js` | Finds the pace of your crew from the rates you measure, and checks the sim against your orders on time |
| `tools/warehouse/src/fit.js` | Sizes a building, doors and crew from the data when the file does not describe the warehouse |
| `tools/warehouse/src/profile.js` | What the data says: fast and slow products, stock cover, product types, order shape and trends |
| `tools/warehouse/src/casebook.js` | The same case as an Excel workbook with live formulas |
| `tools/warehouse/src/costs.js` | Capital, labor and payback |
| `tools/warehouse/src/view3d.js` | The 3D floor, drawn with three.js |
| `tools/warehouse/src/detail.js` | How much detail the 3D floor draws, from the measured time per picture |
| `tools/warehouse/src/scenery3d.js` | What surrounds the 3D floor (sky, streets, truck court, trees, lamps) and the look of the pallet loads, all drawn from code |
| `tools/warehouse/src/xlsx.js` | Small Excel reader and writer |
| `tools/warehouse/known.js` | Runs the sample's business case once and keeps its simulated days (`src/known.txt`), so the page can answer at once |
| `tools/shared/` | Scorecard, one-page report and file checks |
| `tests/engine.js` | Runs whole simulated days with many setups and checks that stock, pallets and time add up |
| `tests/ui.js` | Clicks through the built page in a headless browser |
| `.github/workflows/test.yml` | Runs both on GitHub for every change |
| `vendor/three.min.js` | three.js 0.188.0 (MIT), bundled from `vendor/three.entry.js` with esbuild |

After changing a source file, run `node build.js` (Node 18 or newer, no packages to install). After a change to the simulation itself, also run `node tools/warehouse/known.js` (needs Playwright); until then the page leaves the old days out and runs the sample live.
