const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
test('Record Payment offers director funding, calls existing RPC and preserves bank payments',async()=>{
 const server=(await import(require.resolve('@sparticuz/chromium'))).default;
 const browser=await chromium.launch({headless:true,executablePath:await server.executablePath(),args:server.args});
 try{
 const page=await browser.newPage();await page.setContent('<div id="expensePaymentModal"><input id="paymentExpenseId"><span id="paymentBillLabel"></span><input id="paymentDate"><input id="paymentAmount"><input id="paymentMethod"><input id="paymentReference"><input id="paymentNotes"><label>Paid from<input id="paymentBank"></label></div>');
 const src=fs.readFileSync(path.join(__dirname,'../../public/expenses.js'),'utf8');
 const fns=src.slice(src.indexOf('  async function openPayment('),src.indexOf('  async function togglePaymentReconcile('));
 await page.evaluate(fns=>{
 const $=id=>document.getElementById(id),num=Number,money=String,today=()=> '2026-11-10',business=()=>({id:'business'}),isVoidedExpense=()=>false;
 const state={expenses:[{id:'expense',expense_number:'EXP-TEST',supplier_name:'Supplier'}]},supplierCreditAdjustedOutstanding=()=>148,recordedSupplierCreditTotal=()=>window.credit||0,eligibleExpenseFunders=()=>[{id:'director',display_name:'Test Director'}];
 window.calls=[];window.inserts=[];window.toasts=[];window.reloads=0;
 const toast=m=>toasts.push(m),loadExpenses=async()=>{window.reloads++},renderBills=()=>{},renderPayments=()=>{},renderDashboard=()=>{};
 const client=()=>({from:()=>({select(){return this},eq(){return this},order:async()=>({data:window.noBanks?[]:[{id:'bank',name:'Bank',accounting_account_id:'gl',is_default:true}]}),insert:async row=>{inserts.push(row);return {}}}),rpc:async(name,args)=>{calls.push({name,args});return window.fail?{error:{message:'Posting refused'}}:{data:{ok:true}}}});
 eval(fns+';window.openTest=openPayment;window.saveTest=savePayment;');
 },fns);
 await page.evaluate(()=>openTest('expense'));assert.equal(await page.inputValue('#paymentBank'),'bank');
 await page.selectOption('#paymentBank','owner-repayable:director');await page.fill('#paymentAmount','100');await page.evaluate(()=>saveTest());assert.equal(await page.evaluate(()=>calls.length),0);assert.match(await page.evaluate(()=>toasts.at(-1)),/full remaining/);
 await page.fill('#paymentAmount','148');await page.evaluate(()=>{window.credit=10;return saveTest()});assert.equal(await page.evaluate(()=>calls.length),0);assert.match(await page.evaluate(()=>toasts.at(-1)),/supplier credits/);
 await page.evaluate(()=>{window.credit=0;return saveTest()});assert.deepEqual(await page.evaluate(()=>calls[0]),{name:'frindly_record_expense_selected_funding_v1',args:{p_expense_id:'expense',p_funding:'owner_repayable',p_owner_id:'director',p_bank_id:null,p_payment_date:'2026-11-10'}});assert.equal(await page.evaluate(()=>inserts.length),0);
 await page.evaluate(()=>openTest('expense'));await page.evaluate(()=>saveTest());assert.equal(await page.evaluate(()=>inserts.length),1);assert.equal(await page.evaluate(()=>inserts[0].bank_account),'bank');
 await page.evaluate(()=>{window.noBanks=true;return openTest('expense')});assert.equal(await page.locator('#paymentBank').isEnabled(),true);await page.selectOption('#paymentBank','owner-capital:director');await page.evaluate(()=>saveTest());assert.equal(await page.evaluate(()=>calls.at(-1).args.p_funding),'owner_capital');
 await page.evaluate(()=>{window.fail=true;return openTest('expense')});await page.selectOption('#paymentBank','owner-repayable:director');const n=await page.evaluate(()=>reloads);await page.evaluate(()=>saveTest());assert.equal(await page.evaluate(()=>reloads),n);assert.match(await page.evaluate(()=>toasts.at(-1)),/Posting refused/);
 }finally{await browser.close()}
});
