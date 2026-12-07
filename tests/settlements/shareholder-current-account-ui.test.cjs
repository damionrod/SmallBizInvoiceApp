const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=require('playwright');
test('per-person statement displays repayable expenses and repayments without changing capital totals or writing data',async()=>{
 const server=(await import(require.resolve('@sparticuz/chromium'))).default;
 const browser=await chromium.launch({headless:true,executablePath:await server.executablePath(),args:server.args});
 try{
 const page=await browser.newPage({viewport:{width:1440,height:1000}});
 await page.setContent('<div class="card"><div class="card-title"></div><table><tbody id="finOwnerRegisterRows"></tbody></table></div>');
 await page.evaluate(()=>{
  window.calls=[];window.snapshot={can_write:true,owners:[{id:'one',name:'Director One'},{id:'two',name:'Director Two'}],investment_history:[{id:'receipt',owner_id:'one',amount:100,received_on:'2026-11-01',linked_share_transaction_id:'share',allocated_shares:10}],expense_capital_history:[{id:'capital',owner_id:'one',amount:25,received_on:'2026-11-02',expense_number:'EXP-CAPITAL'}],buyback_history:[{id:'buyback',owner_id:'one',amount:20,paid_on:'2026-11-03',change_id:'change',cancelled_shares:2}]};
  window.historyRows=[{entry_id:'expense',owner_id:'one',entry_date:'2026-12-08',entry_type:'expense_paid_personally',source_reference:'EXP-0167',amount:148,running_balance:148}];
  window.SAAS={state:{business:{id:'business'}},client:()=>({rpc:async(name,args)=>{calls.push({name,args});if(name==='frindly_share_transactions_snapshot')return {data:structuredClone(snapshot)};if(name==='frindly_owner_current_account_history'){if(window.failHistory)return {error:{message:'Unavailable'}};return {data:structuredClone(historyRows)}};throw Error('Unexpected write '+name)}})};
 });
 await page.addScriptTag({path:path.join(__dirname,'../../public/share-transactions.js')});
 await page.waitForSelector('.owner-repayable-statement');
 const one=page.locator('#shareInvestmentHistory>details').nth(0),two=page.locator('#shareInvestmentHistory>details').nth(1);
 assert.match(await one.locator('.owner-repayable-statement').textContent(),/EXP-0167/);assert.match(await one.locator('.owner-repayable-statement').textContent(),/Business owes Director One · \$148.00/);assert.doesNotMatch(await two.textContent(),/EXP-0167/);
 const capitalSummary=()=>one.locator(':scope > div').first().textContent();const capitalBefore=await capitalSummary();assert.match(capitalBefore,/125.00/);assert.match(capitalBefore,/105.00/);assert.doesNotMatch(capitalBefore,/148.00/);
 assert.equal(await one.locator('[data-expense-capital-id="capital"]').count(),1);assert.equal(await one.locator('[data-owner-cash][data-purpose="owner_funds_introduced"]').count(),1);
 await page.evaluate(()=>{historyRows.push({entry_id:'repay',owner_id:'one',entry_date:'2026-12-09',entry_type:'repayment',description:'Repayment to director',amount:-48,running_balance:100});return FrindlyShareTransactions.refresh()});
 assert.match(await one.locator('.owner-repayable-statement').textContent(),/Business owes Director One · \$100.00/);assert.match(await one.locator('.owner-repayable-statement').textContent(),/48.00/);assert.equal(await capitalSummary(),capitalBefore);
 await page.evaluate(()=>{historyRows.push({entry_id:'other',owner_id:'two',entry_date:'2026-12-10',entry_type:'owner_withdrawal',description:'<script>bad</script>',amount:-10,running_balance:-10});return FrindlyShareTransactions.refresh()});
 assert.match(await two.locator('.owner-repayable-statement').textContent(),/Director Two owes business · \$10.00/);assert.equal(await two.locator('script').count(),0);
 for(const width of [390,768,1440]){await page.setViewportSize({width,height:1000});assert.equal(await one.locator('.owner-repayable-statement').isVisible(),true)}
 await page.evaluate(()=>{window.failHistory=true;return FrindlyShareTransactions.refresh()});assert.match(await one.textContent(),/Repayable transactions could not be loaded/);assert.equal(await capitalSummary(),capitalBefore);assert.equal(await one.locator('.owner-repayable-statement').count(),0);
 await page.evaluate(()=>{window.failHistory=false;window.historyRows=[];return FrindlyShareTransactions.refresh()});assert.match(await one.textContent(),/No repayable current-account transactions/);
 assert.equal(await page.evaluate(()=>calls.every(x=>['frindly_share_transactions_snapshot','frindly_owner_current_account_history'].includes(x.name))),true);
 assert.equal(await page.evaluate(()=>calls.filter(x=>x.name==='frindly_owner_current_account_history').every(x=>x.args.p_business_id==='business')),true);
 }finally{await browser.close()}
});
