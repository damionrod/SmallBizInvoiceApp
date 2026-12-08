(()=>{'use strict';
const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[m]));
const D={businessId:null,loading:false,token:0,trendRange:'6',expenseRange:'this_month'};const c=()=>window.SAAS?.client?.(),bid=()=>window.SAAS?.currentBusinessId?.();
const timezone=()=>String(window.SAAS?.state?.business?.settings?.timezone||window.SAAS?.state?.business?.timezone||'Pacific/Auckland');
const money=n=>window.FinloCore.format.money(n,{currency:String(window.SAAS?.state?.business?.settings?.currency||'NZD'),locale:undefined,maximumFractionDigits:0,minimumFractionDigits:0});
const num=v=>Number(v||0)||0;
function zoneDate(value=new Date()){const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:timezone(),year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(value).filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));return `${p.year}-${p.month}-${p.day}`}
function monthStart(){return `${zoneDate().slice(0,7)}-01`}
function greeting(){const hour=Number(new Intl.DateTimeFormat('en-NZ',{timeZone:timezone(),hour:'2-digit',hourCycle:'h23'}).format(new Date()));return hour<12?'Good morning':hour<18?'Good afternoon':'Good evening'}
function diag(source,error,businessId){console.warn('[Dashboard] data source unavailable',{source,code:error?.code||null,message:error?.message||'Unknown error',businessId})}
function result(source,r,businessId){if(r?.error){diag(source,r.error,businessId);return {ok:false,data:null,count:null}}return {ok:true,data:r?.data??[],count:r?.count??null}}
function pct(now,prior){if(!Number.isFinite(now)||!Number.isFinite(prior)||Math.abs(prior)<.005)return '';const v=(now-prior)/Math.abs(prior)*100;return `<small class="dash-change ${v>=0?'good':'bad'}">${v>=0?'↑':'↓'} ${Math.abs(v).toFixed(0)}% vs last month</small>`}
function icon(name){const paths={sales:'<path d="M4 19V10M10 19V5M16 19v-8M22 19V2"/><path d="M2 22h22"/>',expenses:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18M7 15h4"/>',profit:'<path d="M4 18l6-6 4 4 7-9"/><path d="M16 7h5v5"/>',invoice:'<path d="M6 2h9l4 4v16H6z"/><path d="M14 2v5h5M9 12h7M9 16h7"/>',flag:'<path d="M6 22V3M6 4h11l-2 4 2 4H6"/>',pie:'<path d="M11 3a9 9 0 1 0 9 9h-9z"/><path d="M14 2v7h7A9 9 0 0 0 14 2z"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 2v6M17 2v6M3 10h18"/>',bank:'<path d="M3 9h18L12 3zM5 10v8M9 10v8M15 10v8M19 10v8M3 21h18"/>',paid:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',quote:'<path d="M5 3h10l4 4v14H5z"/><path d="M14 3v5h5M8 12h8M8 16h6"/>',alert:'<path d="M12 3 2.5 20h19z"/><path d="M12 9v5M12 17h.01"/>',up:'<path d="M12 20V6M6 12l6-6 6 6"/>',out:'<path d="M5 12h14M14 7l5 5-5 5"/>',equal:'<path d="M6 9h12M6 15h12"/>'};return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${paths[name]||paths.sales}</svg>`}
function kpi(iconName,label,value,view,sub='',tone='blue'){return `<button class="dash-kpi" data-go="${view}"><i class="${tone}">${icon(iconName)}</i><span>${esc(label)}</span><strong>${value}</strong>${sub}</button>`}
function panelHeading(iconName,tone,title,sub=''){return `<div class="dash-heading"><i class="dash-heading-icon ${tone}">${icon(iconName)}</i><div><h2>${title}</h2>${sub?`<p>${sub}</p>`:''}</div></div>`}
function attention(label,count,view,detail=''){const key=String(label||'').toLowerCase(),meta=key.includes('bank')?['bank','orange']:key.includes('unscheduled')||key.includes('job')?['calendar','purple']:key.includes('expense')?['expenses','orange']:key.includes('quote')?['invoice','blue']:key.includes('gst')?['paid','purple']:['invoice','red'];return `<button data-go="${view}"><i class="attention-icon ${meta[1]}">${icon(meta[0])}</i><span>${esc(label)}${detail?`<small style="display:block;font-size:.9em;line-height:1.4;font-weight:400;overflow-wrap:anywhere">${esc(detail)}</small>`:''}</span><strong>${count}</strong><em>›</em></button>`}
function complianceAttention(reminders){const seen=new Set();return (reminders||[]).filter(item=>item.urgent||item.type==='payday').filter(item=>{const key=item.key||`${item.type}:${item.date}:${item.detail}`;if(seen.has(key))return false;seen.add(key);return true}).map(item=>attention(item.title,1,item.view,[item.date,item.detail].filter(Boolean).join(' · '))).join('')}
function retryBind(root){root.querySelectorAll('[data-dashboard-retry]').forEach(x=>x.onclick=e=>{e.preventDefault();refresh()});root.querySelectorAll('[data-go]').forEach(x=>x.onclick=()=>window.switchView?.(x.dataset.go));const sel=$('dashTrendRange');if(sel)sel.onchange=()=>{D.trendRange=sel.value;renderTrend()};const expSel=$('dashExpenseRange');if(expSel)expSel.onchange=()=>{D.expenseRange=expSel.value;renderExpenseDonut()}}
function renderTrend(){const host=$('dashSalesTrend');if(!host||!D.fin)return;let rows=D.fin.trend||[];if(D.trendRange==='6')rows=rows.slice(-6);else if(D.trendRange==='fy')rows=rows.filter(x=>x.from>=D.fin.fy.from);const rawMax=Math.max(1,...rows.map(x=>num(x.sales))),pow=Math.pow(10,Math.floor(Math.log10(rawMax))),scaled=rawMax/pow,nice=(scaled<=1?1:scaled<=2?2:scaled<=5?5:10)*pow,max=Math.max(1,nice),ticks=[max,max*.75,max*.5,max*.25,0];host.innerHTML=`<div class="dash-chart-y">${ticks.map(v=>`<span>${money(v)}</span>`).join('')}</div><div class="dash-chart-plot"><div class="dash-chart-lines">${ticks.map(()=>'<i></i>').join('')}</div><div class="dash-chart-bars">${rows.map(x=>{const h=Math.max(3,num(x.sales)/max*100);return `<div class="dash-bar-col" style="--bar:${h}%" title="${esc(x.label)}: ${esc(money(num(x.sales)))}"><b class="dash-bar-value">${esc(money(num(x.sales)))}</b><span style="height:${h}%"></span><small>${esc(x.label)}</small></div>`}).join('')}</div></div>`}
function donut(categories,emptyLabel='this period'){const top=categories.slice(0,5),rest=categories.slice(5).reduce((s,x)=>s+num(x.value),0),rows=rest?[...top,{label:'Other',value:rest}]:top,total=rows.reduce((s,x)=>s+num(x.value),0);if(!total)return `<div class="dash-empty">No expenses recorded ${esc(emptyLabel)}.</div>`;let at=0;const colors=['#3b82f6','#34bfa3','#f5b942','#f45b75','#8b72ed','#cbd5e1'],stops=rows.map((x,i)=>{const a=at,b=at+(x.value/total*100);at=b;return `${colors[i]} ${a}% ${b}%`}).join(',');return `<div class="dash-donut-wrap"><div class="dash-donut" style="background:conic-gradient(${stops})"><div><strong>${money(total)}</strong><span>Total expenses</span></div></div><div class="dash-donut-legend">${rows.map((x,i)=>`<div><i style="background:${colors[i]}"></i><span>${esc(x.label)}</span><strong>${(x.value/total*100).toFixed(0)}%</strong></div>`).join('')}</div></div>`}
function expenseRangeMeta(){return D.expenseRange==='6'?['Last 6 months','in the last 6 months']:D.expenseRange==='12'?['Last 12 months','in the last 12 months']:D.expenseRange==='fy'?['This financial year','this financial year']:['This month','this month']}
function renderExpenseDonut(){const host=$('dashExpenseDonut'),sub=$('dashExpenseSubtitle');if(!host||!D.fin)return;const meta=expenseRangeMeta(),sets=D.fin.categoryPeriods||{};const rows=sets[D.expenseRange]||(D.expenseRange==='this_month'?D.fin.categories:[]);if(sub)sub.textContent=`Expenses by category · ${meta[0].toLowerCase()}`;host.innerHTML=donut(rows,meta[1])}
// Read-only obligations snapshot. GST uses pending return periods; other balances use the posted ledger.
async function dashboardInvoiceCredits(client,businessId){
 const rows=[];
 for(let offset=0;;offset+=500){
  const page=await client.from('customer_credit_notes').select('original_invoice_id,total_amount,lifecycle_state').eq('business_id',businessId).eq('lifecycle_state','issued').order('id').range(offset,offset+499);
  if(page.error)return {data:null,error:page.error};
  rows.push(...page.data||[]);
  if((page.data||[]).length<500)return {data:rows,error:null};
 }
}
function dashboardReceivables(invoices,credits){
 const issued=new Map();
 for(const credit of credits||[])if(credit.lifecycle_state==='issued'){
  const key=String(credit.original_invoice_id);issued.set(key,(issued.get(key)||0)+num(credit.total_amount));
 }
 return (invoices||[]).filter(x=>!['draft','voided'].includes(x.lifecycle_state)).map(x=>({...x,
  balance_due:Math.max(0,num(x.total)-num(x.amount_paid)-(issued.get(String(x.id))||0))
 })).filter(x=>x.balance_due>0.005);
}

async function obligationsSnapshot(client,businessId,asOf){
  const nz=String(window.SAAS?.state?.business?.settings?.country||'NZ').toUpperCase()==='NZ';
  const [trial,accounts,holiday,gst]=await Promise.all([
    client.rpc('v6170b_trial_balance',{p_from:'1900-01-01',p_to:asOf}),
    client.from('accounting_accounts').select('account_code,account_name,account_type,account_subtype,system_account_key,system_key').eq('business_id',businessId).eq('archived',false),
    client.rpc('v61110_holiday_pay_liability_review',{p_as_of:asOf}),
    nz?client.rpc('frindly_dashboard_pending_gst',{p_as_of:asOf}):Promise.resolve({data:null,error:null})
  ]);
  if(trial.error||accounts.error)throw new Error(trial.error?.message||accounts.error?.message||'Ledger unavailable');
  if(gst.error)throw new Error(gst.error.message||'Pending GST unavailable');
  if(nz&&(!gst.data||!Number.isFinite(Number(gst.data.payable))||!Number.isFinite(Number(gst.data.receivable))))throw new Error('Pending GST unavailable');
  const map=new Map((accounts.data||[]).map(a=>[String(a.account_code),a]));
  const totals={gst:0,payroll:0,holiday:0,suppliers:0,acc:0,other:0};
  for(const line of trial.data||[]){
    const a=map.get(String(line.account_code));if(a&&['gst_receivable'].includes(a.system_account_key||a.system_key)){totals.gst-=num(line.balance);continue;}if(!a||!['liability','current_liability','non_current_liability'].includes(a.account_type))continue;
    // Trial balance is expressed using each account's normal balance.
    const amount=num(line.balance);if(Math.abs(amount)<.005)continue;
    const key=String(a.system_account_key||a.system_key||'').toLowerCase(),name=String(a.account_name||'').toLowerCase(),sub=String(a.account_subtype||'').toLowerCase();
    // Instalment loans are managed in Loans & Finance, outside the reserve estimate.
    if(key.startsWith('registered_loan_'))continue;
    const matches=(...words)=>words.some(w=>key.includes(w)||name.includes(w)||sub.includes(w));
    const bucket=matches('holiday_pay','holiday pay','annual leave')?'holiday':
      matches('gst','sales tax','vat')?'gst':
      matches('paye','kiwisaver','payroll','wages payable','retirement_contributions')?'payroll':
      matches('acc levy','acc payable','acc work')?'acc':
      matches('accounts_payable','accounts payable','bills payable','trade payable','supplier payable','creditors')?'suppliers':'other';
    totals[bucket]+=amount;
  }
  totals.gst=nz?Math.max(0,num(gst.data.payable)):Math.max(0,totals.gst);
  const leave=holiday.error?null:{confirmed:0,unposted:0,review:0};
  if(leave)for(const item of holiday.data||[]){
    if(item.valuation_status==='needs_review')leave.review++;
    if(item.valuation_status==='confirmed')leave.confirmed+=num(item.target_liability);
  }
  // Never add leave estimates to posted liabilities: the posted portion is already in the ledger.
  const recorded=Object.values(totals).reduce((a,b)=>a+b,0);
  return {totals,recorded,leave,gst:gst.data,holidayError:holiday.error?.message||null};
}
async function bankBookBalances(client,businessId,asOf){
 const [ledger,accounts,banks,aliases]=await Promise.all([
  client.rpc('v6170c45_general_ledger',{p_from:'1900-01-01',p_to:asOf,p_account_code:null,p_source_type:null}),
  client.from('accounting_accounts').select('id,account_code,account_name,account_type,system_account_key,system_key').eq('business_id',businessId),
  client.from('bank_accounts').select('id,name,accounting_account_id').eq('business_id',businessId).eq('archived',false),
  client.rpc('frindly_bank_ledger_aliases_v1')
 ]);
 if(ledger.error||accounts.error||banks.error||aliases.error)throw new Error(ledger.error?.message||accounts.error?.message||banks.error?.message||aliases.error?.message||'Bank book ledger unavailable');
 const {codeMap,names:codes}=window.FrindlyBankLedger.group(accounts.data||[],banks.data||[],aliases.data||[]);
 const totals=new Map([...codes.keys()].map(code=>[code,0]));
 for(const t of ledger.data||[]){const code=codeMap.get(String(t.account_code));if(totals.has(code))totals.set(code,totals.get(code)+num(t.debit)-num(t.credit))}
 return [...totals].map(([code,value])=>({name:codes.get(code),value})).sort((a,b)=>a.name.localeCompare(b.name));
}
function bankBookWidget(rows,asOf){
 if(!rows)return '<div class="dash-empty">Bank balances unavailable.</div>';
 if(!rows.length)return '<div class="dash-empty">No linked bank accounts configured.</div>';
 const fmt=n=>window.FinloCore.format.money(n,{currency:String(window.SAAS?.state?.business?.settings?.currency||'NZD'),locale:'en-NZ',minimumFractionDigits:2,maximumFractionDigits:2});
 return '<div class="dash-bank-rows">'+rows.map(x=>'<div class="dash-bank-row"><span>'+esc(x.name)+'</span><strong>'+esc(fmt(x.value))+'</strong></div>').join('')+'<div class="dash-bank-row dash-bank-total"><span>Total bank book balance</span><strong>'+esc(fmt(rows.reduce((a,x)=>a+x.value,0)))+'</strong></div></div><small class="dash-bank-footnote">Posted ledger as at '+esc(asOf)+' · not a reconciled statement balance</small>';
}
function obligationsHtml(o,fin){
  if(!o)return '<div class="dash-empty">Recorded obligations unavailable.</div>';
  const payroll=o.totals.payroll;
  const refund=Math.max(0,num(o.gst?.receivable));
  const gstRows=[[o.gst?'GST payable':'GST',o.totals.gst],['GST receivable',refund]].filter(([,value])=>Math.abs(value)>=.005);
  const rowHtml=([label,value])=>`<div class="dash-obligation-row"><span>${esc(label)}</span><strong>${money(value)}</strong></div>`;
  const rows=[['PAYE, KiwiSaver & wages',payroll],['Holiday pay',o.totals.holiday],['Supplier bills',o.totals.suppliers],['ACC payable',o.totals.acc],['Other payables',o.totals.other]].filter(([,value])=>Math.abs(value)>=.005);
  const gstPeriods=(o.gst?.periods||[]);
  const gstDetail=gstPeriods.length?`<details><summary>GST periods</summary>${gstPeriods.map(p=>`<div class="dash-obligation-row"><span>${esc(p.from)} to ${esc(p.to)} · ${esc(p.status)}${(p.review_items||[]).length?' · Estimate needs review':''}</span><strong>${money(p.outstanding)} ${esc(p.direction)}</strong></div>`).join('')}</details>`:'';
  const detail=gstRows.map(([label,value])=>rowHtml([label==='GST receivable'?'Estimated GST refund — not yet received':label,value])).join('')+gstDetail+rows.map(rowHtml).join('');
  const a=window.SAAS?.state?.business?.settings?.acc_levy_planning;
  const rawAcc=a?.method==='bill'?Number(a.bill):a?.method==='rate'?Number(a.rate)*Number(a.earnings)/100:a?.method==='payroll'?Number(fin?.accPayroll?.earnings)*Number(a.rate)/100:NaN;
  const accAmount=Number.isFinite(rawAcc)&&rawAcc>=0?rawAcc:null;
  const accMonths=a?.due?Math.max(1,Math.ceil((new Date(a.due+'T12:00:00')-new Date())/(86400000*30.4375))):12;
  const incomeTax=fin?.taxPlanning?.country==='NZ'?Math.max(0,num(fin.taxPlanning.fyEstimatedIncomeTax)):0;
  const netCents=Math.round((o.recorded+(accAmount??0)+incomeTax-refund)*100);
  const estimatedTotal=Math.abs(netCents)/100;
  const totalLabel=netCents>0?'Estimated money to set aside':netCents<0?'Estimated net money coming in':'No additional reserve estimated';
  const leaveReview=o.leave?.review||0;
  return `<div class="dash-obligation-compact"><div class="dash-obligation-summary"><span>${totalLabel}</span><strong>${money(estimatedTotal)}</strong></div><details class="dash-obligation-details"><summary>View breakdown</summary><div class="dash-obligation-breakdown">${detail}${accAmount===null||accAmount>0?`<div class="dash-obligation-future"><span>Future ACC levy estimate</span><strong>${accAmount===null?'Needs setup':money(accAmount)}</strong></div>`:''}${accAmount>0?`<div class="dash-obligation-future"><span>Suggested ACC monthly reserve</span><strong>${money(accAmount/accMonths)}</strong></div>`:''}${incomeTax>0?`<div class="dash-obligation-future"><span>Estimated FY income tax</span><strong>${money(incomeTax)}</strong></div>`:''}</div></details>${leaveReview?`<div class="dash-obligation-review"><span>${leaveReview} holiday pay balance${leaveReview===1?'':'s'} need${leaveReview===1?'s':''} review</span></div>`:''}</div>`;
}

async function refresh(){if(D.loading)return;const root=$('dashboardRoot'),businessId=bid();if(!root||!businessId)return;D.loading=true;const token=++D.token;D.businessId=businessId;try{const client=c(),today=zoneDate(),month=monthStart(),[yy,mm]=month.split('-').map(Number),nextMonth=`${mm===12?yy+1:yy}-${String(mm===12?1:mm+1).padStart(2,'0')}-01`,todayStart=new Date(window.Schedule?._test?.zonedToUtc?.(today,'00:00',timezone())||`${today}T00:00:00Z`),tomorrow=new Date(todayStart.getTime()+36*3600000),tomorrowKey=new Intl.DateTimeFormat('en-CA',{timeZone:timezone(),year:'numeric',month:'2-digit',day:'2-digit'}).format(tomorrow),todayEnd=new Date(window.Schedule?._test?.zonedToUtc?.(tomorrowKey,'00:00',timezone())||new Date(todayStart.getTime()+86400000).toISOString());
// Start independent dashboard requests immediately. Schedule entitlement is resolved in
// parallel instead of blocking payments, invoices, banking and Financials first.
const scheduleAccessPromise=window.SAAS.getScheduleAccess();
const basePromises=[client.from('customer_payments').select('amount,payment_date').eq('business_id',businessId).gte('payment_date',month).lt('payment_date',nextMonth),client.from('invoices').select('id,invoice_number,due_date,total,balance_due,amount_paid,lifecycle_state,customer_name').eq('business_id',businessId),client.from('expense_payments').select('amount,payment_date,funding_source').eq('business_id',businessId).gte('payment_date',month).lt('payment_date',nextMonth),client.from('bank_transactions').select('id',{count:'exact',head:true}).eq('business_id',businessId).neq('status','reconciled'),window.Financials?.dashboardSnapshot?window.Financials.dashboardSnapshot().then(data=>({data,error:null})).catch(error=>({data:null,error})):Promise.resolve({data:null,error:new Error('Financial snapshot unavailable')}),dashboardInvoiceCredits(client,businessId)];
const [baseRaw,scheduleAccess]=await Promise.all([Promise.all(basePromises),scheduleAccessPromise]);
if(token!==D.token||bid()!==businessId)return;
const scheduleRaw=await Promise.all([scheduleAccess.allowed?client.rpc('v6179_today_schedule',{p_from:todayStart.toISOString(),p_to:todayEnd.toISOString()}):Promise.resolve({data:[],error:null}),scheduleAccess.allowed?client.rpc('v6179_unscheduled_schedule_count'):Promise.resolve({data:0,error:null})]);
const obligationsPromise=obligationsSnapshot(client,businessId,today).catch(e=>{diag('obligations',e,businessId);return null});
const bankBookPromise=bankBookBalances(client,businessId,today).catch(e=>{diag('bank book balances',e,businessId);return null});
const cashMovementPromise=window.CashTransactions.ledger(today).then(rows=>window.CashTransactions.totals(rows,month,today)).catch(e=>{diag('posted cash movement',e,businessId);return null});
const compliance=window.FrindlyCompliance?.get?await window.FrindlyCompliance.get({today}).catch(e=>{console.warn('[Dashboard] compliance reminders unavailable',e);return[]}):[];
const raw=[baseRaw[0],baseRaw[1],baseRaw[2],scheduleRaw[0],baseRaw[3],scheduleRaw[1],baseRaw[4]];if(token!==D.token||bid()!==businessId)return;const [payments,invoices,expensePayments,todaySchedule,unreconciled,unscheduled,financial]=['customer payments','invoices','expense payments','today schedule','bank reconciliation','unscheduled jobs','financial snapshot'].map((name,i)=>result(name,raw[i],businessId));const fin=financial.ok?financial.data:null;D.fin=fin;const [obligations,bankBook,cashMovement]=await Promise.all([obligationsPromise,bankBookPromise,cashMovementPromise]);if(token!==D.token||bid()!==businessId)return;
const creditNotes=result('invoice credit notes',baseRaw[5],businessId),receivablesOk=invoices.ok&&creditNotes.ok,receivables=receivablesOk?dashboardReceivables(invoices.data,creditNotes.data):[];
const received=cashMovement?.moneyIn??null,expensePaid=cashMovement?.moneyOut??null,cashNet=cashMovement?cashMovement.closing-cashMovement.opening:null,outstanding=receivablesOk?receivables.reduce((s,x)=>s+x.balance_due,0):null,overdue=receivables.filter(x=>x.due_date&&x.due_date<today);const overdueAmount=overdue.reduce((s,x)=>s+num(x.balance_due),0),jobs=todaySchedule.ok?todaySchedule.data:[],scheduledHours=jobs.reduce((s,j)=>s+Math.max(0,(new Date(j.end_at)-new Date(j.start_at))/3600000),0),unscheduledCount=unscheduled.ok?Number(unscheduled.count??unscheduled.data??0):0;
let attentionHtml='';if(receivablesOk&&overdue.length)attentionHtml+=attention('Overdue invoices',overdue.length,'invoices');if(unreconciled.ok&&Number(unreconciled.count||0))attentionHtml+=attention('Unreconciled bank items',unreconciled.count,'bankreconciliation');if(scheduleAccess.allowed&&unscheduled.ok&&unscheduledCount>0)attentionHtml+=attention('Unscheduled jobs',unscheduledCount,'schedule');attentionHtml+=complianceAttention(compliance);if(!attentionHtml)attentionHtml='<div class="dash-empty">Nothing urgent here.</div>';
const currentInv=receivables,age=[{label:'Current',min:-Infinity,max:0},{label:'1–30 days',min:1,max:30},{label:'31–60 days',min:31,max:60},{label:'60+ days',min:61,max:Infinity}].map(b=>{let amount=0,count=0;for(const x of currentInv){if(!x.due_date)continue;const days=Math.floor((new Date(`${today}T00:00:00Z`)-new Date(`${x.due_date}T00:00:00Z`))/86400000);if(days>=b.min&&days<=b.max){amount+=num(x.balance_due);count++}}return {...b,amount,count}}),ageTotal=age.reduce((s,x)=>s+x.amount,0)||1;
const scheduleHtml=scheduleAccess.allowed?(todaySchedule.ok?(jobs.length?jobs.slice(0,5).map(j=>`<button data-go="schedule"><time>${new Intl.DateTimeFormat(undefined,{timeZone:timezone(),hour:'numeric',minute:'2-digit'}).format(new Date(j.start_at))}</time><span><strong>${esc(j.title)}</strong><small>${esc(j.customer_name||j.service_address||'Scheduled job')}</small></span><em>${esc(String(j.status||'scheduled').replaceAll('_',' '))}</em></button>`).join(''):'<div class="dash-empty">No jobs today. Your day is clear.</div>'):'<div class="dash-empty">Schedule unavailable.</div>'):'<div class="dash-empty">Schedule is not enabled for this account.</div>';
const business=window.SAAS.state.business,monthProfit=fin?.month?.operating,monthCosts=fin?num(fin.month.direct)+num(fin.month.indirect):null,fyProfit=fin?.fy?.operating,margin=fin?.month?.operatingMargin;
root.innerHTML=`<div class="dashboard-welcome"><div><span class="eyebrow">${greeting()}</span><h1>${esc(business.name||'Your business')}</h1><p>${new Intl.DateTimeFormat(undefined,{timeZone:timezone(),weekday:'long',day:'numeric',month:'long'}).format(new Date())}</p></div><div class="dashboard-actions"><button data-go="create"><i class="dashboard-action-icon">${icon('invoice')}</i><span>Create invoice</span></button><button data-go="expenses"><i class="dashboard-action-icon">${icon('expenses')}</i><span>Add expense</span></button><button data-go="jobcosting"><i class="dashboard-action-icon">${icon('quote')}</i><span>New quote</span></button>${scheduleAccess.allowed?`<button class="primary" data-go="schedule"><i class="dashboard-action-icon">${icon('calendar')}</i><span>Schedule job</span></button>`:''}</div></div>
<div class="dash-section-label">Business pulse</div><div class="dash-kpi-grid">${fin?kpi('sales','Sales this month',money(fin.month.sales),'invoices',pct(fin.month.sales,fin.previousMonth.sales),'blue'):`<div class="dash-kpi unavailable">Sales this month<strong>—</strong></div>`}${fin?kpi('expenses','Expenses this month',money(monthCosts),'expenses',pct(monthCosts,num(fin.previousMonth.direct)+num(fin.previousMonth.indirect)),'pink'):`<div class="dash-kpi unavailable">Expenses this month<strong>—</strong></div>`}${fin?kpi('profit','Profit this month',money(monthProfit),'financials',`<small>${num(margin).toFixed(1)}% margin</small>`,'green'):`<div class="dash-kpi unavailable">Profit this month<strong>—</strong></div>`}${outstanding!=null?kpi('invoice','Outstanding invoices',money(outstanding),'invoices',overdueAmount?`<small class="bad">${money(overdueAmount)} overdue</small>`:'<small>Nothing overdue</small>','orange'):`<div class="dash-kpi unavailable">Outstanding invoices<strong>—</strong></div>`}${fin?kpi('flag','FY sales (YTD)',money(fin.fy.sales),'financials',fin.previousFy?.sales?pct(fin.fy.sales,fin.previousFy.sales).replace('last month','last FY'):'','purple'):`<div class="dash-kpi unavailable">FY sales (YTD)<strong>—</strong></div>`}</div>
<div class="dash-grid top"><section class="dash-panel sales"><header>${panelHeading('sales','blue','Sales performance','Authoritative invoice sales trend')}<select id="dashTrendRange" class="dash-period-select"><option value="6" ${D.trendRange==='6'?'selected':''}>6 months</option><option value="12" ${D.trendRange==='12'?'selected':''}>12 months</option><option value="fy" ${D.trendRange==='fy'?'selected':''}>This FY</option></select></header><div id="dashSalesTrend" class="dash-sales-chart">${fin?'':'<div class="dash-empty">Financial data unavailable.</div>'}</div></section>

<section class="dash-panel"><header><div class="dash-heading"><i class="dash-heading-icon blue">${icon('pie')}</i><div><h2>Where your money went</h2><p id="dashExpenseSubtitle">Expenses by category · ${expenseRangeMeta()[0].toLowerCase()}</p></div></div><select id="dashExpenseRange" class="dash-period-select"><option value="this_month" ${D.expenseRange==='this_month'?'selected':''}>This month</option><option value="6" ${D.expenseRange==='6'?'selected':''}>6 months</option><option value="12" ${D.expenseRange==='12'?'selected':''}>12 months</option><option value="fy" ${D.expenseRange==='fy'?'selected':''}>This FY</option></select></header><div id="dashExpenseDonut">${fin?donut((fin.categoryPeriods||{}).this_month||fin.categories,'this month'):'<div class="dash-empty">Financial data unavailable.</div>'}</div></section>

<section class="dash-panel"><header>${panelHeading('calendar','purple','Today\'s schedule',`${jobs.length} job${jobs.length===1?'':'s'}${jobs.length?` · ${scheduledHours.toFixed(1)} scheduled hours`:''}`)}${scheduleAccess.allowed?'<button data-go="schedule" class="dash-link">View all →</button>':''}</header><div class="dash-schedule">${scheduleHtml}</div></section></div>
<div class="dash-grid lower"><section class="dash-panel"><header>${panelHeading('bank','blue','Cash movement','This month · posted bank movements')}</header>${cashMovement?`<div class="cash-metrics"><div><i class="cash-icon green">${icon('up')}</i><span>Money in</span><strong>${money(received)}</strong></div><div><i class="cash-icon pink">${icon('out')}</i><span>Money out</span><strong>${money(expensePaid)}</strong></div><div><i class="cash-icon blue">${icon('equal')}</i><span>Net movement</span><strong class="${cashNet>=0?'good':'bad'}">${money(cashNet)}</strong></div></div><p class="dash-footnote">Posted receipts and payments. Internal transfers are excluded; net movement includes transfers crossing period dates. This is cash movement, not profit.</p>`:'<div class="dash-empty">Cash movement unavailable.</div>'}</section>

<section class="dash-panel dash-bank-balances"><header>${panelHeading('bank','blue','Bank balances','Current book balances by account')}</header>${bankBookWidget(bankBook,today)}</section>

<section class="dash-panel dash-obligations"><header>${panelHeading('paid','purple','Money to set aside','Recorded liabilities and future planning')}</header>${obligationsHtml(obligations,fin)}</section>
</div>
<div class="dash-grid third"><section class="dash-panel"><header>${panelHeading('paid','blue','Getting paid','Outstanding invoices by ageing')}<button data-go="invoices" class="dash-link">View invoices →</button></header>${receivablesOk?`<div class="age-bar">${age.map(x=>`<i style="width:${x.amount/ageTotal*100}%"></i>`).join('')}</div><div class="age-grid">${age.map((x,i)=>`<div><span class="age-label"><i class="age-dot age-dot-${i}"></i>${x.label}</span><strong>${money(x.amount)}</strong><small>${x.count} invoice${x.count===1?'':'s'}</small></div>`).join('')}</div>`:'<div class="dash-empty">Invoice ageing unavailable.</div>'}</section>

<section class="dash-panel"><header>${panelHeading('alert','red','Needs attention','Small things worth acting on')}</header><div class="dash-attention">${attentionHtml}</div></section>
<section class="dash-panel fy-panel"><header>${panelHeading('sales','blue','Financial year so far',fin?`${esc(fin.fy.from)} – ${esc(fin.fy.to)}`:'Financial data unavailable')}</header>${fin?`<div class="fy-grid"><div><span>Sales (YTD)</span><strong>${money(fin.fy.sales)}</strong></div><div><span>Expenses (YTD)</span><strong>${money(num(fin.fy.direct)+num(fin.fy.indirect))}</strong></div><div><span>Profit (YTD)</span><strong>${money(fyProfit)}</strong><small>${num(fin.fy.operatingMargin).toFixed(1)}% margin</small></div><div><span>Average monthly sales</span><strong>${money(fin.averageMonthlySales)}</strong></div><div><span>Best sales month</span><strong>${esc(fin.bestSalesMonth?.label||'—')}</strong><small>${fin.bestSalesMonth?money(fin.bestSalesMonth.sales):''}</small></div><div><span>Months completed</span><strong>${fin.monthsCompleted} / 12</strong><div class="fy-progress"><i style="width:${Math.min(100,Math.max(0,num(fin.monthsCompleted)/12*100))}%"></i></div></div><div><span>GST position (YTD)</span><strong>${money(Math.abs(fin.gstPosition))}</strong><small>${fin.gstPosition>=0?'payable':'credit'}</small></div></div>`:'<div class="dash-empty">Financial-year snapshot unavailable.</div>'}</section></div>
`;
retryBind(root);renderTrend();renderExpenseDonut();
}catch(e){console.warn('[Dashboard] refresh failed',{message:e?.message||String(e),businessId});if(token===D.token&&bid()===businessId){root.innerHTML='<div class="phaseb-empty"><h1>Dashboard</h1><p>Dashboard data could not be loaded safely.</p><button class="secondary" id="dashRetry">Try again</button></div>';$('dashRetry').onclick=refresh}}finally{D.loading=false}}
window.Dashboard={onShow:refresh,refresh,_test:{state:D}};
})();
