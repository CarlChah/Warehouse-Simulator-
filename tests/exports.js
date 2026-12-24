/* Exports of orders the way common systems name their columns. The rows are made up. The headers of Shopify, Amazon, ShipStation and Extensiv are the
   ones on their help pages (help.shopify.com/manual/orders/export-orders, developer-docs.amazon.com/sp-api/docs/order-reports-attributes,
   help.shipstation.com/hc/articles/360027685671, help.extensiv.com/en_US/transactions-reports); the others are the usual field names, which every
   site changes a little. Every file holds the same 30 orders of 4 lines, so they all have to come out the same. */
const day = 3, no = i => 1000 + (i >> 2), item = i => i % 40, qty = i => 1 + i % 9;
const EXPORTS = {
  NetSuite: [['Document Number', 'Date', 'Name', 'Item', 'Quantity', 'Ship Date', 'Ship Via'], i => [`SO${no(i)}`, '11/02/2026', 'Acme Stores', `ITM-${item(i)}`, qty(i), '11/03/2026', 'Ground']],
  'SAP delivery': [['Delivery', 'Sold-to party', 'Material', 'Item Description', 'Delivery quantity', 'Sales Unit', 'Pl. Gds Mvmnt Date', 'Route'], i => [`80${no(i)}`, '100023', `MAT-${item(i)}`, 'Widget', qty(i), 'CS', '03.11.2026', 'R0001']],
  'SAP field names': [['VBELN', 'POSNR', 'MATNR', 'ARKTX', 'LFIMG', 'VRKME', 'WADAT_IST', 'ROUTE'], i => [`80${no(i)}`, 10 * (1 + i % 4), `MAT-${item(i)}`, 'Widget', `${qty(i)}.000`, 'CS', '20261103', 'R0001']],
  Shopify: [['Name', 'Email', 'Financial Status', 'Paid at', 'Fulfilled at', 'Created at', 'Lineitem quantity', 'Lineitem name', 'Lineitem sku', 'Shipping Method'], i => [`#${no(i)}`, 'x@example.com', 'paid', i % 4 ? '' : '2026-11-01 08:00:00 -0500', i % 4 ? '' : '2026-11-03 09:12:11 -0500', '2026-11-01 08:00:00 -0500', qty(i), 'Widget', `SKU-${item(i)}`, i % 4 ? '' : 'Standard'], 'each'],
  ShipStation: [['Order - Number', 'Date - Order Date', 'Date - Shipped Date', 'Item - SKU', 'Item - Name', 'Item - Qty', 'Carrier - Carrier Selected'], i => [no(i), '11/2/2026', '11/3/2026', `SKU-${item(i)}`, 'Widget', qty(i), 'FedEx'], 'each'],
  'Dynamics 365': [['Sales order', 'Customer account', 'Item number', 'Product name', 'Quantity', 'Unit', 'Requested ship date', 'Mode of delivery'], i => [`SO-${no(i)}`, 'US-001', `M${item(i)}`, 'Widget', qty(i), 'cs', '11/3/2026', 'Truck']],
  Oracle: [['Delivery Name', 'Order Number', 'Item', 'Item Description', 'Shipped Quantity', 'UOM', 'Actual Ship Date', 'Carrier'], i => [`D${i >> 2}`, no(i), `IT${item(i)}`, 'Widget', qty(i), 'CS', '03-NOV-2026', 'YRC']],
  Manhattan: [['Distribution Order', 'Order Line', 'Item Name', 'Orig Ordered Qty', 'Shipped Qty', 'Qty UOM', 'Must Release By', 'Shipped DTTM', 'Ship Via'], i => [`DO${no(i)}`, 1 + i % 4, `SKU${item(i)}`, qty(i), 0, 'CASE', '11/02/2026 12:00', '11/03/2026 14:22', 'LTL']],
  'Blue Yonder': [['ordnum', 'ordlin', 'prtnum', 'ordqty', 'shpqty', 'uomcod', 'late_shpdte', 'carcod'], i => [`O${no(i)}`, 1 + i % 4, `P${item(i)}`, qty(i), 0, 'CS', '20261103120000', 'ABCD']],
  Amazon: [['order-id', 'order-item-id', 'purchase-date', 'promise-date', 'sku', 'product-name', 'quantity-purchased', 'quantity-shipped', 'ship-service-level'], i => [`111-${no(i)}`, i, '2026-11-02T09:12:11+00:00', '2026-11-03T09:12:11+00:00', `SKU-${item(i)}`, 'Widget', qty(i), 0, 'Standard'], 'each'],
  'Extensiv 3PL Warehouse Manager': [['Trans #', 'CustomerRef', 'ShipDate', 'Carrier', 'SKU', 'Qty', 'Service', 'Tracking #'], i => [4000 + no(i), `REF${no(i)}`, '11/03/2026', 'UPS', `SKU${item(i)}`, qty(i), 'Ground', '']],
  'Extensiv Order Manager': [['Order Number', 'Order Date', 'Item SKU', 'Order Item Quantity', 'Order Item Unit Price', 'Ship Date', 'Shipping Carrier', 'Shipping Service'], i => [no(i), '2026-11-02', `SKU${item(i)}`, qty(i), 9.5, '2026-11-03', 'UPS', 'Ground'], 'each'],
  Fishbowl: [['SO Number', 'Customer Name', 'Product Number', 'Product Description', 'Qty Ordered', 'Qty Fulfilled', 'Date Scheduled', 'Carrier'], i => [no(i), 'Acme', `B${item(i)}`, 'Widget', qty(i), 0, '11/03/2026', 'UPS']],
  French: [['No de commande', 'Article', 'Quantité', 'Date d\'expédition', 'Transporteur'], i => [`C${no(i)}`, `A${item(i)}`, qty(i), '2026-11-03', 'Purolator']],
  German: [['Lieferung', 'Material', 'Liefermenge', 'Einheit', 'Versanddatum', 'Spediteur'], i => [i % 4 ? '' : 8000 + no(i), `M${item(i)}`, `${qty(i)},000`, 'KAR', i % 4 ? '' : '03.11.2026', i % 4 ? '' : 'DHL'], null, { sep: ';', top: 'sep=;\nOffene Lieferungen, Werk 1000;;;;;\nStand 04.11.2026;;;;;\n' }],
};
const cell = (v, sep) => { const s = String(v); return s.includes(sep) || /["\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
// the file itself, as text
const text = name => { const [H, row, , o = {}] = EXPORTS[name], sep = o.sep || ','; return (o.top || '') + [H, ...Array.from({ length: 120 }, (_, i) => row(i))].map(r => r.map(v => cell(v, sep)).join(sep)).join('\n'); };
module.exports = { EXPORTS, text, day, cases: Array.from({ length: 120 }, (_, i) => qty(i)).reduce((a, b) => a + b, 0) };
