const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('public/app.js','utf8');
function render(inv,rate=15){
 const context={num:v=>Number(v)||0,esc:String,money:v=>Number(v).toFixed(2)};
 vm.runInNewContext(source.slice(source.indexOf('function invoiceProgressSummaryHtml('),source.indexOf('function previewHtml('))+';globalThis.render=invoiceProgressSummaryHtml;',context);
 return context.render({source_quote_id:'q',quote_original_ex_gst:200,quote_remaining_ex_gst:100,...inv},{},{gstRate:rate,total:115,gst:15});
}
test('advance invoice shows original 230, invoiced 115 and remaining 115 with GST components',()=>{
 const html=render({_billing_history:[{invoice_number:'INV-0054',stage:'Advance',current:true,amount:100,gst:15,total:115}]});
 assert.match(html,/Original quote[^<]*<b>230.00 \(ex GST 200.00 \+ GST 30.00\)/);
 assert.match(html,/INV-0054 · Advance · This invoice <b>115.00/);
 assert.match(html,/Total invoiced[^<]*<b>115.00/);
 assert.match(html,/Remaining to invoice[^<]*<b>115.00 \(ex GST 100.00 \+ GST 15.00\)/);
});
test('history uses saved totals for mixed tax rates, discounts and fees',()=>{
 const html=render({_billing_history:[{invoice_number:'A',gst:9,total:99},{invoice_number:'B',gst:15.75,total:120.75}]});
 assert.match(html,/Total invoiced[^<]*<b>219.75 \(ex GST 195.00 \+ GST 24.75\)/);
});
test('zero GST and fully billed balances stay zero',()=>{
 const html=render({quote_remaining_ex_gst:0,_billing_history:[{invoice_number:'A',gst:0,total:200}]},0);
 assert.match(html,/Original quote[^<]*<b>200.00/);
 assert.match(html,/Remaining to invoice[^<]*<b>0.00/);
});
test('unsaved preview includes actual current invoice and estimated previous GST',()=>{
 const html=render({quote_previously_invoiced_ex_gst:0});
 assert.match(html,/This invoice[^<]*<b>115.00/);
 assert.match(html,/Remaining to invoice[^<]*<b>115.00/);
});
test('history excludes voided and future invoices and retains actual tax',async()=>{
 const rows=[{id:'1',source_quote_id:'q',invoice_number:'1',created_at:'1',subtotal:100,gst:15,total:115},{id:'2',source_quote_id:'q',created_at:'2',gst:15,total:115},{id:'3',source_quote_id:'q',created_at:'0',lifecycle_state:'voided',gst:15,total:115}];
 const context={allInvoices:async()=>rows,num:v=>Number(v)||0,invoiceStageName:()=> 'Advance'};
 vm.runInNewContext(source.slice(source.indexOf('async function invoiceBillingHistory('),source.indexOf('async function interactiveInvoicePreview('))+';globalThis.run=invoiceBillingHistory;',context);
 const history=await context.run(rows[0]);
 assert.equal(history.length,1);assert.equal(history[0].total,115);assert.equal(history[0].gst,15);
});
