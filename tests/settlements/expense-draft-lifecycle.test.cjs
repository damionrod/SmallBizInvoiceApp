const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const {chromium}=require('playwright');
const root=path.join(__dirname,'../..'),source=fs.readFileSync(path.join(root,'public/expenses.js'),'utf8');
const migration=fs.readFileSync(path.join(root,'supabase/migrations/20261207212123_expense_draft_lifecycle_consistency.sql'),'utf8');
function fn(name,next){return source.slice(source.indexOf('  '+name),source.indexOf('  '+next,source.indexOf('  '+name))).trim()}
test('database rejects recorded-to-draft while preserving legitimate draft, payment and void transitions',async()=>{
 const db=new PGlite();await db.waitReady;
 try{
 await db.exec(`create role anon;create role authenticated;create schema auth;create function auth.uid() returns uuid language sql as $$select null::uuid$$;
 create table public.expenses(id int primary key,business_id uuid,expense_number text,supplier_id uuid,supplier_name text,supplier_reference text,invoice_date date,due_date date,category_id uuid,job_costing_id uuid,amount_type text,gst_treatment text,gst_rate numeric,gst_override boolean,ex_gst numeric,gst_amount numeric,total_amount numeric,currency text,is_split boolean,business_use_percent numeric,business_use_amount numeric,private_use_amount numeric,business_ex_gst numeric,business_gst_amount numeric,allocation_method text,allocation_basis text,payment_status text,lifecycle_version int,lifecycle_state text,created_at timestamptz default now(),recorded_at timestamptz,recorded_by uuid,financial_locked_at timestamptz,voided_at timestamptz,voided_by uuid,void_reason text);
 create table public.accounting_audit_log(business_id uuid,entity_type text,entity_id int,action text,details jsonb,created_by uuid);
 create function public.frindly_expense_correction_is_authorized_v1(public.expenses,public.expenses) returns boolean language sql as $$select false$$;`);
 await db.exec(fs.readFileSync(path.join(__dirname,'fixtures/expense-lifecycle-guard.sql'),'utf8'));
 await db.exec(`create trigger v6170c1_expense_lifecycle_guard_trg before insert or update on public.expenses for each row execute function public.v6170c1_expense_lifecycle_guard();`);
 await db.exec(migration);
 await db.exec(`insert into expenses(id,payment_status) values(1,'draft'),(2,'unpaid');update expenses set total_amount=148 where id=1;`);
 assert.equal((await db.query('select lifecycle_state from expenses where id=1')).rows[0].lifecycle_state,'draft');
 await db.exec("update expenses set payment_status='unpaid' where id=1");
 assert.equal((await db.query('select lifecycle_state from expenses where id=1')).rows[0].lifecycle_state,'recorded');
 await assert.rejects(db.exec("update expenses set payment_status='draft' where id=1"),/recorded expense cannot be saved as a draft/);
 assert.equal((await db.query('select payment_status from expenses where id=1')).rows[0].payment_status,'unpaid');
 await db.exec("update expenses set payment_status='part_paid' where id=1;update expenses set payment_status='paid' where id=1");
 await assert.rejects(db.exec("update expenses set payment_status='draft' where id=1"),/recorded expense cannot be saved as a draft/);
 await db.exec("select set_config('finlo.c1_controlled','on',false);update expenses set lifecycle_state='voided',voided_at=now() where id=2");
 assert.equal((await db.query('select lifecycle_state from expenses where id=2')).rows[0].lifecycle_state,'voided');
 // Controlled repair of an unposted mismatch must retain totals and return to a usable draft.
 await db.exec("alter table expenses disable trigger zz_frindly_expense_draft_consistency_guard_v1;update expenses set payment_status='draft' where id=1;alter table expenses enable trigger zz_frindly_expense_draft_consistency_guard_v1;update expenses set lifecycle_state='draft',recorded_at=null,recorded_by=null,financial_locked_at=null where id=1");
 const repaired=(await db.query('select lifecycle_state,payment_status,total_amount from expenses where id=1')).rows[0];assert.equal(repaired.lifecycle_state,'draft');assert.equal(repaired.payment_status,'draft');assert.equal(Number(repaired.total_amount),148);
 await db.exec("update expenses set payment_status='unpaid' where id=1");
 assert.equal((await db.query('select lifecycle_state from expenses where id=1')).rows[0].lifecycle_state,'recorded');
 }finally{await db.close()}
});
test('draft editor enables Paid and owner current-account option; recorded editor blocks Save as Draft',async()=>{
 const server=(await import(require.resolve('@sparticuz/chromium'))).default;
 const browser=await chromium.launch({executablePath:process.env.SETTLEMENT_CHROMIUM_PATH||await server.executablePath(),headless:true,args:server.args});
 try{const page=await browser.newPage();await page.setContent(`<label id="expPaidFromLabel" hidden>Paid from<select id="expPaidFrom"><option value="business_funds">Business funds</option></select><small id="expPaidFromHelp" hidden></small></label><select id="expPaymentStatus"><option value="unpaid">Unpaid</option><option value="paid">Paid</option></select><button id="expSaveDraft">Draft</button><button id="expRemove">Remove</button>`);
 await page.addStyleTag({path:path.join(root,'public/styles-core.css')});await page.addStyleTag({path:path.join(root,'public/styles.css')});
 const helpers=source.slice(source.indexOf('  function eligibleExpenseFunders'),source.indexOf('  function statusOf'));
 const isRecorded=fn('function isRecordedExpense','function isVoidedExpense');
 const actions=fn('function syncExpenseEditorActions','async function');
 // Extract exact function bodies without executing unrelated module initialization.
 await page.evaluate(({helpers,isRecorded,actions,guard})=>{
 const $=id=>document.getElementById(id),esc=String,state={editingId:null,expenses:[],owners:[{id:'shamal',display_name:'Shamal Perera',status:'active',is_director:true}],fundingBanks:[]};
 const isC1ManagedExpense=e=>e?.lifecycle_version!=null,isVoidedExpense=e=>e?.lifecycle_state==='voided',toast=m=>window.message=m;
 eval(isRecorded+';'+helpers+';'+actions+';window.render=renderOwnerFunding;window.sync=syncExpenseEditorActions;window.tryDraft=async function(){'+guard+'};window.selectState=e=>{$("expPaymentStatus").disabled=isRecordedExpense(e);};');
 window.state=state;
 $('expPaymentStatus').onchange=window.render;$('expPaidFrom').onchange=window.render;window.render();
 },{helpers,isRecorded,actions:source.slice(source.indexOf('  function syncExpenseEditorActions'),source.indexOf('\n',source.indexOf('  function syncExpenseEditorActions'))),guard:source.slice(source.indexOf('    const existing=state.editingId?state.expenses.find(e=>'),source.indexOf('    const originalEditId=',source.indexOf('  async function saveExpenseDraft')))});
 assert.equal(await page.locator('#expPaidFromLabel').isVisible(),false);
 await page.evaluate(()=>selectState({lifecycle_version:1,lifecycle_state:'draft',payment_status:'draft'}));assert.equal(await page.locator('#expPaymentStatus').isEnabled(),true);
 await page.selectOption('#expPaymentStatus','paid');assert.equal(await page.locator('#expPaidFromLabel').isVisible(),true);
 await page.selectOption('#expPaidFrom','owner-repayable:shamal');assert.match(await page.textContent('#expPaidFromHelp'),/repayable current account/);
 await page.evaluate(()=>{state.editingId='recorded';state.expenses=[{id:'recorded',lifecycle_version:1,lifecycle_state:'recorded'}];sync(state.expenses[0]);return tryDraft()});
 assert.equal(await page.locator('#expSaveDraft').isVisible(),false);assert.match(await page.evaluate(()=>message),/cannot be saved as a draft/);
 }finally{await browser.close()}
});
