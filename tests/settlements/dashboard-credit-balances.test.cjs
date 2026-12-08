const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {chromium}=require('playwright');const source=fs.readFileSync(path.join(__dirname,'../../public/dashboard.js'),'utf8');
const helpers=source.slice(source.indexOf('async function dashboardInvoiceCredits('),source.indexOf('async function obligationsSnapshot('));
test('credit balances subtract only issued notes, handle part payments and never change invoice records',()=>{
 const c={num:v=>Number(v)||0};vm.createContext(c);vm.runInContext(helpers,c);
 const invoices=[{id:'full',total:1207.50,amount_paid:0,balance_due:1207.50,lifecycle_state:'issued'},{id:'partial',total:115,amount_paid:20,balance_due:95,lifecycle_state:'issued'},{id:'normal',total:100,amount_paid:25,lifecycle_state:'issued'},{id:'draft',total:500,lifecycle_state:'draft'},{id:'voided',total:500,lifecycle_state:'voided'},{id:'legacy',total:10,amount_paid:0,lifecycle_state:null}];
 const copy=JSON.stringify(invoices),credits=[{original_invoice_id:'full',total_amount:1207.50,lifecycle_state:'issued'},{original_invoice_id:'partial',total_amount:10,lifecycle_state:'issued'},{original_invoice_id:'partial',total_amount:20,lifecycle_state:'issued'},{original_invoice_id:'normal',total_amount:90,lifecycle_state:'draft'},{original_invoice_id:'normal',total_amount:90,lifecycle_state:'voided'}];
 const rows=c.dashboardReceivables(invoices,credits);assert.deepEqual(Array.from(rows,r=>[r.id,r.balance_due]),[['partial',65],['normal',75],['legacy',10]]);assert.equal(JSON.stringify(invoices),copy);
 assert.equal(c.dashboardReceivables([{id:'over',total:100,amount_paid:30}],[{original_invoice_id:'over',total_amount:100,lifecycle_state:'issued'}]).length,0);
});
test('credits are paginated within the active business and a failed page cannot produce a partial total',async()=>{
 const c={num:Number};vm.createContext(c);vm.runInContext(helpers,c);let pages=0;const scopes=[];
 const client={from:table=>({select(){return this},eq(k,v){scopes.push([k,v]);return this},order(){return this},range:async()=>{pages++;return {data:Array.from({length:pages===1?500:1},()=>({original_invoice_id:'i',total_amount:1,lifecycle_state:'issued'}))}}})};
 const r=await c.dashboardInvoiceCredits(client,'tenant');assert.equal(r.data.length,501);assert.equal(pages,2);assert.equal(scopes.filter(x=>x[0]==='business_id'&&x[1]==='tenant').length,2);
 client.from=()=>({select(){return this},eq(){return this},order(){return this},range:async()=>({error:{message:'Unavailable'}})});const failed=await c.dashboardInvoiceCredits(client,'tenant');assert.equal(failed.data,null);assert.equal(failed.error.message,'Unavailable');
});
test('dashboard total, overdue warning and ageing all use the credit-adjusted balance',async()=>{
 const server=(await import(require.resolve('@sparticuz/chromium'))).default,browser=await chromium.launch({headless:true,executablePath:await server.executablePath(),args:server.args});
 try{const page=await browser.newPage();await page.setContent('<div id="dashboardRoot"></div>');await page.evaluate(()=>{
 window.failCredits=false;window.queries=[];window.invoiceRows=[{id:'credited',invoice_number:'INV-OLD',total:1207.50,amount_paid:0,balance_due:1207.50,lifecycle_state:'issued',due_date:'2020-01-01'},...[437,172.50,218.50,460,322].map((total,i)=>({id:'active'+i,total,amount_paid:0,balance_due:total,lifecycle_state:'issued',due_date:'2099-12-31'}))];
 window.creditRows=[{original_invoice_id:'credited',total_amount:1207.50,lifecycle_state:'issued'}];
 const client={from:table=>{queries.push(table);return {select(){return this},eq(){return this},gte(){return this},lt(){return this},neq(){return this},order(){return this},range(){return this},then(resolve){resolve(table==='invoices'?{data:invoiceRows}:table==='customer_credit_notes'?(failCredits?{error:{message:'Unavailable'}}:{data:creditRows}):{data:[],count:0})}}},rpc:async()=>({error:{message:'Unrelated panel unavailable'}})};
 window.FinloCore={format:{money:(n,opts)=>new Intl.NumberFormat('en-NZ',{style:'currency',currency:'NZD',...opts}).format(n)}};window.SAAS={state:{business:{id:'tenant',name:'Test',settings:{currency:'NZD'}}},currentBusinessId:()=> 'tenant',client:()=>client,getScheduleAccess:async()=>({allowed:false})};window.CashTransactions={ledger:async()=>[],totals:()=>({moneyIn:0,moneyOut:0,closing:0,opening:0})};
 });await page.addScriptTag({content:source});await page.evaluate(()=>Dashboard.refresh());
 const card=page.locator('.dash-kpi').filter({hasText:'Outstanding invoices'});assert.match(await card.textContent(),/1,610/);assert.match(await card.textContent(),/Nothing overdue/);assert.doesNotMatch(await page.locator('.dash-attention').textContent(),/Overdue invoices/);assert.match(await page.locator('.age-grid').textContent(),/5 invoices/);
 await page.evaluate(()=>{creditRows=[];return Dashboard.refresh()});assert.match(await card.textContent(),/2,818/);assert.match(await card.textContent(),/1,208 overdue/);
 await page.evaluate(()=>{creditRows=[{original_invoice_id:'credited',total_amount:1000,lifecycle_state:'issued'}];return Dashboard.refresh()});assert.match(await card.textContent(),/1,818/);assert.match(await card.textContent(),/208 overdue/);
 await page.evaluate(()=>{failCredits=true;return Dashboard.refresh()});assert.match(await page.locator('.dash-kpi').filter({hasText:'Outstanding invoices'}).textContent(),/—/);assert.match(await page.textContent('#dashboardRoot'),/Invoice ageing unavailable/);
 }finally{await browser.close()}
});
