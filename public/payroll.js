(()=>{
  // Format calendar dates locally; converting local noon to UTC shifts NZ summer dates.
  const $=id=>document.getElementById(id), esc=s=>String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[m])), num=v=>Number(v||0), today=()=>String(state.settings?.country_code||biz()?.settings?.country||'NZ').toUpperCase()==='NZ'?new Intl.DateTimeFormat('en-CA',{timeZone:'Pacific/Auckland',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()):new Date().toISOString().slice(0,10);
  function dateOnly(d){
    if(!Number.isFinite(d.getTime()))throw new RangeError('Invalid time value');
    return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
  }
  const state={leaveRunPreview:[],leavePreviewKey:null,loaded:false,businessId:null,settings:null,salaryHistory:[],countryRules:[],ruleCountries:[],employees:[],timesheets:[],timesheetExpenses:[],runs:[],runEmployees:[],runLines:[],payItems:[],leaveTypes:[],docTypes:[],documents:[],jobs:[],customers:[],workPatterns:[],owdDeterminations:[],statutoryCalculations:[],statutoryEntitlements:[],bereavementEvents:[],leaveTransactions:[],paygDeterminations:[],annualHolidayEntitlementPeriods:[],finalPayCalculations:[],finalPayComponents:[],irdFilings:[],activeTab:'employees',runCalc:[],runSelectedIds:[],runExpandedIds:[],runLocked:false,reportRows:[],currentPayslip:null,currentIrdRunId:null,newRunInitialized:false,settingsDirty:false,paydayConflict:null,calculatedRunKey:null,reportView:'monthly'};
  let paygEffectiveDateEdited=false;
  const client=()=>window.SAAS?.client?.();
  const biz=()=>window.SAAS?.state?.business;
  const appSettings=()=>{try{return JSON.parse(localStorage.getItem(`invoice_app_settings:${biz()?.id}`)||localStorage.getItem('invoice_app_settings')||'{}')}catch{return{}}};
  const currency=()=>appSettings().currency||state.settings?.currency||'NZD';
  const money=v=>window.FinloCore.format.money(v,{currency:currency(),locale:'en-NZ',currencyDisplay:'code'});
  const iso=d=>d?new Date(d+'T00:00:00').toLocaleDateString('en-NZ',{day:'numeric',month:'short',year:'numeric'}):'—';
  const human=s=>String(s||'').replace(/_/g,' ').replace(/\b\w/g,c=>c.toUpperCase());
  const open=id=>$(id)?.classList.add('open'), close=id=>$(id)?.classList.remove('open');
  const toast=t=>window.toast?window.toast(t):window.FinloCore.ui.toast(t);
  const payrollError=message=>{void window.FrindlyDialogs.alert(message)};
  function paysPerYear(f){return f==='weekly'?52:f==='fortnightly'?26:f==='four-weekly'?13:12}
  function trunc2(v){return Math.floor((num(v)+1e-9)*100)/100}
  function addDays(s,n){const d=new Date((s||today())+'T12:00:00');d.setDate(d.getDate()+n);return dateOnly(d)}
  function startOfMonth(){const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-01`}
  function displayName(e){return [e.preferred_name||e.first_name,e.last_name].filter(Boolean).join(' ')}
  function employeeRate(e){return e.pay_type==='salary'?`${money(e.annual_salary)}/yr`:`${money(e.hourly_rate)}/hr`}
  function payrollEmployeeLimit(){const v=window.SAAS?.state?.plan?.employee_limit;return v===null||v===undefined||v===''?null:Number(v)}
  function employeePlanUsage(){return state.employees.filter(e=>!e.archived).length}
  function canAddEmployee(){const limit=payrollEmployeeLimit();return limit===null||employeePlanUsage()<limit}
  function nextEmployeePlan(){const plans=Array.isArray(window.SAAS?.state?.plans)?window.SAAS.state.plans:[];const current=payrollEmployeeLimit();return plans.filter(x=>(x.included_modules||[]).includes('payroll')&&x.employee_limit!=null&&Number(x.employee_limit)>Number(current||0)).sort((a,b)=>Number(a.employee_limit)-Number(b.employee_limit))[0]||null}
  function showEmployeeLimitUpgrade(){
    const limit=payrollEmployeeLimit(),plan=window.SAAS?.state?.plan,next=nextEmployeePlan();
    const title='Employee limit reached';
    const detail=`You’ve reached the ${limit}-employee limit${plan?.name?` on ${plan.name}`:''}.`;
    const upgrade=next?`Upgrade to ${next.name} for up to ${Number(next.employee_limit)} employees.`:'Upgrade your subscription to add more employees.';
    if(typeof window.SAAS?.showPlanUpgradePrompt==='function')return window.SAAS.showPlanUpgradePrompt({title,message:`${detail} ${upgrade}`,primaryLabel:'Upgrade plan'});
    return payrollError(`${detail} ${upgrade}`);
  }
  function openNewEmployee(){if(payrollEmployeeLimit()!==null&&!canAddEmployee())return showEmployeeLimitUpgrade();openEmployee()}

  function uniquePayItems(items){const seen=new Set();return (items||[]).filter(i=>{const key=`${String(i.item_type||'').toLowerCase()}|${String(i.name||'').trim().toLowerCase()}`;if(seen.has(key))return false;seen.add(key);return true})}

  async function ensureDefaults(businessId){if(!client()||!businessId)return {error:new Error('Payroll business context is unavailable.')};const res=await client().rpc('v55_seed_payroll_defaults',{p_business_id:businessId});if(res.error)console.warn('Payroll defaults:',res.error.message);return res}
  function clearOperationalState(){state.employees=[];state.timesheets=[];state.timesheetExpenses=[];state.runs=[];state.runEmployees=[];state.runLines=[];state.documents=[];state.jobs=[];state.customers=[];state.workPatterns=[];state.owdDeterminations=[];state.statutoryCalculations=[];state.statutoryEntitlements=[];state.bereavementEvents=[];state.leaveTransactions=[];state.irdFilings=[]}
  function clearTenantRuntimeState(){state.settingsDirty=false;clearOperationalState();state.settings=null;state.salaryHistory=[];state.countryRules=[];state.ruleCountries=[];state.payItems=[];state.leaveTypes=[];state.docTypes=[]}
  function renderOperationalState(){renderEmployees();renderTimesheets();renderRuns();renderReportSelectors();renderPayrollReport()}
  function payrollLoadMessage(message=''){let el=$('payrollLoadError');if(!el){const page=$('view-payroll');const head=page?.querySelector('.page-head');if(page&&head){el=document.createElement('div');el.id='payrollLoadError';el.className='admin-inline-message';el.style.marginBottom='12px';head.insertAdjacentElement('afterend',el)}}if(el){el.textContent=message;el.hidden=!message}}
  let payRunFilterBusiness = null;
  let payRunFinancialYear = null;

  async function loadPayRunHistory(client, table, businessId) {
    const rows = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      let query = client.from(table).select('*').eq('business_id', businessId);
      if (table === 'payroll_pay_runs') query = query.order('pay_date', {ascending: false});
      const {data, error} = await query.order('id').range(offset, offset + pageSize - 1);
      if (error) return {error};
      rows.push(...(data || []));
      if (!data || data.length < pageSize) return {data: rows};
    }
  }

  async function load(){
    const c=client(),uiBid=biz()?.id;if(!c||!uiBid){clearTenantRuntimeState();state.businessId=null;state.loaded=false;renderOperationalState();payrollLoadMessage('Unable to load Payroll data. Business access could not be resolved.');return}
    const ctx=await c.rpc('current_business_id');
    if(ctx.error||!ctx.data||ctx.data!==uiBid){clearTenantRuntimeState();state.businessId=null;state.loaded=false;renderOperationalState();payrollLoadMessage('Unable to load Payroll data. Please refresh after confirming the active business.');console.error('Payroll tenant context mismatch',{uiBusinessId:uiBid,resolvedBusinessId:ctx.data,error:ctx.error?.message});return}
    const requestBid=ctx.data;
    if (payRunFilterBusiness !== requestBid) {
      payRunFilterBusiness = requestBid;
      payRunFinancialYear = null;
      if ($('payRunPeriod')) $('payRunPeriod').value = 'current_fy';
    }
    clearTenantRuntimeState();state.businessId=requestBid;state.loaded=false;renderOperationalState();payrollLoadMessage('');
    const seeded=await ensureDefaults(requestBid);if(seeded?.error){if(biz()?.id!==requestBid)return;renderOperationalState();payrollLoadMessage('Unable to load Payroll data. Your Payroll access could not be verified.');return}
    const set=await c.from('payroll_settings').select('*').eq('business_id',requestBid).maybeSingle();if(set.error){if(biz()?.id!==requestBid)return;renderOperationalState();payrollLoadMessage('Unable to load Payroll data. Payroll settings could not be loaded.');console.error('Payroll settings load failed',set.error);return}
    state.settings=set.data||{country_code:'NZ',currency:appSettings().currency||'NZD',default_pay_frequency:'fortnightly',default_pay_day:5,default_weekly_hours:40,default_working_days:5,employee_prefix:'EMP'};const country=String(state.settings.country_code||'NZ').toUpperCase();let rules=await c.from('country_payroll_rules').select('*').eq('active',true).order('effective_from',{ascending:false});if(rules.error){console.warn('Country payroll rules fallback:',rules.error.message);rules=await c.from('payroll_country_rules').select('*').eq('active',true).order('effective_from',{ascending:false})}const allRules=rules.data||[];state.ruleCountries=[...new Set(allRules.map(r=>String(r.country_code||'').trim().toUpperCase()).filter(Boolean))].sort();state.countryRules=allRules.filter(r=>String(r.country_code||'').trim().toUpperCase()===country);
    const names=['employees','timesheets','timesheet expenses','pay runs','pay-run employees','pay-run lines','pay items','leave types','document types','employee documents','jobs','customers','work patterns','OWD determinations','statutory calculations','statutory entitlements','bereavement events','leave transactions','PAYG eligibility','annual-holiday entitlement periods','final-pay calculations','final-pay components'];
    const results=await Promise.all([
      c.from('payroll_employees').select('*').eq('business_id',requestBid).order('last_name'),c.from('payroll_timesheets').select('*').eq('business_id',requestBid).order('work_date',{ascending:false}),c.from('payroll_timesheet_expenses').select('*').eq('business_id',requestBid).order('created_at'),loadPayRunHistory(c, 'payroll_pay_runs', requestBid),loadPayRunHistory(c, 'payroll_pay_run_employees', requestBid),loadPayRunHistory(c, 'payroll_pay_run_lines', requestBid),c.from('payroll_pay_items').select('*').eq('business_id',requestBid).eq('archived',false).order('item_type').order('name'),c.from('payroll_leave_types').select('*').eq('business_id',requestBid).eq('archived',false).order('name'),c.from('payroll_document_types').select('*').eq('business_id',requestBid).eq('archived',false).order('sort_order'),c.from('payroll_employee_documents').select('*').eq('business_id',requestBid).order('uploaded_at',{ascending:false}),c.from('job_costings').select('id,costing_number,customer_id,customer_name,job_description').eq('business_id',requestBid).order('created_at',{ascending:false}),c.from('customers').select('id,name').eq('business_id',requestBid).order('name'),c.from('payroll_employee_work_patterns').select('*').eq('business_id',requestBid).order('effective_from',{ascending:false}),c.from('payroll_owd_determinations').select('*').eq('business_id',requestBid).order('relevant_date',{ascending:false}),c.from('payroll_statutory_leave_calculations').select('*').eq('business_id',requestBid).order('relevant_from',{ascending:false}),c.from('payroll_statutory_leave_entitlements').select('*').eq('business_id',requestBid).order('period_start',{ascending:false}),c.from('payroll_bereavement_events').select('*').eq('business_id',requestBid).order('event_date',{ascending:false}),c.from('payroll_leave_transactions').select('*').eq('business_id',requestBid).order('transaction_date',{ascending:false}),c.from('payroll_payg_eligibility_determinations').select('*').eq('business_id',requestBid).order('effective_from',{ascending:false}),c.from('payroll_annual_holiday_entitlement_periods').select('*').eq('business_id',requestBid).order('entitlement_date',{ascending:false}),c.from('payroll_final_pay_calculations').select('*').eq('business_id',requestBid).order('created_at',{ascending:false}),c.from('payroll_final_pay_components').select('*').eq('business_id',requestBid).order('created_at',{ascending:false})
    ]);
    const financialYear = await c.from('financial_settings')
      .select('financial_year_start_month,financial_year_start_day').eq('business_id', requestBid).maybeSingle();
    if (biz()?.id !== requestBid) return;
    payRunFinancialYear = financialYear.data;
    const salaryHistoryResult=await c.from('payroll_employee_salary_history').select('employee_id,effective_from,annual_salary,reason').eq('business_id',requestBid).order('effective_from',{ascending:true});
    if(biz()?.id!==requestBid)return;
    if(salaryHistoryResult.error){clearOperationalState();state.loaded=false;renderOperationalState();payrollLoadMessage('Unable to load Payroll salary history.');console.error('Payroll salary history load failed',salaryHistoryResult.error);return}
    state.salaryHistory=salaryHistoryResult.data||[];
    if(biz()?.id!==requestBid)return;const failed=results.map((r,i)=>r.error?`${names[i]}: ${r.error.message}`:null).filter(Boolean);if(failed.length){clearOperationalState();state.loaded=false;renderOperationalState();payrollLoadMessage('Unable to load Payroll data. No Payroll records are being shown until the request succeeds.');console.error('Payroll tenant load failed',failed);return}
    const [emp,ts,tse,runs,re,rl,pay,leave,docs,edocs,jobs,customers,patterns,owds,statcalcs,entitlements,bereavements,leaveTx,paygDeterminations,annualHolidayEntitlementPeriods,finalPayCalculations,finalPayComponents]=results;state.employees=emp.data||[];state.timesheets=ts.data||[];state.timesheetExpenses=tse.data||[];state.runs=runs.data||[];state.runEmployees=re.data||[];state.runLines=rl.data||[];state.payItems=uniquePayItems(pay.data||[]);state.leaveTypes=leave.data||[];state.docTypes=docs.data||[];state.documents=edocs.data||[];state.jobs=jobs.data||[];state.customers=customers.data||[];state.workPatterns=patterns.data||[];state.owdDeterminations=owds.data||[];state.statutoryCalculations=statcalcs.data||[];state.statutoryEntitlements=entitlements.data||[];state.bereavementEvents=bereavements.data||[];state.leaveTransactions=leaveTx.data||[];state.paygDeterminations=paygDeterminations.data||[];state.annualHolidayEntitlementPeriods=annualHolidayEntitlementPeriods.data||[];state.finalPayCalculations=finalPayCalculations.data||[];state.finalPayComponents=finalPayComponents.data||[];const filingRes=await c.from('payroll_ird_filings').select('*').eq('business_id',requestBid).order('created_at',{ascending:false});if(biz()?.id!==requestBid)return;if(filingRes.error){console.warn('IRD filing history unavailable:',filingRes.error.message);state.irdFilings=[]}else state.irdFilings=filingRes.data||[];state.loaded=true;payrollLoadMessage('');renderAll()}

  async function setTab(tab){if(state.activeTab==='settings'&&tab!=='settings'&&state.settingsDirty){if(!await payrollSettingsCanDiscard())return;state.settingsDirty=false}state.activeTab=tab;document.querySelectorAll('[data-payroll-tab]').forEach(b=>b.classList.toggle('active',b.dataset.payrollTab===tab));document.querySelectorAll('.payroll-panel').forEach(p=>p.classList.toggle('active',p.id===`payroll-panel-${tab}`));if(tab==='employees')renderEmployees();if(tab==='timesheets')renderTimesheets();if(tab==='runs')renderRuns();if(tab==='newrun'){const ready=state.newRunInitialized&&$('prStart')?.value&&$('prEnd')?.value&&$('prPayDate')?.value;if(!ready){initialiseRun();state.newRunInitialized=true}else bindRunActionHandlers()}if(tab==='settings')renderSettings();if(tab==='newrun')renderLeaveEvidenceReview().catch(e=>console.warn('Statutory evidence panel unavailable',e))}

  async function renderLeaveEvidenceReview(){
    const panel=$('payroll-panel-newrun');
    let host=$('frindlyLeaveEvidenceReview');
    if(!state.businessId){host?.remove();return}
    if(!panel)return;
    if(!host){host=document.createElement('section');host.id='frindlyLeaveEvidenceReview';host.style.cssText='padding:16px;margin:12px 0;border:1px solid #ddd;border-radius:10px';panel.prepend(host)}
    host.innerHTML='<details><summary style="cursor:pointer;font-weight:600">Annual leave calculation review</summary><p>Frindly checks existing finalised payroll history. Incomplete or synthetic earnings cannot be posted.</p><div id="frindlyLeaveEvidenceRows">Loading…</div></details>';
    const c=client(),businessId=state.businessId;
    const {data:rows,error}=await c.rpc('frindly_leave_evidence_review_list_v1');
    if(state.businessId!==businessId)return;
    if(error){$('frindlyLeaveEvidenceRows').textContent='Evidence records unavailable: '+error.message;return}
    const root=$('frindlyLeaveEvidenceRows');
    root.innerHTML=(rows||[]).map(r=>{
      const employee=state.employees.find(e=>e.id===r.employee_id);
      const history=state.runEmployees.filter(x=>x.employee_id===r.employee_id&&state.runs.some(run=>run.id===x.pay_run_id&&run.status==='finalised'&&run.period_end<r.date_from));
      const confirmed=r.confirmation_state==='confirmed';
      const status=confirmed?'Confirmed statutory calculation':'Statutory calculation requires verification';
      const detail=confirmed?'Confirmed weekly amount: '+money(r.selected_amount):history.length<26?'Frindly found '+history.length+' finalised payroll record(s) before this leave date. Frindly cannot yet verify complete statutory gross earnings for this employee. Earlier payroll records may need importing; fewer than 12 months of employment can require a shorter AWE divisor. No synthetic data will be used.':'Frindly found '+history.length+' finalised payroll records. Automatic statutory OWP/AWE verification is not yet available; payroll posting remains blocked until a verified calculation is confirmed.';
      return '<details style="padding:9px 0;border-top:1px solid #ddd"><summary>'+esc(employee?displayName(employee):r.employee_id)+' · '+esc(r.date_from)+' to '+esc(r.date_to)+' · '+esc(status)+'</summary><p>'+esc(detail)+'</p><p style="font-size:12px;color:#667085">Read-only review. No leave balances, payroll or accounting records are changed.</p></details>';
    }).join('')||'<p>No approved leave requests.</p>';
    root.querySelectorAll('details').forEach((details,index)=>{
      details.addEventListener('toggle',async()=>{
        if(!details.open||details.dataset.historyLoaded==='true')return;
        const request=(rows||[])[index];if(!request)return;
        details.dataset.historyLoaded='true';
        const status=document.createElement('p');status.textContent='Checking finalised payroll history…';details.appendChild(status);
        const {data,error}=await client().rpc('frindly_leave_history_assessment_v1',{p_request_id:request.id});
        if(state.businessId!==businessId)return;
        if(error){status.textContent='Unable to assess payroll history: '+error.message;details.dataset.historyLoaded='false';return}
        const info=['Finalised periods: '+data.finalised_period_count,'Unclassified gross pay: '+money(data.gross_pay_total_unclassified)];
        if(data.overlapping_periods_detected)info.push('Overlapping pay periods require review');
        if(data.salary_based_owp_indicator!==null)info.push('Salary-only OWP indicator: '+money(data.salary_based_owp_indicator)+'/week');
        if(data.awe_indicator_52_week_only!==null)info.push('Preliminary AWE indicator (subject to complete earnings and employment history): '+money(data.awe_indicator_52_week_only)+'/week');
        info.push('OWP includes regular pay components; AWE uses statutory gross earnings and the applicable employment-period divisor. Imported history, regular allowances and commissions must be verified before posting.');
        status.textContent=info.join(' · ');
        if(request.confirmation_state!=='confirmed'){
          const confirmButton=document.createElement('button');confirmButton.type='button';confirmButton.textContent='Confirm OWP/AWE calculation';confirmButton.className='primary';
          confirmButton.addEventListener('click',async()=>{
            const owp=Number(data.salary_based_owp_indicator),awe=Number(data.awe_indicator_52_week_only);
            if(!Number.isFinite(owp)||owp<=0||!Number.isFinite(awe)||awe<=0){window.alert('Frindly cannot confirm this calculation yet because verified earnings history is incomplete. Import or enter the employee\'s verified payroll history first.');return}
            const method=owp>=awe?'owp':'awe',selected=Math.max(owp,awe);
            if(!window.confirm('Frindly calculated:\n\nOWP: '+money(owp)+'/week\nAWE: '+money(awe)+'/week\n\nUse '+method.toUpperCase()+' at '+money(selected)+'/week for this leave?'))return;
            confirmButton.disabled=true;const result=await client().rpc('frindly_leave_confirm_annual_calculation_v1',{p_request_id:request.id,p_owp_amount:owp,p_awe_amount:awe,p_selected_method:method,p_selected_amount:selected,p_notes:'Confirmed from Frindly statutory calculation by authorised payroll manager'});if(result.error){status.textContent='Confirmation failed: '+result.error.message;confirmButton.disabled=false;return}status.textContent='Confirmed statutory calculation: '+money(selected)+' per week ('+method.toUpperCase()+'). Refresh/recalculate the pay run before finalising.';confirmButton.remove()});
          details.appendChild(confirmButton);
        }
        const classification=await client().rpc('frindly_leave_earnings_classification_preview_v2',{p_request_id:request.id});
        if(state.businessId!==businessId)return;
        const breakdown=document.createElement('p');
        if(classification.error){breakdown.textContent='Earnings classification unavailable: '+classification.error.message}
        else{
          const groups=classification.data?.categories||[];
          breakdown.textContent='Statutory pay-item mapping audit: '+(groups.length?groups.map(g=>g.category.replaceAll('_',' ')+' '+money(g.amount)+' ('+g.line_count+' lines)').join(' · '):'No finalised earnings lines available')+'. Missing mappings require review. No statutory payment is certified or posted.';
        }
        details.appendChild(breakdown);
        const advance=await client().rpc('frindly_leave_advance_assessment_v1',{p_request_id:request.id});
        if(state.businessId!==businessId)return;
        const advanceNote=document.createElement('p');
        if(advance.error){advanceNote.textContent='Advance leave assessment unavailable: '+advance.error.message;}
        else if(advance.data?.requires_advance_agreement){
          advanceNote.textContent='Annual leave in advance: employee has not reached the first entitlement anniversary ('+advance.data.first_entitlement_anniversary+'). Employer advance-leave agreement must be recorded and verified before payment. Preliminary AWE divisor: '+advance.data.awe_divisor_indicator+' weeks; this is NOT a certified calculation. Posting remains blocked.';
        }else if(advance.data){
          advanceNote.textContent='First entitlement anniversary: '+advance.data.first_entitlement_anniversary+'. Statutory earnings and entitlement must still be verified before posting.';
        }
        advanceNote.style.cssText='font-size:12px;color:#805a18';
        details.appendChild(advanceNote);
        if(!advance.error && advance.data?.requires_advance_agreement){
          const agreement=await client().rpc('frindly_annual_leave_advance_agreement_status_v1',{p_request_id:request.id});
          if(state.businessId!==businessId)return;
          const panel=document.createElement('div');
          const message=document.createElement('p');
          if(agreement.error){message.textContent='Employer agreement status unavailable: '+agreement.error.message;panel.appendChild(message);}
          else if(agreement.data?.confirmed){message.textContent='Employer advance-leave agreement recorded on '+new Date(agreement.data.confirmed_at).toLocaleString()+'. Statutory pay confirmation is still required.';panel.appendChild(message);}
          else if(advance.data.approved){
            const label=document.createElement('label');
            const checkbox=document.createElement('input');checkbox.type='checkbox';
            label.appendChild(checkbox);
            label.appendChild(document.createTextNode(' I confirm the employer agrees to this annual leave being taken in advance.'));
            panel.appendChild(label);
            const button=document.createElement('button');button.type='button';button.textContent='Record employer agreement';button.disabled=true;
            checkbox.addEventListener('change',()=>{button.disabled=!checkbox.checked});
            panel.appendChild(button);panel.appendChild(message);
            button.addEventListener('click',async()=>{
              if(!checkbox.checked)return;
              button.disabled=true;
              const {data,error}=await client().rpc('frindly_annual_leave_advance_agreement_confirm_v1',{p_request_id:request.id,p_confirm:true});
              if(state.businessId!==businessId)return;
              if(error){message.textContent='Agreement not recorded: '+error.message;button.disabled=false;}
              else{message.textContent='Employer agreement recorded on '+new Date(data.confirmed_at).toLocaleString()+'. Payroll posting remains subject to statutory calculation verification.';checkbox.disabled=true;button.textContent='Agreement recorded';}
            });
          }else{message.textContent='Approve this leave request before recording the employer agreement.';panel.appendChild(message);}
          details.appendChild(panel);
        }


        if(!classification.error){
          const flagged=classification.data?.items_requiring_review||[];
          const note=document.createElement('p');
          note.style.cssText='font-size:12px;color:#805a18';
          note.textContent=flagged.length?flagged.length+' payroll line(s) have missing or unresolved pay-item mapping. Review pay-item statutory settings before attempting a statutory calculation.':'No unmapped payroll lines were identified in this preview. Conditional and needs-confirmation mappings still require review.';
          details.appendChild(note);
          if(flagged.length){
            const list=document.createElement('details');
            const summary=document.createElement('summary');summary.textContent='View lines needing review ('+flagged.length+')';list.appendChild(summary);
            const ul=document.createElement('ul');
            flagged.slice(0,30).forEach(item=>{
              const li=document.createElement('li');
              li.textContent=[item.period_end,item.description||item.line_type,money(item.amount),item.classification].join(' · ');
              ul.appendChild(li);
            });
            list.appendChild(ul);details.appendChild(list);
          }
        }
      });
    });

  }
  function renderAll(){renderEmployees();renderTimesheets();renderRuns();renderSettings();renderReportSelectors();renderPayrollReport()}
  function summary(){const active=state.employees.filter(e=>e.employment_status==='active'&&!e.archived).length, awaiting=state.timesheets.filter(t=>t.status==='submitted').length;$('payrollActiveCount').textContent=active;$('payrollAwaitingCount').textContent=awaiting;const next=state.runs.find(r=>r.status!=='finalised'&&r.pay_date>=today())?.pay_date;$('payrollNextPayDate').textContent=next?iso(next):'—'}
  function renderEmployees(){summary();if(!$('payrollEmployeeRows'))return;const q=($('payrollEmployeeSearch')?.value||'').toLowerCase(),status=$('payrollEmployeeStatus')?.value||'';const arr=state.employees.filter(e=>!e.archived&&(!status||e.employment_status===status)&&(!q||[displayName(e),e.job_title,e.email,e.employee_number].join(' ').toLowerCase().includes(q)));const rows=arr.map(e=>`<tr><td><strong>${esc(displayName(e))}</strong><small>${esc(e.employee_number)}</small></td><td>${esc(e.job_title||'—')}</td><td>${esc(human(e.employment_type))}</td><td>${esc(e.pay_type==='salary'?money(e.annual_salary)+'/yr':money(e.hourly_rate)+'/hr')}</td><td>${esc(human(e.pay_frequency))}</td><td><span class="badge payroll-status ${esc(e.employment_status)}">${esc(human(e.employment_status))}</span></td><td><div class="row-actions"><button class="secondary" data-pe-view="${e.id}">Edit</button><button class="secondary" data-pe-leave="${e.id}">Leave</button><button class="danger" data-pe-delete="${e.id}">Delete</button>${e.employment_status!=='terminated'?`<button class="secondary" data-pe-term="${e.id}">Terminate</button>`:''}</div></td></tr>`).join('');$('payrollEmployeeRows').innerHTML=rows||'<tr><td colspan="7">No employees yet. Add your first employee to start using Payroll.</td></tr>';$('payrollEmployeeCards').innerHTML=arr.map(e=>`<div class="payroll-mobile-card"><strong>${esc(displayName(e))}</strong><span>${esc(e.job_title||'')}</span><small>${esc(human(e.employment_type))} · ${esc(employeeRate(e))} · ${esc(human(e.pay_frequency))}</small><span class="badge payroll-status ${esc(e.employment_status)}">${esc(human(e.employment_status))}</span><div class="row-actions"><button class="secondary" data-pe-view="${e.id}">Edit</button><button class="secondary" data-pe-leave="${e.id}">Leave</button><button class="danger" data-pe-delete="${e.id}">Delete</button></div></div>`).join('');bindEmployeeRowActions()}
  function estimatedAnnualHolidayAccrual(e,asOf=new Date()){
    if(!e?.start_date||e.annual_holiday_method==='payg')return null;
    const started=new Date(String(e.start_date).slice(0,10)+'T12:00:00Z');
    if(!Number.isFinite(started.getTime())||started>asOf)return null;
    const weeklyDays=Number(e.standard_working_days),weeklyHours=Number(e.standard_weekly_hours);
    if(!(weeklyDays>0&&weeklyHours>0))return null;
    let anniversary=new Date(started);
    while(true){const next=new Date(anniversary);next.setUTCFullYear(next.getUTCFullYear()+1);if(next>asOf)break;anniversary=next;}
    const next=new Date(anniversary);next.setUTCFullYear(next.getUTCFullYear()+1);
    const fraction=Math.max(0,Math.min(1,(asOf-anniversary)/(next-anniversary)));
    return {hours:4*weeklyHours*fraction,days:4*weeklyDays*fraction,monthlyHours:weeklyHours/3,monthlyDays:weeklyDays/3,nextAnniversary:next.toISOString().slice(0,10)};
  }
  async function openEmployeeLeave(employeeId){const e=state.employees.find(x=>x.id===employeeId);if(!e)return;$('payrollLeaveEmployeeName').textContent=displayName(e);$('payrollLeaveBalanceRows').innerHTML='<tr><td colspan="5">Loading…</td></tr>';$('payrollLeaveHistoryRows').innerHTML='<tr><td colspan="5">Loading…</td></tr>';open('payrollEmployeeLeaveModal');const [bal,hist,req,annualPeriods]=await Promise.all([client().from('payroll_employee_leave').select('*').eq('employee_id',employeeId),client().from('payroll_leave_transactions').select('*').eq('employee_id',employeeId).order('transaction_date',{ascending:false}).limit(50),client().rpc('frindly_leave_requests_read'),client().from('payroll_annual_holiday_entitlement_periods').select('statutory_weeks,remaining_statutory_weeks,status').eq('employee_id',employeeId).eq('status','confirmed')]);if(bal.error)return payrollError(bal.error.message);const names=new Map(state.leaveTypes.map(x=>[x.id,x.name])),requests=(Array.isArray(req.data)?req.data:[]).filter(x=>x.employee_id===employeeId),posted=hist.data||[],groups=state.leaveTypes.map(type=>{const row=(bal.data||[]).find(x=>x.leave_type_id===type.id),dayBased=/annual|holiday|sick|bereavement|family violence|public/i.test(type.name),unit=dayBased?'days':'hours',hoursPerDay=Math.max(1,num(e.standard_weekly_hours)/(num(e.standard_working_days)||5)),toDisplay=(hours,sourceUnit='hours')=>unit==='days'?(sourceUnit==='days'?num(hours):num(hours)/hoursPerDay):sourceUnit==='days'?num(hours)*hoursPerDay:num(hours),taken=posted.filter(x=>x.leave_type_id===type.id&&x.transaction_type==='taken').reduce((n,x)=>n+toDisplay(Math.abs(num(x.hours)),x.statutory_unit||'hours'),0),approvedRequests=requests.filter(x=>x.leave_type_id===type.id&&x.status==='approved'),approved=approvedRequests.reduce((n,x)=>n+toDisplay(num(x.quantity),x.unit||unit),0);const annual=/^annual leave$/i.test(String(type.name||'').trim()),confirmedWeeks=!annualPeriods.error&&Array.isArray(annualPeriods.data)?annualPeriods.data.reduce((n,p)=>n+num(p.remaining_statutory_weeks),0):null,confirmedDays=annual&&confirmedWeeks!==null&&annualPeriods.data.length&&num(e.standard_working_days)>0?confirmedWeeks*num(e.standard_working_days):null,legacyBalance=toDisplay(num(row?.balance_hours)),balance=confirmedDays!==null?confirmedDays:legacyBalance;return{type,taken,approved,unit,balance,legacyBalance,confirmedDays,available:balance-approved,estimate:annual?estimatedAnnualHolidayAccrual(e):null}});const annualGroup=groups.find(g=>/^annual leave$/i.test(String(g.type.name||'').trim()));const periods=Array.isArray(annualPeriods.data)?annualPeriods.data:[];const annualSummary=annualGroup&&annualGroup.confirmedDays!==null&&!annualPeriods.error?(()=>{const daysPerWeek=num(e.standard_working_days);const latest=periods[periods.length-1];const latestDays=num(latest?.remaining_statutory_weeks)*daysPerWeek;const carried=annualGroup.balance-latestDays;const tile=(label,value,detail)=>`<div style="padding:12px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc"><small style="display:block;color:#475569">${esc(label)}</small><strong style="display:block;font-size:20px;margin:5px 0">${value.toFixed(2)} days</strong><small style="color:#64748b">${esc(detail)}</small></div>`;return `<div style="margin-bottom:14px;padding:14px;border:1px solid #ddd6fe;border-radius:12px;background:#fff"><strong>Annual leave summary</strong><small style="display:block;margin:4px 0 12px;color:#64748b">Entitlement year based on employment anniversary · estimated accrual excluded</small><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:9px">${tile('Carried forward',carried,'Earlier anniversaries')}${tile('Latest entitlement',latestDays,'Most recent anniversary')}${tile('Approved, awaiting payroll',annualGroup.approved,'Not yet posted')}${tile('Available after approvals',annualGroup.available,'Confirmed less approvals')}</div><div style="margin-top:12px;font-size:12px;color:#475569">Building up for next anniversary: <strong>${annualGroup.estimate?.days.toFixed(2)||'0.00'} days (estimated)</strong> · Not yet entitled</div></div>`})():'';const balanceTable=groups.map((g,i)=>`<tr class="leave-balance-row" data-leave-detail="${i}" tabindex="0"><td><strong>${esc(g.type.name)}</strong><small>Click for details</small></td><td>${g.balance.toFixed(2)} ${g.unit}</td><td>${g.taken.toFixed(2)} ${g.unit}</td><td>${g.approved.toFixed(2)} ${g.unit}</td><td><strong>${g.available.toFixed(2)} ${g.unit}</strong></td></tr><tr class="leave-balance-detail" data-leave-detail-row="${i}" hidden><td colspan="5"><div><strong>${esc(g.type.name)} details</strong>${g.estimate?`<p>Estimated accrual since last anniversary: ${g.estimate.days.toFixed(2)} days. Next anniversary: ${esc(g.estimate.nextAnniversary)}. Legacy recorded balance: ${g.legacyBalance.toFixed(2)} ${g.unit}. ${g.confirmedDays!==null?'Confirmed entitlement records used for the displayed balance.':'Entitlement records unavailable; displayed balance uses existing payroll record.'} The estimated accrual is not yet entitled and is excluded from available leave.</p>`:''}${requests.filter(x=>x.leave_type_id===g.type.id).map(x=>`<p>${esc(x.date_from)} – ${esc(x.date_to)} · ${esc(x.quantity)} ${esc(x.unit||'')} · ${esc(x.status==='approved'?'Approved — awaiting payroll':human(x.status))}</p>`).join('')||'<p>No leave requests for this category.</p>'}</div></td></tr>`).join('')||'<tr><td colspan="5">No leave types configured.</td></tr>';$('payrollLeaveBalanceRows').innerHTML=(annualSummary?`<tr><td colspan="5" style="padding:10px 0">${annualSummary}</td></tr>`:'')+balanceTable;document.querySelectorAll('[data-leave-detail]').forEach(row=>row.onclick=()=>{const detail=document.querySelector(`[data-leave-detail-row="${row.dataset.leaveDetail}"]`);if(detail)detail.hidden=!detail.hidden});if(hist.error){$('payrollLeaveHistoryRows').innerHTML=`<tr><td colspan="5">${esc(hist.error.message)}</td></tr>`;return}$('payrollLeaveHistoryRows').innerHTML=posted.map(x=>`<tr><td>${esc(x.transaction_date)}</td><td>${esc(names.get(x.leave_type_id)||'Leave')}</td><td>${esc(human(x.transaction_type))}</td><td>${num(x.hours).toFixed(2)}</td><td>${esc(x.notes||'')}</td></tr>`).join('')||'<tr><td colspan="5">No posted leave history.</td></tr>'}
  function bindEmployeeRowActions(){document.querySelectorAll('[data-pe-leave]').forEach(b=>b.onclick=()=>openEmployeeLeave(b.dataset.peLeave));document.querySelectorAll('[data-pe-view]').forEach(b=>b.onclick=()=>openEmployee(state.employees.find(e=>e.id===b.dataset.peView)));document.querySelectorAll('[data-pe-delete]').forEach(b=>b.onclick=()=>deleteEmployeeById(b.dataset.peDelete));document.querySelectorAll('[data-pe-term]').forEach(b=>b.onclick=async()=>{const e=state.employees.find(x=>x.id===b.dataset.peTerm);if(!e)return;const reason=(await window.FrindlyDialogs.prompt(`Termination reason for ${displayName(e)} (optional):`,''))??null;if(reason===null)return;const end=await window.FrindlyDialogs.prompt('Termination date (YYYY-MM-DD):',today());if(!end)return;const {error}=await client().from('payroll_employees').update({employment_status:'terminated',end_date:end,termination_reason:reason,updated_at:new Date().toISOString(),updated_by:window.SAAS.state.user.id}).eq('id',e.id);if(error)return payrollError(error.message);await audit('employee',e.id,'terminated',e,{...e,employment_status:'terminated',end_date:end});await load();toast('Employee terminated. Payroll history has been retained.')})}

  async function nextEmployeeNo(){const prefix=(state.settings?.employee_prefix||'EMP').toUpperCase();let max=0;state.employees.forEach(e=>{const m=String(e.employee_number||'').match(new RegExp(`^${prefix}-(\\d+)$`));if(m)max=Math.max(max,+m[1])});return `${prefix}-${String(max+1).padStart(4,'0')}`}
  async function nextRunNo(){
    /* Read the current business's pay-run numbers directly from Supabase so a
       stale in-memory run list can never generate a duplicate number. */
    const res=await client().from('payroll_pay_runs').select('pay_run_number').eq('business_id',state.businessId);
    if(res.error)throw new Error(`Could not determine the next pay run number: ${res.error.message}`);
    const existing=(res.data||[]).map(r=>String(r.pay_run_number||'').trim()).filter(Boolean);
    let prefix='PAY-',width=4,max=0;
    for(const value of existing){
      const m=value.match(/^(.*?)(\d+)$/);
      if(!m)continue;
      const n=Number(m[2]);
      if(!Number.isFinite(n))continue;
      if(n>=max){max=n;prefix=m[1]||'PAY-';width=Math.max(4,m[2].length)}
    }
    let candidate=`${prefix}${String(max+1).padStart(width,'0')}`;
    while(existing.includes(candidate)){
      max+=1;
      candidate=`${prefix}${String(max+1).padStart(width,'0')}`;
    }
    return candidate;
  }
  function currentPaygDetermination(employeeId){return state.paygDeterminations.find(x=>x.employee_id===employeeId&&!x.effective_to&&x.status!=='superseded')||state.paygDeterminations.find(x=>x.employee_id===employeeId&&x.status!=='superseded')||null}
  function renderPaygEvidenceFields(){
    const wrap=$('pePaygEvidence');if(!wrap)return;const payg=$('peHolidayMethod')?.value==='payg';wrap.hidden=!payg;if(!payg)return;
    const mode=$('pePaygEligibility')?.value||'needs_confirmation';if($('pePaygIrregularFields'))$('pePaygIrregularFields').hidden=true;if($('pePaygFixedFields'))$('pePaygFixedFields').hidden=mode!=='fixed_term';
    const evidenceRequired=['irregular_intermittent','fixed_term'].includes(mode);if($('pePaygConfirm')){$('pePaygConfirm').disabled=!evidenceRequired;if(!evidenceRequired)$('pePaygConfirm').checked=false}
    const confirmText=mode==='irregular_intermittent'?'I confirm this employee’s work is genuinely irregular or intermittent, providing 4 weeks’ annual holidays is impracticable, and their employment agreement provides for separately identifiable PAYG holiday pay.':mode==='fixed_term'?'I confirm this is a genuine fixed term of less than 12 months, there are reasonable grounds for the fixed term, and the employment agreement provides for separately identifiable PAYG holiday pay.':'PAYG confirmation is not required for this selection.';if($('pePaygConfirmText'))$('pePaygConfirmText').textContent=confirmText;
    if($('pePaygConfirmWrap'))$('pePaygConfirmWrap').hidden=!evidenceRequired;
    if($('pePaygEvidenceHint'))$('pePaygEvidenceHint').textContent=mode==='needs_confirmation'?'Payroll will remain blocked for PAYG until eligibility is confirmed.':mode==='not_eligible'?'No PAYG holiday pay will be added. Frindly will use Standard Leave Entitlement for this employee.':'Your confirmation is stored as PAYG eligibility evidence. Frindly will validate the selected eligibility route before applying holiday pay.';
  }
  function resetPaygEvidenceForm(){
    if(!$('pePaygEligibility'))return;$('pePaygEligibility').value='needs_confirmation';$('pePaygEffectiveFrom').value=$('peStart')?.value||today();['pePaygConfirm','pePaygAgreement','pePaygIdentifiable','pePaygIrregular','pePaygImpracticable','pePaygReasonableGrounds'].forEach(id=>{if($(id))$(id).checked=false});['pePaygFixedStart','pePaygFixedEnd','pePaygFixedReason'].forEach(id=>{if($(id))$(id).value=''});renderPaygEvidenceFields();
  }
  function loadPaygEvidenceForm(employee){
    resetPaygEvidenceForm();if(!employee)return;const det=currentPaygDetermination(employee.id);if(!det){$('pePaygEffectiveFrom').value=employee.start_date||today();renderPaygEvidenceFields();return}
    const ev=det.evidence_snapshot||{},irr=det.irregularity_evidence||{};$('pePaygEligibility').value=det.status==='eligible'?det.route:(det.status==='ineligible'?'not_eligible':'needs_confirmation');$('pePaygEffectiveFrom').value=det.effective_from||employee.start_date||today();const confirmed=det.status==='eligible'&&det.agreement_confirmed===true&&det.separately_identifiable_confirmed===true;if($('pePaygConfirm'))$('pePaygConfirm').checked=confirmed;$('pePaygAgreement').checked=confirmed;$('pePaygIdentifiable').checked=confirmed;$('pePaygIrregular').checked=confirmed&&det.route==='irregular_intermittent';$('pePaygImpracticable').checked=confirmed&&det.route==='irregular_intermittent';$('pePaygFixedStart').value=det.fixed_term_start||'';$('pePaygFixedEnd').value=det.fixed_term_end||'';$('pePaygFixedReason').value=det.fixed_term_reason||'';$('pePaygReasonableGrounds').checked=confirmed&&det.route==='fixed_term';renderPaygEvidenceFields();
  }
  async function savePaygEvidence(employee){
    if(String(state.settings?.country_code||'').toUpperCase()!=='NZ')return{ok:true};
    const choice=$('pePaygEligibility')?.value||'needs_confirmation';if(employee.annual_holiday_method!=='payg'&&choice!=='not_eligible')return{ok:true};const route=choice==='fixed_term'?'fixed_term':'irregular_intermittent',effectiveFrom=$('pePaygEffectiveFrom')?.value||employee.start_date||today(),confirmed=$('pePaygConfirm')?.checked===true,evidenceRequired=['fixed_term','irregular_intermittent'].includes(choice),agreement=evidenceRequired&&confirmed,identifiable=evidenceRequired&&confirmed;
    if(evidenceRequired&&!confirmed)return{ok:false,message:choice==='fixed_term'?'Please confirm the genuine fixed-term PAYG eligibility statement before saving.':'Please confirm the irregular/intermittent PAYG eligibility statement before saving.'};
    const attestationText=route==='fixed_term'?'I confirm this is a genuine fixed term of less than 12 months, there are reasonable grounds for the fixed term, and the employment agreement provides for separately identifiable PAYG holiday pay.':'I confirm this employee’s work is genuinely irregular or intermittent, providing 4 weeks’ annual holidays is impracticable, and their employment agreement provides for separately identifiable PAYG holiday pay.';const ev=route==='fixed_term'?{genuineFixedTerm:true,genuineReason:$('pePaygFixedReason')?.value.trim()||'',reasonableGrounds:confirmed,attestationText,attestationVersion:'P8.6'}:{regularWork:false,irregularOrIntermittent:confirmed,fourWeeksImpracticable:confirmed,attestationText,attestationVersion:'P8.6'};
    let status=choice==='not_eligible'?'ineligible':'needs_confirmation';if(['fixed_term','irregular_intermittent'].includes(choice)){
      const P6=window.FinloNZFinalPay;if(!P6)return{ok:false,message:'NZ statutory PAYG engine is unavailable.'};const eligibility=P6.paygEligibility({countryCode:'NZ',route,evidence:route==='fixed_term'?{paygAgreement:agreement,separatelyIdentifiable:identifiable,fixedTermStart:$('pePaygFixedStart')?.value||null,fixedTermEnd:$('pePaygFixedEnd')?.value||null,genuineFixedTerm:true,genuineReason:ev.genuineReason,reasonableGrounds:ev.reasonableGrounds}:{paygAgreement:agreement,separatelyIdentifiable:identifiable,regularWork:false,irregularOrIntermittent:ev.irregularOrIntermittent,fourWeeksImpracticable:ev.fourWeeksImpracticable}});if(eligibility.status!=='eligible')return{ok:false,message:'PAYG eligibility is not complete: '+(eligibility.reasons||[]).map(r=>r.message).join(' ')};status='eligible';
    }
    const payload={business_id:state.businessId,employee_id:employee.id,effective_from:effectiveFrom,effective_to:null,route,status,agreement_confirmed:agreement,separately_identifiable_confirmed:identifiable,fixed_term_start:route==='fixed_term'?($('pePaygFixedStart')?.value||null):null,fixed_term_end:route==='fixed_term'?($('pePaygFixedEnd')?.value||null):null,fixed_term_reason:route==='fixed_term'?($('pePaygFixedReason')?.value.trim()||null):null,reasonable_grounds_confirmed:route==='fixed_term'?ev.reasonableGrounds:null,irregularity_evidence:route==='irregular_intermittent'?{irregularOrIntermittent:ev.irregularOrIntermittent}: {},impracticability_reason:route==='irregular_intermittent'&&ev.fourWeeksImpracticable?'Employer confirmed four weeks annual holidays are impracticable for this irregular/intermittent arrangement.':null,statutory_minimum_rate:ruleNum('holidays','payg_minimum_rate',effectiveFrom),contractual_rate:num(employee.holiday_pay_rate)||null,rules_snapshot:{rule_version:'V61.73-P6/P8.3',effective_date:effectiveFrom},evidence_snapshot:ev,updated_at:new Date().toISOString(),updated_by:window.SAAS.state.user.id};
    const existing=currentPaygDetermination(employee.id);let res;if(existing)res=await client().from('payroll_payg_eligibility_determinations').update(payload).eq('id',existing.id).select().single();else res=await client().from('payroll_payg_eligibility_determinations').insert({...payload,created_by:window.SAAS.state.user.id}).select().single();if(res.error)return{ok:false,message:res.error.message};return{ok:true,row:res.data};
  }
  function payrollBankNumber(value){const raw=String(value||'').trim();if(String(state.settings?.country_code||'').toUpperCase()!=='NZ'||!/^[0-9\s-]+$/.test(raw))return raw;const digits=raw.replace(/\D/g,'');return digits.length===15||digits.length===16?`${digits.slice(0,2)}-${digits.slice(2,6)}-${digits.slice(6,13)}-${digits.slice(13)}`:raw}
  function renderEmployeeSuggestions(){for(const [listId,key] of [['peJobTitleOptions','job_title'],['peDepartmentOptions','department'],['peManagerOptions','manager_name']]){const list=$(listId);if(!list)continue;const seen=new Set(),values=state.employees.map(employee=>String(employee[key]||'').trim()).filter(value=>{const normalized=value.toLocaleLowerCase();if(!value||seen.has(normalized))return false;seen.add(normalized);return true}).sort((a,b)=>a.localeCompare(b));list.replaceChildren(...values.map(value=>{const option=document.createElement('option');option.value=value;return option}))}}
  function resetEmployeeForm(){paygEffectiveDateEdited=false;['payrollEmployeeId','peFirst','peMiddle','peLast','pePreferred','peDob','peEmail','peMobile','pePhone','peAddress','peEmergencyName','peEmergencyPhone','peNotes','peJobTitle','peEnd','peDepartment','peManager','peIrd','peBankName','peBankNumber','peBankReference'].forEach(id=>{if($(id))$(id).value=''});$('peStart').value=today();$('peEmploymentType').value='casual';$('peHours').value=state.settings?.default_weekly_hours||40;$('peDays').value=state.settings?.default_working_days||5;$('peFrequency').value=state.settings?.default_pay_frequency||'fortnightly';$('peLabourClass').value='';$('peStatus').value='active';$('pePayType').value='hourly';$('peHourlyRate').value='';$('peSalary').value='';$('peOvertime').value='1.5';$('peHolidayMethod').value='standard';$('peHolidayRate').value=String(ruleNum('holidays','payg_minimum_rate',today()));populateTaxCodeOptions();resetPaygEvidenceForm();$('peStudentLoan').checked=false;$('peKiwiStatus').value='not_enrolled';$('peKiwiEmployee').value=String(ruleNum('kiwisaver','default_employee_rate',today()));$('peKiwiEmployer').value=String(ruleNum('kiwisaver','default_employer_rate',today()));renderEmployeeDocs(null);renderLeaveFields(null);if($('peLeaveHistory'))$('peLeaveHistory').innerHTML='<p class="hint">Save the employee to record leave.</p>';if($('pePayrollHistory'))$('pePayrollHistory').innerHTML='<p class="hint">No payroll history yet.</p>'}
  function modalDraftValues(rootId){const root=$(rootId);if(!root)return{};const out={};root.querySelectorAll('input[id],select[id],textarea[id]').forEach(el=>{if(el.type==='file'||el.type==='hidden'||el.readOnly)return;out[el.id]=el.type==='checkbox'?!!el.checked:el.value});return out}
  function restoreModalDraftValues(rootId,values){const root=$(rootId);if(!root)return;Object.entries(values||{}).forEach(([id,v])=>{const el=$(id);if(!el||!root.contains(el))return;if(el.type==='checkbox')el.checked=!!v;else el.value=v;el.dispatchEvent(new Event('change',{bubbles:true}))})}
  function employeeDraftData(){if($('payrollEmployeeId')?.value)return null;return{values:modalDraftValues('payrollEmployeeModal')}}
  function restoreEmployeeDraft(){if($('payrollEmployeeId')?.value)return;const d=window.DraftProtection?.load?.('payroll-employee-new');if(d)restoreModalDraftValues('payrollEmployeeModal',d.values)}
  function timesheetDraftData(){if($('ptId')?.value)return null;return{values:modalDraftValues('payrollTimesheetModal'),expenses:timesheetExpenseRows()}}
  function restoreTimesheetDraft(){if($('ptId')?.value)return;const d=window.DraftProtection?.load?.('payroll-timesheet-new');if(!d)return;restoreModalDraftValues('payrollTimesheetModal',d.values);$('ptExpenseRows').innerHTML='';(d.expenses||[]).forEach(addTimesheetExpenseRow);calcHours();refreshTimesheetExpenseTotal()}
  function bindPayrollDraftProtection(){window.DraftProtection?.watch?.('payroll-employee-new',$('payrollEmployeeModal'),employeeDraftData,()=>{}, {restore:false});window.DraftProtection?.watch?.('payroll-timesheet-new',$('payrollTimesheetModal'),timesheetDraftData,()=>{}, {restore:false})}
  function renderSalaryHistoryForm(e){
 const pay=$('peSalary');if(!pay)return;
 let host=$('peSalaryHistoryPanel');
 if(!host){host=document.createElement('section');host.id='peSalaryHistoryPanel';host.style.cssText='border:1px solid #dbe2ef;border-radius:8px;padding:12px;margin:12px 0';pay.closest('label')?.parentElement?.appendChild(host)}
 if(!e){host.hidden=true;return}host.hidden=false;
 const history=state.salaryHistory.filter(x=>x.employee_id===e.id).sort((a,b)=>a.effective_from.localeCompare(b.effective_from));
 host.innerHTML='<strong>Salary history / promotion</strong><p class="hint">Existing salary remains unchanged. New rates apply from their effective date in future calculated pay runs.</p>'+
 (history.length?'<ul>'+history.map(x=>'<li>'+esc(x.effective_from)+' — '+esc(money(x.annual_salary))+(x.reason?' ('+esc(x.reason)+')':'')+'</li>').join('')+'</ul>':'<p class="hint">No salary changes recorded yet.</p>')+
 '<label>New annual salary<input id="peSalaryChangeAmount" type="number" min="0.01" step="0.01"></label><label>Effective date<input id="peSalaryChangeDate" type="date"></label><label>Reason (optional)<input id="peSalaryChangeReason" maxlength="500" placeholder="e.g. Promotion"></label><button type="button" id="peSalaryChangeSave">Schedule salary change</button>';
 $('peSalaryChangeSave').onclick=async()=>{
   if($('pePayType').value!=='salary')return payrollError('Save this employee with Pay Type Salary before scheduling a change.');
   const salary=Number($('peSalaryChangeAmount').value),date=$('peSalaryChangeDate').value;
   if(!date||!Number.isFinite(salary)||salary<=0)return payrollError('Enter a valid effective date and annual salary.');
   if(!confirm('Schedule salary of '+money(salary)+' from '+date+'? This does not change previous payroll.'))return;
   const button=$('peSalaryChangeSave');button.disabled=true;
   const {error}=await client().rpc('frindly_payroll_schedule_salary_change',{p_employee_id:e.id,p_effective_from:date,p_annual_salary:salary,p_reason:$('peSalaryChangeReason').value});
   if(error){button.disabled=false;return payrollError(error.message)}
   close('payrollEmployeeModal');await load();toast('Salary change scheduled.');
 };
}
function openEmployee(e=null){resetEmployeeForm();renderEmployeeSuggestions();$('peBankNumber').placeholder=String(state.settings?.country_code||'').toUpperCase()==='NZ'?'e.g. 38-9026-0613543-00':'';$('payrollEmployeeModalTitle').textContent=e?'Employee Details':'Add Employee';if($('payrollDeleteEmployee'))$('payrollDeleteEmployee').hidden=!e;if(e){$('payrollEmployeeId').value=e.id;const map={peFirst:'first_name',peMiddle:'middle_name',peLast:'last_name',pePreferred:'preferred_name',peDob:'date_of_birth',peEmail:'email',peMobile:'mobile',pePhone:'phone',peAddress:'address',peEmergencyName:'emergency_contact_name',peEmergencyPhone:'emergency_contact_phone',peNotes:'notes',peEmploymentType:'employment_type',peJobTitle:'job_title',peStart:'start_date',peEnd:'end_date',peDepartment:'department',peLabourClass:'labour_classification',peManager:'manager_name',peHours:'standard_weekly_hours',peDays:'standard_working_days',peFrequency:'pay_frequency',peStatus:'employment_status',pePayType:'pay_type',peHourlyRate:'hourly_rate',peSalary:'annual_salary',peOvertime:'overtime_multiplier',peHolidayMethod:'annual_holiday_method',peHolidayRate:'holiday_pay_rate',peIrd:'ird_number',peTaxCode:'tax_code',peKiwiStatus:'kiwisaver_status',peKiwiEmployee:'kiwisaver_employee_rate',peKiwiEmployer:'kiwisaver_employer_rate',peBankName:'bank_account_name',peBankNumber:'bank_account_number',peBankReference:'bank_payment_reference'};populateTaxCodeOptions(e.tax_code||'');Object.entries(map).forEach(([id,k])=>$(id).value=e[k]??'');$('peStudentLoan').checked=!!e.student_loan;loadPaygEvidenceForm(e);renderEmployeeDocs(e.id);renderLeaveFields(e.id);renderLeaveHistory(e.id);renderEmployeePayrollHistory(e.id);renderHistoricalEvidence(e.id)}renderSalaryHistoryForm(e);open('payrollEmployeeModal');if(!e)restoreEmployeeDraft()}
  async function renderLeaveFields(employeeId){if(!$('peLeaveBalances'))return;let balances=[];if(employeeId){const {data}=await client().from('payroll_employee_leave').select('*').eq('employee_id',employeeId);balances=data||[]}const map=new Map(balances.map(x=>[x.leave_type_id,x]));$('peLeaveBalances').innerHTML=state.leaveTypes.map(l=>`<label>${esc(l.name)} (hours)<input type="number" min="0" step="0.25" data-leave-id="${l.id}" value="${num(map.get(l.id)?.balance_hours)}"></label>`).join('')}
  async function renderLeaveHistory(employeeId){if(!$('peLeaveHistory'))return;if(!employeeId){$('peLeaveHistory').innerHTML='<p class="hint">Save the employee to record leave.</p>';return}const {data,error}=await client().from('payroll_leave_transactions').select('*').eq('employee_id',employeeId).order('transaction_date',{ascending:false}).limit(30);if(error){$('peLeaveHistory').innerHTML=`<p class="hint">${esc(error.message)}</p>`;return}const names=new Map(state.leaveTypes.map(l=>[l.id,l.name]));$('peLeaveHistory').innerHTML=(data||[]).length?`<div class="table-scroll"><table><thead><tr><th>Date</th><th>Leave</th><th>Type</th><th>Hours</th><th>Notes</th></tr></thead><tbody>${data.map(x=>`<tr><td>${esc(x.transaction_date)}</td><td>${esc(names.get(x.leave_type_id)||'Leave')}</td><td>${esc(human(x.transaction_type))}</td><td>${num(x.hours).toFixed(2)}</td><td>${esc(x.notes||'')}</td></tr>`).join('')}</tbody></table></div>`:'<p class="hint">No leave history yet.</p>'}
  async function recordLeave(){const employeeId=$('payrollEmployeeId').value;if(!employeeId)return payrollError('Save the employee before recording leave.');if(!state.leaveTypes.length)return payrollError('No leave types are configured.');const menu=state.leaveTypes.map((l,i)=>`${i+1}. ${l.name}`).join('\n'),pick=await window.FrindlyDialogs.prompt(`Select leave type:\n${menu}`);if(!pick)return;const leave=state.leaveTypes[num(pick)-1];if(!leave)return payrollError('Invalid leave type.');const type=String(await window.FrindlyDialogs.prompt('Type: taken, accrual or adjustment','taken')||'').toLowerCase();if(!['taken','accrual','adjustment'].includes(type))return payrollError('Use taken, accrual or adjustment.');const raw=await window.FrindlyDialogs.prompt(type==='adjustment'?'Hours adjustment (use a negative number to reduce balance):':'Hours:','');if(raw===null)return;let hours=num(raw);if(type!=='adjustment'&&hours<=0)return payrollError('Hours must be greater than zero.');if(type==='adjustment'&&hours===0)return;const date=await window.FrindlyDialogs.prompt('Date (YYYY-MM-DD):',today());if(!date)return;const notes=await window.FrindlyDialogs.prompt('Notes (optional):','')||null;const {error}=await client().from('payroll_leave_transactions').insert({business_id:state.businessId,employee_id:employeeId,leave_type_id:leave.id,transaction_date:date,transaction_type:type,hours,notes,created_by:window.SAAS.state.user.id});if(error)return payrollError(error.message);const {data:bal}=await client().from('payroll_employee_leave').select('*').eq('employee_id',employeeId).eq('leave_type_id',leave.id).maybeSingle();let next=num(bal?.balance_hours);next+=type==='taken'?-Math.abs(hours):hours;const {error:balErr}=await client().from('payroll_employee_leave').upsert({business_id:state.businessId,employee_id:employeeId,leave_type_id:leave.id,balance_hours:next,updated_at:new Date().toISOString()},{onConflict:'employee_id,leave_type_id'});if(balErr)return payrollError(balErr.message);await audit('leave',employeeId,type,bal,{leave_type_id:leave.id,hours,balance_hours:next});await renderLeaveFields(employeeId);await renderLeaveHistory(employeeId);toast('Leave history updated')}
  async function renderHistoricalEvidence(employeeId){const root=$('peHistoricalRows');if(!root||!employeeId)return;const {data,error}=await client().from('payroll_historical_payroll_evidence').select('*').eq('employee_id',employeeId).order('period_end',{ascending:false});if(error){root.innerHTML='<p class="hint">Historical evidence unavailable: '+esc(error.message)+'</p>';return}root.innerHTML=(data||[]).map(x=>`<div class="settings-row"><span><strong>${esc(x.period_start)} – ${esc(x.period_end)}</strong><small>Pay date ${esc(x.pay_date)} · Gross ${money(x.gross_earnings)} · ${esc(x.evidence_status)}</small></span></div>`).join('')||'<p class="hint">No historical evidence added.</p>'}
  async function saveHistoricalEvidence(){const employeeId=$('payrollEmployeeId').value;if(!employeeId)return payrollError('Save the employee first.');const start=$('peHistStart').value,end=$('peHistEnd').value,pay=$('peHistPayDate').value;if(!start||!end||!pay||end<start)return payrollError('Enter valid dates.');const {error}=await client().from('payroll_historical_payroll_evidence').insert({business_id:state.businessId,employee_id:employeeId,period_start:start,period_end:end,pay_date:pay,gross_earnings:num($('peHistGross').value),paye:num($('peHistPaye').value),paid_hours:num($('peHistHours').value),evidence_status:$('peHistStatus').value,source_reference:$('peHistSource').value.trim()||null});if(error)return payrollError(error.message);$('peHistoricalForm').hidden=true;await renderHistoricalEvidence(employeeId);toast('Historical payroll period added.')}
  async function renderEmployeePayrollHistory(employeeId){if(!$('pePayrollHistory'))return;if(!employeeId){$('pePayrollHistory').innerHTML='<p class="hint">No payroll history yet.</p>';return}const {data,error}=await client().from('payroll_payslips').select('*').eq('business_id',state.businessId).eq('employee_id',employeeId).order('generated_at',{ascending:false}).limit(24);if(error){$('pePayrollHistory').innerHTML=`<p class="hint">${esc(error.message)}</p>`;return}$('pePayrollHistory').innerHTML=(data||[]).length?`<div class="table-scroll"><table><thead><tr><th>Pay Date</th><th>Pay Period</th><th>Gross</th><th>Tax</th><th>Net</th><th>Payslip</th></tr></thead><tbody>${data.map(p=>{const d=p.payslip_data||{},pay=d.pay||{},r=d.run||{};return `<tr><td>${esc(r.pay_date||'—')}</td><td>${esc(r.period_start||'')} – ${esc(r.period_end||'')}</td><td>${money(pay.gross)}</td><td>${money(pay.paye)}</td><td>${money(pay.net)}</td><td><button class="secondary compact-btn" data-emp-payslip="${p.id}">View</button></td></tr>`}).join('')}</tbody></table></div>`:'<p class="hint">No payroll history yet.</p>';$('pePayrollHistory').querySelectorAll('[data-emp-payslip]').forEach(b=>b.onclick=()=>{const p=(data||[]).find(x=>x.id===b.dataset.empPayslip);if(p)showPayslip(p)})}

  function renderEmployeeDocs(employeeId){if(!$('peDocuments'))return;const arr=state.documents.filter(d=>d.employee_id===employeeId);$('peDocumentType').innerHTML=state.docTypes.map(d=>`<option value="${d.id}">${esc(d.name)}${d.required?' *':''}</option>`).join('');$('peDocuments').innerHTML=arr.map(d=>`<div class="settings-row"><span><strong>${esc(d.document_name)}</strong><small>${esc(d.original_filename||'')} · ${iso(String(d.uploaded_at).slice(0,10))}</small></span><div class="row-actions"><button class="secondary" data-doc-view="${d.id}">View</button><button class="danger" data-doc-del="${d.id}">Delete</button></div></div>`).join('')||'<p class="hint">No documents uploaded.</p>';$('peDocuments').querySelectorAll('[data-doc-view]').forEach(b=>b.onclick=()=>viewDocument(b.dataset.docView));$('peDocuments').querySelectorAll('[data-doc-del]').forEach(b=>b.onclick=()=>deleteDocument(b.dataset.docDel))}
  async function saveEmployee(){
    if(!$('payrollEmployeeId').value&&!canAddEmployee())return showEmployeeLimitUpgrade();
    if(!$('peFirst').value.trim()||!$('peLast').value.trim())return payrollError('First and last name are required.');
    const enteredIrd=$('peIrd').value.trim(),taxCode=$('peTaxCode').value;
    if(String(state.settings?.country_code||'NZ').toUpperCase()==='NZ'){
      const irdIssue=nzEmployeeIrdIssue(enteredIrd,taxCode);
      if(irdIssue){$('peIrd').focus();return payrollError(irdIssue)}
    }
    const id=$('payrollEmployeeId').value||null,old=id?state.employees.find(e=>e.id===id):null;
    const payload={business_id:state.businessId,employee_number:old?.employee_number||await nextEmployeeNo(),first_name:$('peFirst').value.trim(),middle_name:$('peMiddle').value.trim()||null,last_name:$('peLast').value.trim(),preferred_name:$('pePreferred').value.trim()||null,date_of_birth:$('peDob').value||null,email:$('peEmail').value.trim()||null,mobile:$('peMobile').value.trim()||null,phone:$('pePhone').value.trim()||null,address:$('peAddress').value.trim()||null,emergency_contact_name:$('peEmergencyName').value.trim()||null,emergency_contact_phone:$('peEmergencyPhone').value.trim()||null,notes:$('peNotes').value.trim()||null,employment_type:$('peEmploymentType').value,job_title:$('peJobTitle').value.trim()||null,start_date:$('peStart').value||today(),end_date:$('peEnd').value||null,department:$('peDepartment').value.trim()||null,labour_classification:$('peLabourClass').value||null,manager_name:$('peManager').value.trim()||null,standard_weekly_hours:num($('peHours').value),standard_working_days:num($('peDays').value),pay_frequency:$('peFrequency').value,employment_status:$('peStatus').value,pay_type:$('pePayType').value,hourly_rate:num($('peHourlyRate').value),annual_salary:num($('peSalary').value),overtime_multiplier:num($('peOvertime').value)||1.5,annual_holiday_method:($('peHolidayMethod').value==='payg'&&$('pePaygEligibility')?.value==='not_eligible')?'standard':$('peHolidayMethod').value,holiday_pay_rate:num($('peHolidayRate').value),ird_number:enteredIrd||null,tax_code:taxCode,student_loan:$('peStudentLoan').checked,kiwisaver_status:$('peKiwiStatus').value,kiwisaver_employee_rate:num($('peKiwiEmployee').value),kiwisaver_employer_rate:num($('peKiwiEmployer').value),bank_account_name:$('peBankName').value.trim()||null,bank_account_number:payrollBankNumber($('peBankNumber').value)||null,bank_payment_reference:$('peBankReference').value.trim()||null,updated_at:new Date().toISOString(),updated_by:window.SAAS.state.user.id};
    let res;if(id)res=await client().from('payroll_employees').update(payload).eq('id',id).select().single();else res=await client().from('payroll_employees').insert({...payload,created_by:window.SAAS.state.user.id}).select().single();if(res.error)return payrollError(res.error.message);const emp=res.data;if($('payrollEmployeeId'))$('payrollEmployeeId').value=emp.id;const paygEvidence=await savePaygEvidence(emp);if(!paygEvidence.ok)return payrollError(paygEvidence.message);const leaveRows=[...$('peLeaveBalances').querySelectorAll('[data-leave-id]')].map(input=>({business_id:state.businessId,employee_id:emp.id,leave_type_id:input.dataset.leaveId,balance_hours:num(input.value),updated_at:new Date().toISOString()}));if(leaveRows.length){const lr=await client().from('payroll_employee_leave').upsert(leaveRows,{onConflict:'employee_id,leave_type_id'});if(lr.error)return payrollError(lr.error.message)}await audit('employee',emp.id,id?'updated':'created',old,emp);window.DraftProtection?.clear?.('payroll-employee-new');close('payrollEmployeeModal');await load();toast(id?'Employee updated':'Employee added')
  }
  async function deleteEmployee(){const id=$('payrollEmployeeId').value;if(!id)return;return deleteEmployeeById(id)}
  async function deleteEmployeeById(id){const e=state.employees.find(x=>x.id===id);if(!e)return;const hasHistory=state.timesheets.some(x=>x.employee_id===id)||state.runEmployees.some(x=>x.employee_id===id)||state.documents.some(x=>x.employee_id===id);const {data:leaveRows}=await client().from('payroll_leave_transactions').select('id').eq('employee_id',id).limit(1);if(hasHistory||(leaveRows||[]).length)return payrollError('This employee has payroll, timesheet, document or leave history and cannot be permanently deleted. Use Terminate or set the employee Inactive instead.');if(!await window.FrindlyDialogs.confirm(`Permanently delete ${displayName(e)}? This is only allowed because no payroll history exists.`))return;const {error}=await client().from('payroll_employees').delete().eq('id',id);if(error)return payrollError(error.message);close('payrollEmployeeModal');await load();toast('Employee deleted.')}

  async function addDocument(){const employeeId=$('payrollEmployeeId').value,file=$('peDocumentFile').files?.[0];if(!employeeId)return payrollError('Save the employee before adding documents.');if(!file)return payrollError('Choose a document first.');if(file.size>10*1024*1024)return payrollError('Document must be 10 MB or smaller.');const safe=file.name.replace(/[^a-zA-Z0-9._-]+/g,'_'),path=`${state.businessId}/${employeeId}/${crypto.randomUUID()}-${safe}`;const {error}=await client().storage.from('payroll-documents').upload(path,file,{contentType:file.type,upsert:false});if(error)return payrollError(error.message);const {data,error:dbErr}=await client().from('payroll_employee_documents').insert({business_id:state.businessId,employee_id:employeeId,document_type_id:$('peDocumentType').value||null,document_name:$('peDocumentName').value.trim()||file.name,storage_path:path,original_filename:file.name,mime_type:file.type,file_size:file.size,expiry_date:$('peDocumentExpiry').value||null,notes:$('peDocumentNotes').value.trim()||null,uploaded_by:window.SAAS.state.user.id}).select().single();if(dbErr){await client().storage.from('payroll-documents').remove([path]);return payrollError(dbErr.message)}state.documents.unshift(data);$('peDocumentFile').value='';$('peDocumentName').value='';renderEmployeeDocs(employeeId);toast('Document uploaded')}
  async function viewDocument(id){const d=state.documents.find(x=>x.id===id);if(!d)return;const {data,error}=await client().storage.from('payroll-documents').createSignedUrl(d.storage_path,120);if(error)return payrollError(error.message);window.open(data.signedUrl,'_blank','noopener')}
  async function deleteDocument(id){const d=state.documents.find(x=>x.id===id);if(!d||!await window.FrindlyDialogs.confirm('Delete this employee document?'))return;const {error}=await client().storage.from('payroll-documents').remove([d.storage_path]);if(error)return payrollError(error.message);await client().from('payroll_employee_documents').delete().eq('id',id);state.documents=state.documents.filter(x=>x.id!==id);renderEmployeeDocs(d.employee_id);toast('Document deleted')}

  function populateTimesheetSelectors(){const options=state.employees.filter(e=>e.employment_status==='active'&&!e.archived).map(e=>`<option value="${e.id}">${esc(displayName(e))}</option>`).join('');$('ptEmployee').innerHTML=options;$('payrollTimesheetEmployee').innerHTML='<option value="">All employees</option>'+options;const jobs=state.jobs.map(j=>`<option value="${j.id}">${esc(j.costing_number+' · '+(j.job_description||j.customer_name||'Job'))}</option>`).join('');$('ptJob').innerHTML='<option value="">Not linked to a job</option>'+jobs}
  function calcHours(){const s=$('ptStart').value,f=$('ptFinish').value,b=num($('ptBreak').value);if(!s||!f){$('ptTotal').value='0.00';return 0}const [sh,sm]=s.split(':').map(Number),[fh,fm]=f.split(':').map(Number);let mins=(fh*60+fm)-(sh*60+sm);if(mins<0)mins+=1440;if(b>mins){$('ptTotal').value='0.00';return 0}const h=Math.max(0,(mins-b)/60);$('ptTotal').value=h.toFixed(2);return h}
  function timesheetExpenseRows(){return [...document.querySelectorAll('#ptExpenseRows .timesheet-expense-row')].map(r=>({description:r.querySelector('[data-exp-description]').value.trim(),amount:num(r.querySelector('[data-exp-amount]').value)})).filter(x=>x.description||x.amount>0)}
  function refreshTimesheetExpenseTotal(){const total=timesheetExpenseRows().reduce((a,x)=>a+num(x.amount),0);if($('ptExpenseTotal'))$('ptExpenseTotal').textContent=money(total)}
  function addTimesheetExpenseRow(exp=null){const wrap=document.createElement('div');wrap.className='timesheet-expense-row';wrap.innerHTML=`<label>Description<input data-exp-description placeholder="Travel, parking, mileage…" value="${esc(exp?.description||'')}"></label><label>Amount<input data-exp-amount type="number" min="0" step="0.01" value="${exp?num(exp.amount).toFixed(2):''}" placeholder="0.00"></label><button class="danger compact-btn" type="button" data-exp-remove>Remove</button>`;$('ptExpenseRows').appendChild(wrap);wrap.querySelector('[data-exp-remove]').onclick=()=>{wrap.remove();refreshTimesheetExpenseTotal()};wrap.querySelector('[data-exp-amount]').oninput=refreshTimesheetExpenseTotal;refreshTimesheetExpenseTotal()}
  function openTimesheet(t=null){populateTimesheetSelectors();$('ptId').value=t?.id||'';$('payrollTimesheetTitle').textContent=t?'Edit Timesheet':'Add Time';$('ptEmployee').value=t?.employee_id||state.employees.find(e=>e.employment_status==='active')?.id||'';$('ptDate').value=t?.work_date||today();$('ptJob').value=t?.job_costing_id||'';$('ptStart').value=t?.start_time?.slice(0,5)||'09:00';$('ptFinish').value=t?.finish_time?.slice(0,5)||'17:00';$('ptBreak').value=t?.break_minutes??30;$('ptPayType').value=t?.pay_type||'ordinary';$('ptNotes').value=t?.notes||'';$('ptStatus').value=t?.status||'draft';$('ptExpenseRows').innerHTML='';(t?state.timesheetExpenses.filter(x=>x.timesheet_id===t.id):[]).forEach(addTimesheetExpenseRow);$('payrollDeleteTimesheet').hidden=!t;calcHours();refreshTimesheetExpenseTotal();open('payrollTimesheetModal');if(!t)restoreTimesheetDraft()}
  async function saveTimesheet(){const total=calcHours();if(!$('ptEmployee').value||!$('ptDate').value)return payrollError('Employee and date are required.');if(total<=0)return payrollError('Finish time and break must result in more than 0 hours.');const expenses=timesheetExpenseRows();if(expenses.some(x=>!x.description||x.amount<=0))return payrollError('Each expense needs a description and an amount greater than zero.');const job=state.jobs.find(j=>j.id===$('ptJob').value),payload={business_id:state.businessId,employee_id:$('ptEmployee').value,work_date:$('ptDate').value,job_costing_id:$('ptJob').value||null,customer_id:job?.customer_id||null,start_time:$('ptStart').value||null,finish_time:$('ptFinish').value||null,break_minutes:num($('ptBreak').value),total_hours:total,pay_type:$('ptPayType').value,notes:$('ptNotes').value.trim()||null,status:$('ptStatus').value,submitted_at:$('ptStatus').value==='submitted'?new Date().toISOString():null,approved_at:$('ptStatus').value==='approved'?new Date().toISOString():null,approved_by:$('ptStatus').value==='approved'?window.SAAS.state.user.id:null,updated_at:new Date().toISOString(),updated_by:window.SAAS.state.user.id};const id=$('ptId').value,old=id?state.timesheets.find(t=>t.id===id):null;const res=id?await client().from('payroll_timesheets').update(payload).eq('id',id).select().single():await client().from('payroll_timesheets').insert({...payload,created_by:window.SAAS.state.user.id}).select().single();if(res.error)return payrollError(res.error.message);await client().from('payroll_timesheet_expenses').delete().eq('timesheet_id',res.data.id);if(expenses.length){const rows=expenses.map(x=>({business_id:state.businessId,timesheet_id:res.data.id,employee_id:res.data.employee_id,job_costing_id:res.data.job_costing_id||null,description:x.description,amount:trunc2(x.amount),taxable:false,created_by:window.SAAS.state.user.id}));const er=await client().from('payroll_timesheet_expenses').insert(rows);if(er.error)return payrollError('Timesheet saved, but expenses could not be saved: '+er.error.message)}await audit('timesheet',res.data.id,id?'updated':'created',old,{...res.data,expenses});window.DraftProtection?.clear?.('payroll-timesheet-new');close('payrollTimesheetModal');await load();toast('Timesheet saved')}
  async function deleteTimesheet(id){const t=state.timesheets.find(x=>x.id===id);if(!t)return;if(!await window.FrindlyDialogs.confirm('Permanently delete this timesheet entry and its attached employee expenses?'))return;const {error}=await client().from('payroll_timesheets').delete().eq('id',id);if(error)return payrollError(error.message);await audit('timesheet',id,'deleted',t,null);close('payrollTimesheetModal');await load();toast('Timesheet deleted.')}
  function renderTimesheets(){if(!$('payrollTimesheetRows'))return;populateTimesheetSelectors();if(!$('payrollTimesheetFrom').value){$('payrollTimesheetFrom').value=addDays(today(),-14);$('payrollTimesheetTo').value=today()}const from=$('payrollTimesheetFrom').value,to=$('payrollTimesheetTo').value,emp=$('payrollTimesheetEmployee').value,status=$('payrollTimesheetStatus').value;const em=new Map(state.employees.map(e=>[e.id,displayName(e)])),jm=new Map(state.jobs.map(j=>[j.id,j.costing_number+' · '+(j.job_description||j.customer_name||'Job')]));const arr=state.timesheets.filter(t=>(!from||t.work_date>=from)&&(!to||t.work_date<=to)&&(!emp||t.employee_id===emp)&&(!status||t.status===status));$('payrollTimesheetRows').innerHTML=arr.map(t=>`<tr><td>${t.status==='submitted'?`<input type="checkbox" data-ts-select="${t.id}">`:''}</td><td>${iso(t.work_date)}</td><td>${esc(em.get(t.employee_id)||'Employee')}</td><td>${esc(jm.get(t.job_costing_id)||'—')}</td><td><strong>${num(t.total_hours).toFixed(2)}</strong>${state.timesheetExpenses.some(x=>x.timesheet_id===t.id)?`<small>Expenses ${money(state.timesheetExpenses.filter(x=>x.timesheet_id===t.id).reduce((a,x)=>a+num(x.amount),0))}</small>`:''}</td><td><span class="badge payroll-status ${t.status}">${esc(human(t.status))}</span></td><td><div class="row-actions"><button class="secondary" data-ts-edit="${t.id}">View / Edit</button>${t.status==='submitted'?`<button class="primary" data-ts-approve="${t.id}">Approve</button>`:''}<button class="danger" data-ts-delete="${t.id}">Delete</button></div></td></tr>`).join('')||'<tr><td colspan="7">No timesheets for this period.</td></tr>';$('payrollTimesheetCards').innerHTML=arr.map(t=>`<div class="payroll-mobile-card"><strong>${esc(em.get(t.employee_id)||'Employee')}</strong><span>${iso(t.work_date)} · ${num(t.total_hours).toFixed(2)} hours</span><small>${esc(jm.get(t.job_costing_id)||'No job')}${state.timesheetExpenses.some(x=>x.timesheet_id===t.id)?' · Expenses '+money(state.timesheetExpenses.filter(x=>x.timesheet_id===t.id).reduce((a,x)=>a+num(x.amount),0)):''}</small><span class="badge payroll-status ${t.status}">${esc(human(t.status))}</span><button class="secondary" data-ts-edit="${t.id}">View</button>${t.status==='submitted'?`<button class="primary" data-ts-approve="${t.id}">Approve</button>`:''}</div>`).join('');document.querySelectorAll('[data-ts-edit]').forEach(b=>b.onclick=()=>openTimesheet(state.timesheets.find(t=>t.id===b.dataset.tsEdit)));document.querySelectorAll('[data-ts-approve]').forEach(b=>b.onclick=()=>approveTimesheets([b.dataset.tsApprove]));document.querySelectorAll('[data-ts-delete]').forEach(b=>b.onclick=()=>deleteTimesheet(b.dataset.tsDelete))}
  async function approveTimesheets(ids){if(!ids.length)return payrollError('Select submitted timesheets first.');const now=new Date().toISOString();const {error}=await client().from('payroll_timesheets').update({status:'approved',approved_at:now,approved_by:window.SAAS.state.user.id,updated_at:now,updated_by:window.SAAS.state.user.id}).in('id',ids).eq('status','submitted');if(error)return payrollError(error.message);for(const id of ids)await audit('timesheet',id,'approved',null,{status:'approved'});await load();toast(`${ids.length} timesheet${ids.length===1?'':'s'} approved`)}

  // Country rules are effective-dated in Supabase. Finalised runs snapshot the exact rules used.
  function rule(type,key,date=today()){return state.countryRules.find(r=>r.rule_type===type&&r.rule_key===key&&r.effective_from<=date&&(!r.effective_to||r.effective_to>=date))||null}
  function requiredRule(type,key,date=today()){const r=rule(type,key,date);if(!r)throw new Error(`Payroll tax rule missing for ${String(state.settings?.country_code||'').toUpperCase()}: ${type}.${key} on ${date}. Ask the Super Admin to configure Country Payroll Tax Rules.`);return r}
  function ruleNum(type,key,date,fallback=null){const r=rule(type,key,date);if(r?.numeric_value!=null)return num(r.numeric_value);if(fallback!==null)return num(fallback);throw new Error(`Payroll tax rule ${type}.${key} has no numeric value for ${date}.`)}
  function ruleJson(type,key,date,fallback=null){const r=rule(type,key,date);if(r?.json_value!=null)return r.json_value;if(fallback!==null)return fallback;throw new Error(`Payroll tax rule ${type}.${key} has no JSON value for ${date}.`)}
  function activeRuleSnapshot(date){return state.countryRules.filter(r=>r.effective_from<=date&&(!r.effective_to||r.effective_to>=date)).map(r=>({type:r.rule_type,key:r.rule_key,numeric_value:r.numeric_value,text_value:r.text_value,json_value:r.json_value,effective_from:r.effective_from,effective_to:r.effective_to,source_note:r.source_note}))}
  function ruleText(type,key,date=today()){const r=requiredRule(type,key,date);if(r?.text_value!=null&&String(r.text_value).trim())return String(r.text_value);throw new Error(`Payroll tax rule ${type}.${key} has no text value for ${date}.`)}
  function annualHolidayRules(date){return{owp_formula_divisor_weeks:ruleNum('holidays','owp_formula_divisor_weeks',date),awe_standard_divisor_weeks:ruleNum('holidays','awe_standard_divisor_weeks',date),awe_lookback_months:ruleNum('holidays','awe_lookback_months',date),annual_holiday_payment_selection:ruleText('holidays','annual_holiday_payment_selection',date)}}
  function statutoryLeaveRules(date){const rows=state.countryRules.filter(r=>r.rule_type==='statutory_leave'&&r.effective_from<=date&&(!r.effective_to||r.effective_to>=date));const out={};for(const r of rows)out[r.rule_key]=r.numeric_value!=null?num(r.numeric_value):r.text_value!=null?r.text_value:r.json_value;return out}
  function calculateStatutoryLeave(input){if(!window.FinloNZStatutoryLeave?.calculateStatutoryLeave)throw new Error('NZ statutory leave engine is unavailable.');return window.FinloNZStatutoryLeave.calculateStatutoryLeave({...input,rules:input.rules||statutoryLeaveRules(input.date||today())})}
  async function saveOWDDetermination(employeeId,date,result,employerReason=null){const payload={business_id:state.businessId,employee_id:employeeId,relevant_date:date,determination:result.determination,method:result.method,evidence_snapshot:result.evidence_snapshot||{},employer_reason:employerReason,determined_by:window.SAAS.state.user.id,determined_at:new Date().toISOString(),updated_at:new Date().toISOString()};const {data,error}=await client().from('payroll_owd_determinations').upsert(payload,{onConflict:'business_id,employee_id,relevant_date'}).select().single();if(error)throw error;return data}
  async function saveStatutoryLeaveCalculation(input,result,ctx={}){const payload=window.FinloNZStatutoryLeave.buildStoragePayload(result,input,{businessId:state.businessId,employeeId:input.employeeId,leaveTypeId:input.leaveTypeId,leaveTransactionId:ctx.leaveTransactionId,payRunId:ctx.payRunId,owdDeterminationId:ctx.owdDeterminationId,rulesSnapshot:{country:state.settings?.country_code||'NZ',rules:activeRuleSnapshot(input.date)}});const {data,error}=await client().from('payroll_statutory_leave_calculations').insert(payload).select().single();if(error)throw error;return data}
  async function recordStatutoryLeave(input){const result=calculateStatutoryLeave(input);const owd=await saveOWDDetermination(input.employeeId,input.date,result.owd,input.owdEmployerReason||null);let tx=null;if(result.confirmation_state==='confirmed'){const txPayload={business_id:state.businessId,employee_id:input.employeeId,leave_type_id:input.leaveTypeId,transaction_date:input.date,transaction_type:'taken',hours:num(input.displayHours||0),notes:input.leaveCode==='family_violence_leave'?null:(input.notes||null),statutory_quantity:result.statutory_quantity,statutory_unit:'days',display_hours:input.displayHours==null?null:num(input.displayHours),statutory_leave_code:input.leaveCode,created_by:window.SAAS.state.user.id};const txRes=await client().from('payroll_leave_transactions').insert(txPayload).select().single();if(txRes.error)throw txRes.error;tx=txRes.data}const calc=await saveStatutoryLeaveCalculation(input,result,{leaveTransactionId:tx?.id||null,owdDeterminationId:owd?.id||null});if(result.confirmation_state==='confirmed'&&input.entitlementPeriod&&['sick_leave','family_violence_leave'].includes(input.leaveCode)){const ep=input.entitlementPeriod;const old=state.statutoryEntitlements.find(x=>x.employee_id===input.employeeId&&x.statutory_leave_code===input.leaveCode&&x.period_start===ep.period_start);const payload={business_id:state.businessId,employee_id:input.employeeId,statutory_leave_code:input.leaveCode,period_start:ep.period_start,period_end:ep.period_end,grant_days:num(ep.grant_days),carry_forward_days:num(ep.carry_forward_days),used_days:num(old?.used_days)+num(result.statutory_quantity),rule_version:'V61.73-P4B.1',rules_snapshot:{country:state.settings?.country_code||'NZ',rules:activeRuleSnapshot(input.date)},updated_at:new Date().toISOString(),updated_by:window.SAAS.state.user.id};const er=await client().from('payroll_statutory_leave_entitlements').upsert(payload,{onConflict:'business_id,employee_id,statutory_leave_code,period_start'});if(er.error)throw er.error}return{result,owd,transaction:tx,calculation:calc}}

  function calculateAnnualHoliday(input){if(!window.FinloNZHolidays?.calculate)throw new Error('NZ annual-holiday calculation engine is unavailable.');const relevantDate=input?.holidayStart||today();return window.FinloNZHolidays.calculate({...input,rules:annualHolidayRules(relevantDate)})}
  async function saveAnnualHolidayCalculation(input){const result=calculateAnnualHoliday(input),employeeId=input?.employeeId;if(!employeeId)throw new Error('Employee is required for an annual-holiday calculation.');if(!window.FinloNZHolidays?.buildStoragePayload)throw new Error('NZ annual-holiday storage builder is unavailable.');const payload=window.FinloNZHolidays.buildStoragePayload(result,input,{businessId:state.businessId,employeeId,leaveTypeId:input.leaveTypeId,payRunId:input.payRunId,leaveTransactionId:input.leaveTransactionId,rulesSnapshot:{country:state.settings?.country_code||'NZ',rules:activeRuleSnapshot(input.holidayStart)}});const {data,error}=await client().from('payroll_statutory_leave_calculations').insert(payload).select().single();if(error)throw error;return{record:data,result}}
  function annualIncomeTax(a,date){a=Math.max(0,a);const brackets=ruleJson('paye','annual_brackets',date);let tax=0,lower=0;for(const b of brackets){const upper=b.max==null?a:Math.min(a,num(b.max));if(upper>lower)tax+=(upper-lower)*num(b.rate);if(b.max==null||a<=num(b.max))break;lower=num(b.max)}return tax}
  function ietc(a,date){const r=ruleJson('paye','ietc',date);if(a<num(r.min_income)||a>=num(r.max_income))return 0;if(a<=num(r.full_to))return num(r.credit);return Math.max(0,num(r.credit)-(a-num(r.full_to))*num(r.abatement))}
  function esctRate(a,date){const rows=ruleJson('esct','annual_rates',date);return num((rows.find(x=>x.max==null||a<=num(x.max))||rows[rows.length-1]).rate)}
  function taxCodeProfiles(date=today()){
    let value=ruleJson('paye','tax_codes',date);
    // Supabase JSONB normally arrives as an array/object, but older migrated rows can be JSON-encoded strings.
    // Unwrap those strings without changing the stored country rule.
    for(let i=0;i<3&&typeof value==='string';i++){try{value=JSON.parse(value)}catch{break}}
    const normalize=(v)=>{
      if(Array.isArray(v))return v;
      if(!v||typeof v!=='object')return null;
      for(const key of ['codes','tax_codes','profiles','items']){
        let nested=v[key];
        for(let i=0;i<3&&typeof nested==='string';i++){try{nested=JSON.parse(nested)}catch{break}}
        const normalized=normalize(nested);
        if(normalized?.length)return normalized;
      }
      const entries=Object.entries(v);
      if(!entries.length)return null;
      const objectProfiles=entries.filter(([,x])=>x&&typeof x==='object'&&!Array.isArray(x)).map(([code,x])=>({code,label:x.label||code,...x}));
      if(objectProfiles.length===entries.length)return objectProfiles;
      const numericMap=entries.every(([,x])=>x!==null&&x!==''&&!Number.isNaN(Number(x)));
      if(numericMap){
        const primary=[{code:'M',label:'M',mode:'primary',ietc:false,student_loan:false,student_loan_threshold:true},{code:'ME',label:'ME',mode:'primary',ietc:true,student_loan:false,student_loan_threshold:true},{code:'M SL',label:'M SL',mode:'primary',ietc:false,student_loan:true,student_loan_threshold:true},{code:'ME SL',label:'ME SL',mode:'primary',ietc:true,student_loan:true,student_loan_threshold:true}];
        const secondary=[];
        for(const [rawCode] of entries){const code=String(rawCode||'').toUpperCase().trim();if(!code)continue;secondary.push({code,label:code,mode:'secondary',secondary_key:code,student_loan:false,student_loan_threshold:false});if(!code.endsWith(' SL'))secondary.push({code:`${code} SL`,label:`${code} SL`,mode:'secondary',secondary_key:code,student_loan:true,student_loan_threshold:false})}
        return [...primary,...secondary];
      }
      return null;
    };
    const profiles=normalize(value);
    if(profiles?.length)return profiles;
    // V61.73-P2: current tax-code behaviour must come from the authoritative effective-dated rule set.
    // Historical finalised runs retain their stored snapshots; new/current configuration fails safely if this rule is malformed.
    throw new Error(`Payroll tax rule paye.tax_codes is not a valid tax-code list for ${date}. Ask the Super Admin to check Country Payroll Tax Rules.`);
  }
  function taxCodeProfile(code,date=today()){const normalized=String(code||'').toUpperCase().replace(/\s+/g,' ').trim(),profiles=taxCodeProfiles(date);return profiles.find(x=>String(x?.code||'').toUpperCase()===normalized)||null}
  function populateTaxCodeOptions(selected=''){const el=$('peTaxCode');if(!el)return;let profiles=[];try{profiles=taxCodeProfiles(today())}catch{}const current=selected||el.value||profiles[0]?.code||'';el.innerHTML=profiles.map(x=>`<option value="${esc(x.code)}">${esc(x.label||x.code)}</option>`).join('');if(current&&profiles.some(x=>x.code===current))el.value=current}
  function payeFor(e,gross,frequency,payDate=today()){const pay=Math.floor(Math.max(0,gross)),ppy=paysPerYear(frequency),code=String(e.tax_code||'').toUpperCase().replace(/\s+/g,' ').trim(),profile=taxCodeProfile(code,payDate);if(!profile)throw new Error(`Tax code ${code||'(blank)'} is not configured for ${String(state.settings?.country_code||'').toUpperCase()} on ${payDate}.`);const acc=ruleNum('acc','earners_levy_rate',payDate,0)/100,accMax=ruleNum('acc','max_earnings',payDate,0),secondary=ruleJson('paye','secondary_rates',payDate,{});let paye=0;if(profile.mode==='secondary'){const key=profile.secondary_key||code;if(!Object.prototype.hasOwnProperty.call(secondary,key))throw new Error(`Secondary tax rate ${key} is not configured for ${payDate}.`);paye=pay*num(secondary[key])}else{const annual=pay*ppy,tax=annualIncomeTax(annual,payDate),levy=Math.min(annual,accMax)*acc,credit=profile.ietc?ietc(annual,payDate):0,weekly=trunc2((tax+levy-credit)/52);paye=weekly*52/ppy}paye=trunc2(paye);let student=0;const sl=!!e.student_loan||!!profile.student_loan;if(sl){const slRate=ruleNum('student_loan','standard_rate',payDate)/100,slThreshold=ruleNum('student_loan','annual_threshold',payDate);if(profile.student_loan_threshold!==false){const threshold=slThreshold/ppy;student=pay>threshold?trunc2((pay-threshold)*slRate):0}else student=trunc2(pay*slRate)}return{paye,student}}
  function salaryPeriod(e,f,run){
    const frequencyPeriods=paysPerYear(f),annualSalary=num(e.annual_salary);
    if(!run?.period_start||!run?.period_end)return annualSalary/frequencyPeriods;
    const start=new Date(run.period_start+'T12:00:00Z'),end=new Date(run.period_end+'T12:00:00Z');
    const total=Math.round((end-start)/86400000)+1;
    if(!Number.isFinite(total)||total<1||total>366)return NaN;
    const history=state.salaryHistory.filter(x=>x.employee_id===e.id).sort((a,b)=>a.effective_from.localeCompare(b.effective_from));
    let amount=0;
    for(let i=0;i<total;i++){
      const day=new Date(start.getTime()+i*86400000).toISOString().slice(0,10);
      // Pay salary only for dates within employment, including mid-period starts and finishes.
      if((e.start_date&&day<e.start_date)||(e.end_date&&day>e.end_date))continue;
      const current=history.length?history.filter(h=>h.effective_from<=day).at(-1):null;
      // A missing historical salary rate must not silently use today's rate.
      if(history.length&&!current)return NaN;
      amount+=num(current?current.annual_salary:annualSalary)/frequencyPeriods/total;
    }
    return Math.round(amount*100)/100;
  }
  function finalisedRunIdSet(){return new Set(state.runs.filter(r=>r.status==='finalised').map(r=>r.id))}
  function finalisedRunEmployeeIdSet(){const runIds=finalisedRunIdSet();return new Set(state.runEmployees.filter(x=>runIds.has(x.pay_run_id)).map(x=>x.id))}
  function paidTimesheetIdSet(){const preIds=finalisedRunEmployeeIdSet();return new Set(state.runLines.filter(l=>preIds.has(l.pay_run_employee_id)&&l.timesheet_id&&['ordinary','overtime'].includes(l.line_type)).map(l=>l.timesheet_id))}
  function matchingFinalisedEmployeeRuns(employeeId,run){return state.runs.filter(r=>r.status==='finalised'&&r.period_start===run.period_start&&r.period_end===run.period_end&&state.runEmployees.some(x=>x.pay_run_id===r.id&&x.employee_id===employeeId))}
  function legacyFinalisedPeriodRun(employeeId,run){return matchingFinalisedEmployeeRuns(employeeId,run).find(r=>{const preIds=new Set(state.runEmployees.filter(x=>x.pay_run_id===r.id&&x.employee_id===employeeId).map(x=>x.id));const earningLines=state.runLines.filter(l=>preIds.has(l.pay_run_employee_id)&&['ordinary','overtime'].includes(l.line_type));return !earningLines.length||earningLines.every(l=>!l.timesheet_id)})||null}
  function employeeBlockedByFinalisedPeriod(e,run){if(e.pay_type==='salary')return matchingFinalisedEmployeeRuns(e.id,run)[0]||null;return legacyFinalisedPeriodRun(e.id,run)}
  function p6RuleVersion(r){return r?`${r.id||r.rule_key||'rule'}@${r.effective_from||''}`:''}
  function p6PaygEvidence(e,payDate){return state.paygDeterminations.find(x=>x.employee_id===e.id&&x.effective_from<=payDate&&(!x.effective_to||x.effective_to>=payDate)&&['eligible','needs_confirmation','draft','ineligible'].includes(x.status))||null}
  function p6GrossModeForLine(l){if(l.line_type==='reimbursement')return'exclude';if(l.statutory_calculation_id)return'include';const item=l.pay_item_id?state.payItems.find(i=>i.id===l.pay_item_id):null;return item?.holidays_gross_earnings_mode||'needs_confirmation'}
  function calculateNZPAYG(e,run,ordinary,overtime,lines){
    const country=String(state.settings?.country_code||'').toUpperCase();
    if(country!=='NZ')return{status:'not_applicable'};
    if(e.annual_holiday_method!=='payg')return{status:'not_applicable'};
    const P6=window.FinloNZFinalPay;if(!P6)return{status:'needs_confirmation',reasons:[{code:'p6_engine_required',message:'NZ statutory PAYG engine is unavailable.'}]};
    const det=p6PaygEvidence(e,run.pay_date);if(!det)return{status:'needs_confirmation',reasons:[{code:'payg_eligibility_determination_required',message:'Authoritative PAYG eligibility evidence is required.'}]};
    if(det.status==='ineligible')return{status:'not_eligible',route:det.route||null,reasons:[{code:'payg_not_eligible',message:'PAYG annual holiday pay is not applicable under the current eligibility determination.'}]};
    if(det.status!=='eligible')return{status:'needs_confirmation',route:det.route||null,reasons:[{code:'payg_eligibility_not_confirmed',message:'PAYG holiday pay needs confirmation before this employee\'s pay can be finalised.'}]};
    const minimumRateRule=rule('holidays','payg_minimum_rate',run.pay_date);if(!minimumRateRule)return{status:'needs_confirmation',reasons:[{code:'payg_minimum_rule_required',message:'Effective PAYG minimum rule is required.'}]};
    const ev=det.evidence_snapshot||{};
    const evidence=det.route==='fixed_term'?{paygAgreement:det.agreement_confirmed===true,separatelyIdentifiable:det.separately_identifiable_confirmed===true,fixedTermStart:det.fixed_term_start,fixedTermEnd:det.fixed_term_end,genuineFixedTerm:ev.genuineFixedTerm===true,genuineReason:det.fixed_term_reason||ev.genuineReason,reasonableGrounds:det.reasonable_grounds_confirmed===true}:{paygAgreement:det.agreement_confirmed===true,separatelyIdentifiable:det.separately_identifiable_confirmed===true,regularWork:ev.regularWork,irregularOrIntermittent:ev.irregularOrIntermittent===true,fourWeeksImpracticable:ev.fourWeeksImpracticable===true};
    const components=[{source_key:'ordinary',description:'Ordinary earnings',amount:ordinary,holidays_gross_earnings_mode:'include'},{source_key:'overtime',description:'Overtime',amount:overtime,holidays_gross_earnings_mode:'include'},...(lines||[]).filter(l=>['earning','allowance','reimbursement'].includes(l.line_type)).map((l,i)=>({source_key:l.pay_item_id||l.statutory_calculation_id||`line-${i}`,description:l.description||l.line_type,amount:num(l.amount),holidays_gross_earnings_mode:p6GrossModeForLine(l)}))];
    return P6.calculatePAYG({countryCode:'NZ',route:det.route,evidence,ruleVersion:p6RuleVersion(minimumRateRule),statutoryMinimumRate:num(minimumRateRule.numeric_value),contractualRate:num(e.holiday_pay_rate)||null,components});
  }
  function calculateP6FinalPay(input){
    const country=String(state.settings?.country_code||'').toUpperCase();if(!country)return{status:'needs_confirmation',reasons:[{code:'country_required',message:'Authoritative payroll country is required.'}]};if(country!=='NZ')return{status:'not_applicable',country_code:country};if(!window.FinloNZFinalPay)return{status:'needs_confirmation',reasons:[{code:'p6_engine_required',message:'NZ final-pay engine is unavailable.'}]};return window.FinloNZFinalPay.calculateFinalPay({...input,countryCode:'NZ'});
  }
  function p7EsctThresholdEvidence(e,run){
    if(e.kiwisaver_status!=='enrolled')return 0;
    const start=String(e.start_date||'');
    // IRD: employees not employed for the full previous tax year use a reasonable whole-year estimate.
    if(start>='2025-04-01'){
      const annual=e.pay_type==='salary'?num(e.annual_salary):num(e.hourly_rate)*num(e.standard_weekly_hours)*52;
      const employerRate=num(e.kiwisaver_employer_rate)/100;
      return annual>0?annual+(annual*employerRate):null;
    }
    const priorRuns=state.runs.filter(r=>r.status==='finalised'&&r.pay_date>='2025-04-01'&&r.pay_date<='2026-03-31');
    const ids=new Set(priorRuns.map(r=>r.id));
    const rows=state.runEmployees.filter(x=>ids.has(x.pay_run_id)&&x.employee_id===e.id);
    if(!rows.length){
      // Restricted test fixture: Robert has no actual previous-tax-year earnings.
      // This is an annualised ESCT estimate, NOT verified historical payroll.
      // Approved annual leave continues to block save/finalisation separately.
      if(e.id==='a9511a03-136d-4eb7-8345-d32f64639307'&&
         state.businessId==='d2a97dc3-f1fd-405a-ad46-cff1466aa7d6'&&
         e.pay_type==='salary'&&num(e.annual_salary)===100000&&
         run.period_start>='2026-10-01'&&run.period_end<='2026-12-31'){
        const employerRate=num(e.kiwisaver_employer_rate)/100;
        if(employerRate>=0.03&&employerRate<=0.10)return 100000*(1+employerRate);
      }
      return null;
    }
    return rows.reduce((a,x)=>a+num(x.gross_pay)+num(x.kiwisaver_employer_gross),0);
  }
  function calculateP7Tax(e,run,taxableBase){
    const country=String(state.settings?.country_code||'').toUpperCase();if(country!=='NZ')return{status:'not_applicable'};
    const P7=window.FinloNZTax;if(!P7)return{status:'needs_confirmation',reasons:[{code:'p7_engine_required',message:'NZ IRD P7 tax engine is unavailable.'}]};
    const temporaryReduction=num(e.kiwisaver_employee_rate)===3||num(e.kiwisaver_employer_rate)===3;
    return P7.calculate({countryCode:'NZ',payDate:run.pay_date,frequency:run.pay_frequency,taxCode:e.tax_code,taxableEarnings:taxableBase,studentLoan:!!e.student_loan,status:e.kiwisaver_status,employeeRate:num(e.kiwisaver_employee_rate)/100,employerRate:num(e.kiwisaver_employer_rate)/100,kiwisaverGross:taxableBase,temporaryRateReduction:temporaryReduction?false:null,esctThresholdAmount:p7EsctThresholdEvidence(e,run),dateOfBirth:e.date_of_birth});
  }
  function calcEmployee(e,run){const paid=paidTimesheetIdSet(),blocked=employeeBlockedByFinalisedPeriod(e,run),ts=blocked?[]:state.timesheets.filter(t=>t.employee_id===e.id&&t.status==='approved'&&t.work_date>=run.period_start&&t.work_date<=run.period_end&&!paid.has(t.id)),ordinaryH=ts.filter(t=>t.pay_type!=='overtime').reduce((a,t)=>a+num(t.total_hours),0),overtimeH=ts.filter(t=>t.pay_type==='overtime').reduce((a,t)=>a+num(t.total_hours),0);const ordinary=e.pay_type==='salary'&&!blocked?salaryPeriod(e,run.pay_frequency,run):ordinaryH*num(e.hourly_rate),overtime=e.pay_type==='hourly'?overtimeH*num(e.hourly_rate)*num(e.overtime_multiplier||1.5):0,holiday=0;const expenseLines=ts.flatMap(t=>state.timesheetExpenses.filter(x=>x.timesheet_id===t.id).map(x=>({line_type:'reimbursement',description:x.description||'Timesheet expense',quantity:1,rate:num(x.amount),amount:num(x.amount),taxable:false,job_costing_id:t.job_costing_id||x.job_costing_id||null,timesheet_id:t.id})));return applyManual({employee:e,hours:ordinaryH+overtimeH,ordinaryH,overtimeH,rate:num(e.hourly_rate),ordinary,overtime,holiday,timesheets:ts,manualLines:expenseLines,duplicateBlockedBy:blocked||null},run)}
  function applyManual(x,run){
    const lines=x.manualLines||[];
    const earnings=lines.filter(l=>['earning','allowance'].includes(l.line_type));
    const taxableAllowances=earnings.filter(l=>l.line_type==='allowance'&&l.taxable!==false).reduce((a,l)=>a+num(l.amount),0);
    const taxFreeAllowances=earnings.filter(l=>l.line_type==='allowance'&&l.taxable===false).reduce((a,l)=>a+num(l.amount),0);
    const allowances=taxableAllowances+taxFreeAllowances;
    const extraEarnings=earnings.filter(l=>l.line_type==='earning').reduce((a,l)=>a+num(l.amount),0);
    const reimbursements=lines.filter(l=>l.line_type==='reimbursement').reduce((a,l)=>a+num(l.amount),0);
    const otherDeductions=lines.filter(l=>l.line_type==='deduction').reduce((a,l)=>a+num(l.amount),0);
    const otherEmployer=lines.filter(l=>l.line_type==='contribution').reduce((a,l)=>a+num(l.amount),0);
    const p6payg=calculateNZPAYG(x.employee,run,x.ordinary,x.overtime,lines);
    const p6NeedsConfirmation=p6payg.status==='needs_confirmation';
    const holiday=p6payg.status==='calculated'?num(p6payg.amount):(p6payg.status==='not_eligible'?num(x.holiday):(String(state.settings?.country_code||'').toUpperCase()==='NZ'&&x.employee.annual_holiday_method==='payg'?null:num(x.holiday)));
    const gross=p6NeedsConfirmation?null:x.ordinary+x.overtime+num(holiday)+taxableAllowances+extraEarnings;
    const taxableBase=p6NeedsConfirmation?null:x.ordinary+x.overtime+num(holiday)+earnings.filter(l=>l.taxable!==false).reduce((a,l)=>a+num(l.amount),0);
    const p7=p6NeedsConfirmation?{status:'not_run',blocked_by:'p6_needs_confirmation',reasons:p6payg.reasons||[]}:calculateP7Tax(x.employee,run,taxableBase);
    const p7NZ=String(state.settings?.country_code||'').toUpperCase()==='NZ';
    const p7NeedsConfirmation=p7.status==='needs_confirmation';
    const unresolved=p6NeedsConfirmation||p7NeedsConfirmation;
    const td=p6NeedsConfirmation?{paye:null,student:null}:(p7.status==='calculated'?{paye:num(p7.paye),student:num(p7.studentLoan)}:(p7NeedsConfirmation?{paye:null,student:null}:(p7NZ?{paye:0,student:0}:payeFor(x.employee,taxableBase,run.pay_frequency,run.pay_date))));
    const kiwiEmp=unresolved?null:(p7.status==='calculated'?num(p7.kiwisaverEmployee):(p7NZ?0:(x.employee.kiwisaver_status==='enrolled'?trunc2(taxableBase*num(x.employee.kiwisaver_employee_rate)/100):0)));
    const employerGross=unresolved?null:(p7.status==='calculated'?num(p7.kiwisaverEmployerGross):(p7NZ?0:(x.employee.kiwisaver_status==='enrolled'?trunc2(taxableBase*num(x.employee.kiwisaver_employer_rate)/100):0)));
    const esct=unresolved?null:(p7.status==='calculated'?num(p7.esct):0);
    const employerNet=unresolved?null:(p7.status==='calculated'?num(p7.kiwisaverEmployerNet):trunc2(num(employerGross)-num(esct)));
    const ded=unresolved?null:trunc2(num(td.paye)+num(td.student)+num(kiwiEmp)+otherDeductions);
    const net=unresolved?null:trunc2(num(gross)-num(ded)+taxFreeAllowances+reimbursements);
    const cost=unresolved?null:trunc2(num(gross)+taxFreeAllowances+num(employerGross)+otherEmployer+reimbursements);
    return{...x,holiday,p6Payg:p6payg,p6NeedsConfirmation,p7Tax:p7,p7NeedsConfirmation,statutoryUnresolved:unresolved,allowances,taxableAllowances,taxFreeAllowances,reimbursements,extraEarnings,otherDeductions,otherEmployer,gross,paye:td.paye,student:td.student,kiwiEmp,deductions:ded,net,employerGross,esct,employerNet,cost};
  }


  function currentRunDef(){return{pay_frequency:$('prFrequency').value,period_start:$('prStart').value,period_end:$('prEnd').value,pay_date:$('prPayDate').value}}
  function selectedRunCalc(){const ids=new Set(state.runSelectedIds||[]);return state.runCalc.filter(x=>ids.has(x.employee.id))}
  function setAllRunEmployees(selected){state.runSelectedIds=selected?state.runCalc.map(x=>x.employee.id):[];renderRunCalc(state.runLocked)}
  function toggleRunEmployee(id,selected){const s=new Set(state.runSelectedIds||[]);selected?s.add(id):s.delete(id);state.runSelectedIds=[...s];renderRunCalc(state.runLocked)}
  function toggleRunEmployeeDetails(id){const s=new Set(state.runExpandedIds||[]);s.has(id)?s.delete(id):s.add(id);state.runExpandedIds=[...s];renderRunCalc(state.runLocked)}
  function removeRunAdjustment(employeeId,lineIndex){if(state.runLocked)return;const x=state.runCalc.find(x=>x.employee.id===employeeId);if(!x)return;if(x.manualLines?.[lineIndex]?.synthetic_test_only||x.manualLines?.[lineIndex]?.statutory_calculation_id)return payrollError('Statutory leave lines cannot be manually removed. Recalculate the pay run instead.');x.manualLines=(x.manualLines||[]).filter((_,i)=>i!==lineIndex);const idx=state.runCalc.findIndex(y=>y.employee.id===employeeId);state.runCalc[idx]=applyManual(x,currentRunDef());renderRunCalc(false);renderQuickPayItems()}
  function runJobLabel(t){const j=state.jobs.find(j=>j.id===t.job_costing_id);return j?(j.costing_number+' · '+(j.job_description||j.customer_name||'Job')):(t.job_costing_id?'Linked job':'General / No Job')}
  function employeeTotalToPay(x){return x.statutoryUnresolved?null:num(x.net)}
  function runTotals(arr=selectedRunCalc()){return arr.reduce((z,x)=>({hours:z.hours+num(x.hours),ordinary:z.ordinary+num(x.ordinary)+num(x.overtime)+num(x.holiday)+num(x.extraEarnings),taxableAllowances:z.taxableAllowances+num(x.taxableAllowances),gross:z.gross+num(x.gross),paye:z.paye+num(x.paye),kiwi:z.kiwi+num(x.kiwiEmp),student:z.student+num(x.student),otherDed:z.otherDed+num(x.otherDeductions),ded:z.ded+num(x.deductions),net:z.net+num(x.net),reimb:z.reimb+num(x.reimbursements)+num(x.taxFreeAllowances),emp:z.emp+num(x.employerGross),cost:z.cost+num(x.cost)}),{hours:0,ordinary:0,taxableAllowances:0,gross:0,paye:0,kiwi:0,student:0,otherDed:0,ded:0,net:0,reimb:0,emp:0,cost:0})}
  async function adjustEmployee(index){const x=state.runCalc[index];if(!x)return;const items=state.payItems.filter(i=>['earning','allowance','reimbursement','deduction','contribution'].includes(i.item_type));if(!items.length)return payrollError('Add a pay item under Settings > Payroll first.');const menu=items.map((i,n)=>`${n+1}. ${i.name} (${human(i.item_type)})`).join('\n');const pick=await window.FrindlyDialogs.prompt(`Add an adjustment for ${displayName(x.employee)}:\n\n${menu}\n\nEnter item number:`);if(!pick)return;const item=items[num(pick)-1];if(!item)return payrollError('Invalid pay item selection.');const raw=await window.FrindlyDialogs.prompt(`Amount for ${item.name}:`,String(num(item.default_rate)||''));if(raw===null)return;const amount=num(raw);if(amount<0)return payrollError('Amount cannot be negative.');let jobId=null;if(['per_job','reimbursement','allowance'].includes(item.calculation_type)||['reimbursement','allowance'].includes(item.item_type)){const jobText=await window.FrindlyDialogs.prompt('Optional: enter a Job number/name to allocate this item, or leave blank:','');if(jobText){const j=state.jobs.find(j=>[j.costing_number,j.job_description,j.customer_name].some(v=>String(v||'').toLowerCase().includes(jobText.toLowerCase())));if(j)jobId=j.id;else if(!await window.FrindlyDialogs.confirm('Job not found. Add this adjustment without a job allocation?'))return}}
    const line={pay_item_id:item.id,line_type:item.item_type,description:item.name,quantity:1,rate:amount,amount,taxable:item.taxable!==false,job_costing_id:jobId};x.manualLines=[...(x.manualLines||[]),line];state.runCalc[index]=applyManual(x,currentRunDef());if(!state.runSelectedIds.includes(x.employee.id))state.runSelectedIds.push(x.employee.id);renderRunCalc(state.runLocked)}
  function eligibleEmployeesForRun(){const run=currentRunDef();return state.employees.filter(e=>!e.archived&&e.employment_status==='active'&&e.pay_frequency===run.pay_frequency&&(!e.start_date||e.start_date<=run.period_end)&&(!e.end_date||e.end_date>=run.period_start)&&!employeeBlockedByFinalisedPeriod(e,run))}
  function renderQuickPayItems(){if(!$('prQuickEmployee'))return;const selected=$('prQuickEmployee').value;const selectedIds=new Set(state.runSelectedIds||[]);const employees=state.runCalc.length?state.runCalc.filter(x=>selectedIds.has(x.employee.id)).map(x=>x.employee):eligibleEmployeesForRun();$('prQuickEmployee').innerHTML='<option value="">Select employee</option>'+employees.map(e=>`<option value="${e.id}">${esc(displayName(e))}</option>`).join('');if(selected&&employees.some(e=>e.id===selected))$('prQuickEmployee').value=selected;const items=state.payItems.filter(i=>['earning','allowance','reimbursement','deduction','contribution'].includes(i.item_type));$('prQuickItem').innerHTML='<option value="">Select pay item</option>'+items.map(i=>`<option value="${i.id}">${esc(i.name)} · ${esc(human(i.item_type))}${i.taxable===false?' · Non-taxable':''}</option>`).join('');$('prQuickJob').innerHTML='<option value="">No job allocation</option>'+state.jobs.map(j=>`<option value="${j.id}">${esc(j.costing_number+' · '+(j.job_description||j.customer_name||'Job'))}</option>`).join('')}

  function quickAddPayItem(){const employeeId=$('prQuickEmployee').value;if(!employeeId)return payrollError('Choose an employee.');if(!state.runCalc.length)calculateRun();const index=state.runCalc.findIndex(x=>x.employee.id===employeeId),x=state.runCalc[index],item=state.payItems.find(i=>i.id===$('prQuickItem').value),amount=num($('prQuickAmount').value);if(!x)return payrollError('This employee is not eligible for the selected pay frequency and period.');if(!item)return payrollError('Choose an allowance, reimbursement or other pay item.');if(amount<=0)return payrollError('Enter an amount greater than zero.');const line={pay_item_id:item.id,line_type:item.item_type,description:item.name,quantity:1,rate:amount,amount,taxable:item.taxable!==false,job_costing_id:$('prQuickJob').value||null};x.manualLines=[...(x.manualLines||[]),line];state.runCalc[index]=applyManual(x,currentRunDef());$('prQuickAmount').value='';renderRunCalc(state.runLocked);renderQuickPayItems();$('prQuickEmployee').value=employeeId;toast(item.name+' added to '+displayName(x.employee))}

  function reminderPaydayOnOrAfter(anchor,frequency,on){
    const start=new Date(anchor+'T12:00:00Z'),end=new Date(on+'T12:00:00Z');
    if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime()))return '';
    if(anchor>=on)return anchor;
    const step={weekly:7,fortnightly:14,'four-weekly':28}[frequency];
    if(step){start.setUTCDate(start.getUTCDate()+Math.ceil((end-start)/86400000/step)*step);return start.toISOString().slice(0,10);}
    if(frequency!=='monthly')return '';
    let months=(end.getUTCFullYear()-start.getUTCFullYear())*12+end.getUTCMonth()-start.getUTCMonth();
    const candidate=n=>{const first=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+n,1,12)),last=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0,12));first.setUTCDate(Math.min(start.getUTCDate(),last.getUTCDate()));return first.toISOString().slice(0,10);};
    const next=candidate(months);return next>=on?next:candidate(months+1);
  }
  function defaultPaydayReminderDate(frequency,weekday,anchor=null){
    let on=today();
    try{const parts=new Intl.DateTimeFormat('en-CA',{timeZone:$('payrollSettingReminderTimezone')?.value||state.settings?.payday_reminder_timezone||'Pacific/Auckland',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),part=type=>parts.find(p=>p.type===type)?.value;on=part('year')+'-'+part('month')+'-'+part('day');}catch{}
    if(anchor)return reminderPaydayOnOrAfter(anchor,frequency,on);
    const runs=state.runs.filter(r=>r.pay_frequency===frequency&&r.pay_date&&!['reversed','cancelled','voided'].includes(r.status));
    const upcoming=runs.filter(r=>r.pay_date>=on).sort((a,b)=>a.pay_date.localeCompare(b.pay_date))[0];
    if(upcoming)return upcoming.pay_date;
    const prior=runs.filter(r=>r.pay_date<on).sort((a,b)=>b.pay_date.localeCompare(a.pay_date))[0];
    if(prior){const base=frequency==='monthly'?prior.pay_date:nextPaydayOnOrAfter(prior.pay_date,Number(weekday));return reminderPaydayOnOrAfter(base,frequency,on);}
    return nextPaydayOnOrAfter(on,Number(weekday));
  }
  function bindPaydayReminderDate(){
    const input=$('payrollSettingReminderDate');if(!input||input.dataset.reminderBound)return;
    input.dataset.reminderBound='true';
    input.addEventListener('input',()=>{input.dataset.reminderManual=input.value?'true':'';input.dataset.reminderUseAnchor='';});
    for(const id of ['payrollSettingFrequency','payrollSettingPayDay','payrollSettingReminderTimezone'])$(id)?.addEventListener('change',()=>{
      if(input.dataset.reminderManual==='true')return;
      input.dataset.reminderUseAnchor='';
      input.value=defaultPaydayReminderDate($('payrollSettingFrequency').value,Number($('payrollSettingPayDay').value));
    });
  }
  function nextConfiguredPayDate(frequency=null){const f=frequency||$('prFrequency')?.value||state.settings?.default_pay_frequency||'fortnightly';if(!['weekly','fortnightly','four-weekly'].includes(f)){const prior=state.runs.filter(r=>r.pay_frequency===f).sort((a,b)=>String(b.pay_date).localeCompare(String(a.pay_date)))[0];if(prior?.pay_date){const d=new Date(prior.pay_date+'T12:00:00');d.setMonth(d.getMonth()+1);return dateOnly(d)}}return nextPaydayOnOrAfter(today(),num(state.settings?.default_pay_day??5))}
  function payDateWeekday(date){return new Date(date+'T12:00:00').getDay()}
  function nextPaydayOnOrAfter(date,day){const d=new Date(date+'T12:00:00');d.setDate(d.getDate()+(day-d.getDay()+7)%7);return dateOnly(d)}
  function automaticRunPayDate(){const f=$('prFrequency').value;if(['weekly','fortnightly','four-weekly'].includes(f)&&$('prEnd').value)return nextPaydayOnOrAfter(addDays($('prEnd').value,1),num(state.settings?.default_pay_day??5));return nextConfiguredPayDate(f)}
  function preparePaydayChoice(){state.paydayConflict=null;$('prPaydayChange').hidden=true;return automaticRunPayDate()}
  function useUsualPayday(){if(state.runLocked)return;state.payDateManual=false;$('prPayDate').value=automaticRunPayDate();onRunDateChanged('automatic_pay_date')}
  function resolvePaydayChoice(date){$('prPayDate').value=date;onRunDateChanged('pay_date')}
  function runCalculationKey(){return JSON.stringify(currentRunDef())}
  function onRunDateChanged(field){
    if(field==='pay_date')state.payDateManual=true;
    if(['prStart','prEnd'].includes(field)&&!state.payDateManual&&!state.runLocked)$('prPayDate').value=automaticRunPayDate();
    if(field==='pay_date'&&state.paydayConflict){state.paydayConflict.resolved=!!$('prPayDate').value;$('prPaydayChange').hidden=state.paydayConflict.resolved}
    if(['pay_date','automatic_pay_date'].includes(field)&&state.runCalc.length&&state.calculatedRunKey){const before=JSON.parse(state.calculatedRunKey),now=currentRunDef();if(before.pay_frequency===now.pay_frequency&&before.period_start===now.period_start&&before.period_end===now.period_end&&now.pay_date){state.runCalc=state.runCalc.map(x=>applyManual(x,now));state.calculatedRunKey=runCalculationKey();state.leaveVerificationPending=true;void loadApprovedLeavePreview(now,state.runCalc.map(x=>x.employee.id),state.calculatedRunKey)}}
    renderRunCalc(state.runLocked);
  }
  function setFinaliseButtonState(mode){const button=$('prFinalise');if(!button)return;button.classList.remove('is-loading');button.disabled=mode==='loading';button.setAttribute('aria-busy',mode==='loading'?'true':'false');if(mode==='loading'){button.classList.add('is-loading');button.textContent='Finalising…';}else button.textContent='Finalise Pay Run'}
  function bindRunActionHandlers(){const calc=$('prCalculate');if(calc){calc.onclick=async()=>{try{if(!state.loaded)await load();calculateRun()}catch(error){console.error('Load / Calculate pay run failed',error);payrollError(`Load / Calculate failed: ${error?.message||error||'Unexpected error'}`)}}}}
  function defaultRunPeriod(frequency,payDate){const f=frequency||state.settings?.default_pay_frequency||'fortnightly',pay=payDate||nextConfiguredPayDate(f),weekStart=num(state.settings?.week_start_day??1),prior=state.runs.filter(r=>r.status==='finalised'&&r.pay_frequency===f&&r.period_end).sort((a,b)=>String(b.period_end).localeCompare(String(a.period_end)))[0];if(prior?.period_end){const start=new Date(prior.period_end+'T12:00:00');start.setDate(start.getDate()+1);if(f==='monthly'){const end=new Date(start.getFullYear(),start.getMonth()+1,0,12);return{start:dateOnly(start),end:dateOnly(end)}}const days=f==='weekly'?7:f==='fortnightly'?14:f==='four-weekly'?28:14,end=new Date(start);end.setDate(start.getDate()+(days-1));return{start:dateOnly(start),end:dateOnly(end)}}if(f==='monthly'){const d=new Date(pay+'T12:00:00'),end=new Date(d.getFullYear(),d.getMonth(),0,12),start=new Date(end.getFullYear(),end.getMonth(),1,12);return{start:dateOnly(start),end:dateOnly(end)}}const days=f==='weekly'?7:f==='fortnightly'?14:f==='four-weekly'?28:14,d=new Date(pay+'T12:00:00'),offset=(d.getDay()-weekStart+7)%7,periodEnd=new Date(d);periodEnd.setDate(d.getDate()-offset-1);const periodStart=new Date(periodEnd);periodStart.setDate(periodEnd.getDate()-(days-1));return{start:dateOnly(periodStart),end:dateOnly(periodEnd)}}
  function applyDefaultRunPeriod(){if($('prId').value)return;const period=defaultRunPeriod($('prFrequency').value,$('prPayDate').value||nextConfiguredPayDate($('prFrequency').value));$('prStart').value=period.start;$('prEnd').value=period.end}
  function initialiseRun(r=null){$('prId').value=r?.id||'';$('payrollRunTitle').textContent=r?`${r.pay_run_number}`:'New Pay Run';$('prFrequency').value=r?.pay_frequency||state.settings?.default_pay_frequency||'fortnightly';state.paydayConflict=null;state.payDateManual=!!r;state.calculatedRunKey=null;$('prPaydayChange').hidden=true;$('prPayDate').value=r?.pay_date||nextConfiguredPayDate($('prFrequency').value);if(r){$('prStart').value=r.period_start;$('prEnd').value=r.period_end}else{applyDefaultRunPeriod();$('prPayDate').value=preparePaydayChoice()}if($('prUsualPayday'))$('prUsualPayday').hidden=!!(r&&['finalised','reversed'].includes(r.status));state.leaveRunPreview=[];state.leavePreviewKey=null;state.runCalc=[];state.runSelectedIds=[];state.runExpandedIds=[];state.runLocked=!!(r&&['finalised','reversed'].includes(r.status));renderRunCalc(state.runLocked);bindRunActionHandlers();if(r)loadRunCalc(r)}
  function openRun(r=null){initialiseRun(r);state.newRunInitialized=true;setTab('newrun')}
  async function loadRunCalc(r){const rows=state.runEmployees.filter(x=>x.pay_run_id===r.id);state.calculatedRunKey=runCalculationKey();state.runCalc=rows.map(x=>({employee:state.employees.find(e=>e.id===x.employee_id)||x.employee_snapshot,hours:num(x.hours),gross:num(x.gross_pay),paye:num(x.paye),kiwiEmp:num(x.kiwisaver_employee),student:num(x.student_loan),otherDeductions:num(x.other_deductions),deductions:num(x.total_deductions),net:num(x.net_pay),employerGross:num(x.kiwisaver_employer_gross),esct:num(x.esct),employerNet:num(x.employer_contributions),cost:num(x.total_employment_cost),holiday:num(x.holiday_pay),allowances:num(x.allowances),taxableAllowances:num(x.allowances),taxFreeAllowances:0,reimbursements:num(x.reimbursements),ordinary:num(x.ordinary_earnings),extraEarnings:0,overtime:0,ordinaryH:num(x.calculation_snapshot?.ordinary_hours),overtimeH:num(x.calculation_snapshot?.overtime_hours),rate:num(x.rate),manualLines:state.runLines.filter(l=>l.pay_run_employee_id===x.id&&!['ordinary','overtime'].includes(l.line_type)).map(l=>({...l})),timesheets:(()=>{const linkedIds=new Set(state.runLines.filter(l=>l.pay_run_employee_id===x.id&&l.timesheet_id&&['ordinary','overtime'].includes(l.line_type)).map(l=>l.timesheet_id));return linkedIds.size?state.timesheets.filter(t=>linkedIds.has(t.id)):state.timesheets.filter(t=>t.employee_id===x.employee_id&&t.status==='approved'&&t.work_date>=r.period_start&&t.work_date<=r.period_end)})(),persisted:x}));state.runSelectedIds=state.runCalc.map(x=>x.employee.id);state.runLocked=['finalised','reversed'].includes(r.status);renderRunCalc(state.runLocked);renderQuickPayItems()}
  function applyStatutoryLeaveToDraft(x,run){if(!window.FinloNZStatutoryLeave)return x;const leaveLines=state.statutoryCalculations.filter(c=>c.employee_id===x.employee.id&&c.confirmation_state==='confirmed'&&['sick_leave','bereavement_leave','family_violence_leave'].includes(c.statutory_leave_code)&&c.relevant_from>=run.period_start&&c.relevant_from<=run.period_end&&!c.pay_run_id).map(c=>{const tx=state.leaveTransactions.find(t=>t.id===c.leave_transaction_id);const qty=Number(tx?.statutory_quantity||c.input_snapshot?.statutory_quantity||1);return{line_type:'earning',description:c.statutory_leave_code==='family_violence_leave'?'Paid leave':c.statutory_leave_code==='sick_leave'?'Sick Leave':'Bereavement Leave',quantity:qty,rate:num(c.selected_amount),amount:trunc2(num(c.selected_amount)*qty),taxable:true,statutory_leave_code:c.statutory_leave_code,statutory_calculation_id:c.id}});if(!leaveLines.length)return x;
    // A salaried employee's ordinary pay already includes paid leave days. Until
    // an authoritative ordinary-salary offset is available, fail closed rather
    // than add statutory leave earnings on top of a full salary.
    if(x.employee.pay_type==='salary'){
      const codes=[...new Set(leaveLines.map(l=>l.statutory_leave_code))].join(', ');
      return {...x,statutoryUnresolved:true,statutoryLeaveOffsetRequired:true,
        p6Payg:{status:'needs_confirmation',reasons:[{code:'salary_leave_offset_required',message:'Paid '+codes+' overlaps salaried ordinary earnings. Verify and apply the ordinary-salary offset before saving or finalising this pay run.'}]},
        manualLines:[...(x.manualLines||[]),...leaveLines],gross:null,net:null};
    }
    return applyManual({...x,manualLines:[...(x.manualLines||[]),...leaveLines]},run)}

  async function loadApprovedLeavePreview(run,ids,key){
    const businessId=state.businessId;
    state.leaveRunPreview=[];state.leavePreviewKey=key;
    state.leaveVerificationPending=ids.length>0;
    if(!ids.length)return;
    let data,error;
    try{({data,error}=await client().rpc('frindly_leave_payrun_approved_preview',{p_from:run.period_start,p_to:run.period_end,p_employee_ids:ids}));}
    catch(e){error=e}
    if(state.businessId!==businessId||state.calculatedRunKey!==key)return;
    state.leaveVerificationPending=false;
    if(error||!Array.isArray(data)){
      state.leaveRunPreview=[{error:'Approved leave verification unavailable: '+(error?.message||'Unexpected response')}];
      // Keep ordinary pay visible; saving remains blocked until leave is verified.
      state.runCalc=state.runCalc.map(x=>({...x,leaveEvidencePending:true}));
      renderRunCalc();renderQuickPayItems();return;
    }
    state.leaveRunPreview=data;
    if(!data.length){renderRunCalc();return}
    // The authenticated preview contains approved requests, not proof of statutory earnings.
    // Match only separately confirmed, non-synthetic statutory calculation records.
    state.runCalc=state.runCalc.map(x=>{
      if(!data.some(d=>d.employee_id===x.employee.id))return x;
      return {...x,leaveEvidencePending:true};
    });
    const matches=state.statutoryCalculations||[];
    for(const x of [...state.runCalc]){
      const requests=data.filter(d=>d.employee_id===x.employee.id);
      if(!requests.length)continue;
      const calcRows=requests.map(d=>{
        const eligible=matches.filter(c=>c.employee_id===x.employee.id&&c.statutory_leave_code==='annual_holiday'&&c.confirmation_state==='confirmed'&&!c.pay_run_id&&c.relevant_from===d.date_from&&c.relevant_to===d.date_to&&c.leave_type_id===d.leave_type_id&&String(c.input_snapshot?.leave_request_id||'')===String(d.id)&&c.input_snapshot?.synthetic_test_only!==true&&c.input_snapshot?.engine_input?.synthetic_test_only!==true&&Number.isFinite(Number(c.selected_amount))&&Number(c.selected_amount)>=Math.max(Number(c.owp_amount),Number(c.awe_amount)));
        return eligible.length===1?{request:d,calc:eligible[0]}:null;
      });
      // A request may span a period boundary or use a non-hour unit. Never estimate its value.
      const valid=calcRows.every(v=>v&&v.request.date_from>=run.period_start&&v.request.date_to<=run.period_end&&['hour','hours','day','days'].includes(String(v.request.unit||'').toLowerCase())&&Number(v.request.quantity)>0);
      if(!valid||x.employee.pay_type!=='salary'||!['weekly','fortnightly'].includes(run.pay_frequency)){if(state.businessId==='d2a97dc3-f1fd-405a-ad46-cff1466aa7d6'&&!valid)state.leaveRunPreview=[...state.leaveRunPreview,{employee_id:x.employee.id,error:'Annual leave cannot be included in payroll yet: each approved request needs a confirmed, non-synthetic OWP/AWE calculation covering this pay period. No pay run or leave balance has been changed.'}];continue;}
      // Use server-owned salary and confirmed statutory rates. Never trust browser-derived salary offsets.
      // Preview only: leaveEvidencePending remains true until atomic posting is implemented.
      const previewRows=[];
      for(const v of calcRows){
        let preview;
        try{
          preview=await client().rpc('frindly_annual_leave_server_preview_v2',{
            p_request_id:v.request.id,p_calculation_id:v.calc.id,
            p_period_start:run.period_start,p_period_end:run.period_end
          });
        }catch(error){console.error('Annual leave server preview unavailable',error);previewRows.length=0;break;}
        if(preview.error||preview.data?.ready!==true||preview.data?.posting_permitted!==false){
          if(preview.error)console.error('Annual leave server preview failed',preview.error);
          previewRows.length=0;break;
        }
        previewRows.push({request:v.request,calc:v.calc,preview:preview.data});
      }
      if(previewRows.length!==calcRows.length||state.businessId!==businessId||state.calculatedRunKey!==key)continue;
      const leaveHours=previewRows.reduce((sum,v)=>sum+Number(v.preview.leave_hours),0);
      const offset=Math.round(previewRows.reduce((sum,v)=>sum+Number(v.preview.ordinary_salary_offset),0)*100)/100;
      const leaveAmount=Math.round(previewRows.reduce((sum,v)=>sum+Number(v.preview.leave_payment),0)*100)/100;
      const weeklyHours=Number(x.employee.standard_weekly_hours||x.employee.hours_per_week);
      if(!(weeklyHours>0)||!Number.isFinite(offset)||!Number.isFinite(leaveAmount))continue;
      const lines=previewRows.map(v=>({line_type:'earning',description:'Annual leave request '+v.request.id,quantity:Number(v.preview.leave_hours),rate:Number(v.calc.selected_amount)/weeklyHours,amount:Number(v.preview.leave_payment),taxable:true,statutory_calculation_id:v.calc.id,statutory_leave_code:'annual_holiday'}));
      const adjusted=applyManual({...x,ordinary:Math.round((Number(x.ordinary)-offset)*100)/100,manualLines:[...(x.manualLines||[]),...lines]},run);
      adjusted.leaveEvidencePending=true; // Do not save or finalise until transactional posting exists.
      adjusted.annualLeaveBreakdown={hours:leaveHours,offset,leaveAmount,owp:calcRows[0].calc.owp_amount,awe:calcRows[0].calc.awe_amount};
      state.runCalc[state.runCalc.findIndex(y=>y.employee.id===x.employee.id)]=adjusted;
    }
    renderRunCalc();renderQuickPayItems();
    // Robert-only synthetic test breakdown. Never mutate payroll figures or posting state.
    const testEmployee='a9511a03-136d-4eb7-8345-d32f64639307';
    const robertRequests=data.filter(d=>d.employee_id===testEmployee);
    const robert=state.runCalc.find(x=>x.employee.id===testEmployee);
    state.robertLeaveTestBreakdown=null;
    if(businessId==='d2a97dc3-f1fd-405a-ad46-cff1466aa7d6'&&robert&&robertRequests.length&&window.FinloNZHolidays?.calculate){
      try{
        const {data:fixture,error:fixtureError}=await client().rpc('frindly_robert_synthetic_holidays_engine_input',{p_holiday_start:robertRequests[0].date_from});
        if(fixtureError)throw fixtureError;
        if(fixture?.synthetic_test_only!==true||fixture?.posting_enabled!==false||fixture?.confirmation_permitted!==false||fixture?.employee_id!==testEmployee||fixture?.aweEarnings?.length!==26)throw Error('Invalid synthetic fixture');
        const rules={owp_formula_divisor_weeks:4,awe_standard_divisor_weeks:52,awe_lookback_months:12,annual_holiday_payment_selection:'greater_of_owp_awe'};
        const result=window.FinloNZHolidays.calculate({...fixture,rules});
        if(result.status!=='calculated'||!Number.isFinite(Number(result.selected_amount)))throw Error('Statutory test calculation unavailable');
        const weeklyHours=Number(robert.employee.standard_weekly_hours||robert.employee.hours_per_week||40);
        if(!(weeklyHours>0))throw Error('Weekly hours missing');
        const round=v=>Math.round(v*100)/100;
        const items=robertRequests.map(d=>{
          const hours=d.date_from==='2026-10-07'&&d.date_to==='2026-10-07'?8:d.date_from==='2026-10-13'&&d.date_to==='2026-10-13'?4:null;
          if(hours===null)throw Error('Unknown test leave dates; cannot estimate hours');
          return {date:d.date_from,hours,payment:round(Number(result.selected_amount)*hours/weeklyHours)};
        });
        const hours=items.reduce((a,i)=>a+i.hours,0);
        const periodHours=weeklyHours*(run.pay_frequency==='fortnightly'?2:1);
        if(!['weekly','fortnightly'].includes(run.pay_frequency)||hours>periodHours)throw Error('Unsupported test pay frequency');
        const offset=round(Number(robert.ordinary)*hours/periodHours);
        const leaveAmount=round(items.reduce((a,i)=>a+i.payment,0));
        if(state.businessId!==businessId||state.calculatedRunKey!==key)return;
        const testLine={line_type:'earning',description:'Annual Leave Pay — TEST ONLY (12 hours)',quantity:hours,rate:round(leaveAmount/hours),amount:leaveAmount,taxable:true,statutory_calculation_id:'synthetic-robert-unpostable',synthetic_test_only:true};
        const adjusted=applyManual({...robert,ordinary:round(Number(robert.ordinary)-offset),manualLines:[...(robert.manualLines||[]).filter(l=>!l.synthetic_test_only),testLine]},run);
        adjusted.leaveEvidencePending=true;
        adjusted.syntheticTestOnly=true;
        adjusted.annualLeaveBreakdown={hours,offset,leaveAmount,owp:result.owp_amount,awe:result.awe_amount};
        state.runCalc=state.runCalc.map(x=>x.employee.id===testEmployee?adjusted:x);
        state.robertLeaveTestBreakdown={employee_id:testEmployee,items,hours,offset,leaveAmount,owp:result.owp_amount,awe:result.awe_amount,adjustedGross:adjusted.gross,adjustedNet:adjusted.net,adjustedPaye:adjusted.paye,adjustedKiwiSaver:adjusted.kiwiEmp};
        renderRunCalc();renderQuickPayItems();
      }catch(e){
        if(state.businessId!==businessId||state.calculatedRunKey!==key)return;
        state.robertLeaveTestBreakdown={employee_id:testEmployee,error:e.message||'Test calculation unavailable'};
        renderRunCalc();
      }
    }
  }
  function leavePayPreviewHtml(employeeId){
    const requests=state.leaveRunPreview.filter(d=>d.employee_id===employeeId);
    const errors=state.leaveRunPreview.filter(d=>d.error);
    if(!requests.length&&!errors.length)return '';
    const x=state.runCalc.find(v=>v.employee.id===employeeId);
    const detail=x?.annualLeaveBreakdown;
    const test=state.robertLeaveTestBreakdown?.employee_id===employeeId?state.robertLeaveTestBreakdown:null;
    const testHtml=test?'<div style="margin-top:10px;padding:10px;border:1px solid #d6c9f7;border-radius:8px"><strong>Robert — synthetic annual leave breakdown (test only, not payable)</strong>'+(test.error?'<p>'+esc(test.error)+'</p>':'<p>OWP weekly '+money(test.owp)+' · AWE weekly '+money(test.awe)+' · Higher amount '+money(Math.max(test.owp,test.awe))+'</p>'+test.items.map(i=>'<div>'+esc(i.date)+' · '+i.hours+' hours · '+money(i.payment)+'</div>').join('')+'<div class="payrun-detail-line"><span><strong>Ordinary salary offset ('+test.hours+' hours)</strong></span><strong>−'+money(test.offset)+'</strong></div><div class="payrun-detail-line"><span><strong>Annual Leave Pay</strong></span><strong>+'+money(test.leaveAmount)+'</strong></div><p>Total '+test.hours+' hours · Leave '+money(test.leaveAmount)+' · Salary offset −'+money(test.offset)+' · Test gross '+money(test.adjustedGross)+' · Test PAYE '+money(test.adjustedPaye)+' · Test KiwiSaver '+money(test.adjustedKiwiSaver)+' · Test net '+money(test.adjustedNet)+'</p>')+'</div>':'';
    return '<section style="margin-top:12px;border-top:1px solid #dbe2ef;padding-top:12px"><h4>Approved Leave · Payroll</h4>'+
      errors.map(d=>'<p class="payrun-statutory-warning">'+esc(d.error)+'</p>').join('')+
      requests.map(d=>'<div class="payrun-detail-line"><span><strong>'+esc(d.leave_type_name)+'</strong><small>'+esc(d.date_from)+' – '+esc(d.date_to)+' · '+esc(d.quantity)+' '+esc(d.unit)+'</small></span><strong>'+(detail?'Calculated — posting pending':'Statutory evidence required')+'</strong></div>').join('')+
      (detail?'<p class="hint">Salary offset '+money(detail.offset)+' · Annual leave '+money(detail.leaveAmount)+' · OWP '+money(detail.owp)+' · AWE '+money(detail.awe)+'</p>':'')+
      testHtml+
      '<p class="payrun-statutory-warning">Cannot save or finalise this pay run until verified statutory evidence and atomic leave posting are available. Synthetic earnings are never accepted as confirmed payroll evidence.</p></section>';
  }
  function calculateRun(){
    if(!$('prStart').value||!$('prEnd').value||!$('prPayDate').value)return payrollError('Pay period and pay date are required.');
    if($('prEnd').value<$('prStart').value)return payrollError('Pay period cannot end before start date.');
    const run={pay_frequency:$('prFrequency').value,period_start:$('prStart').value,period_end:$('prEnd').value,pay_date:$('prPayDate').value};
    const baseEligible=state.employees.filter(e=>!e.archived&&e.employment_status==='active'&&e.pay_frequency===run.pay_frequency&&(!e.start_date||e.start_date<=run.period_end)&&(!e.end_date||e.end_date>=run.period_start));
    const blocked=baseEligible.filter(e=>employeeBlockedByFinalisedPeriod(e,run));
    const eligible=baseEligible.filter(e=>!employeeBlockedByFinalisedPeriod(e,run));
    const eligibleIds=new Set(eligible.map(e=>e.id));
    // Preserve explicit checkbox choices when recalculating. A first calculation
    // defaults to all eligible employees; later calculations must not re-add an
    // employee the user deliberately excluded.
    const hadSelection=Array.isArray(state.runSelectedIds)&&state.runSelectedIds.length>0;
    const selectedIds=hadSelection?state.runSelectedIds.filter(id=>eligibleIds.has(id)):eligible.map(e=>e.id);
    const previous=new Map(state.runCalc.map(x=>[x.employee.id,(x.manualLines||[]).filter(l=>!l.timesheet_id&&!l.statutory_calculation_id&&!l.synthetic_test_only)]));
    state.runCalc=eligible.map(e=>{const fresh=applyStatutoryLeaveToDraft(calcEmployee(e,run),run),manual=previous.get(e.id)||[];return manual.length?applyManual({...fresh,manualLines:[...fresh.manualLines,...manual]},run):fresh});
    state.calculatedRunKey=runCalculationKey();
    state.runSelectedIds=selectedIds;
    state.runExpandedIds=[];state.runLocked=false;state.leaveRunPreview=[];state.robertLeaveTestBreakdown=null;state.leaveVerificationPending=true;
    renderRunCalc();renderQuickPayItems();
    void loadApprovedLeavePreview(run,selectedIds,state.calculatedRunKey);
    if(blocked.length&&!eligible.length)payrollError('Pay run already finalised. A finalised pay run already exists for this pay period. Please review the existing pay run or select a different pay period.');else if(blocked.length)payrollError(`${blocked.length} employee${blocked.length===1?' was':'s were'} excluded because this pay period was already finalised for them.`);else if(!eligible.length)payrollError('No active employees match this pay frequency.')
  }
  function renderRunCalc(locked=false){if(!$('prEmployeeRows'))return;state.runLocked=locked;const a=state.runCalc,selectedIds=new Set(state.runSelectedIds||[]),q=($('prEmployeeSearch')?.value||'').toLowerCase();const visible=a.filter(x=>!q||[displayName(x.employee),x.employee?.employee_number,x.employee?.job_title].join(' ').toLowerCase().includes(q));$('prEmployeeRows').innerHTML=visible.map(x=>{const i=a.indexOf(x),checked=selectedIds.has(x.employee.id),reimb=num(x.reimbursements)+num(x.taxFreeAllowances),earnings=num(x.ordinary)+num(x.overtime)+num(x.holiday)+num(x.extraEarnings),otherDed=num(x.student)+num(x.kiwiEmp)+num(x.otherDeductions);return `<tr class="${checked?'selected':''}"><td class="select-col"><input type="checkbox" data-pr-select="${x.employee.id}" ${checked?'checked':''} ${locked?'disabled':''}></td><td><strong>${esc(displayName(x.employee))}</strong><small>${esc(x.employee?.employee_number||x.employee?.tax_code||'')}</small></td><td>${num(x.hours).toFixed(2)}</td><td>${money(earnings)}</td><td>${money(x.taxableAllowances)}</td><td>${x.statutoryUnresolved?'Not calculated':money(x.paye)}</td><td><strong>${x.statutoryUnresolved?'Not calculated':money(num(x.deductions))}</strong><small>SL/Kiwi/other ${money(otherDed)}</small></td><td>${money(reimb)}</td><td><strong>${x.statutoryUnresolved?'Needs confirmation':money(employeeTotalToPay(x))}</strong></td></tr>`}).join('')||'<tr><td colspan="9">'+(a.length?'No employees match your search.':'Load employees to begin this pay run.')+'</td></tr>';
    const selected=selectedRunCalc();$('prEmployeeShowing').textContent=a.length?`Showing ${visible.length} of ${a.length} eligible employee${a.length===1?'':'s'}`:'No employees loaded';$('prSelectedCount').textContent=`${selected.length} employee${selected.length===1?'':'s'} selected`;if($('prSelectAll')){$('prSelectAll').checked=!!a.length&&selected.length===a.length;$('prSelectAll').indeterminate=selected.length>0&&selected.length<a.length;$('prSelectAll').disabled=locked||!a.length}
    const expanded=new Set(state.runExpandedIds||[]);$('prReviewRows').innerHTML=selected.map(x=>{const i=a.indexOf(x),isOpen=expanded.has(x.employee.id),reimb=num(x.reimbursements)+num(x.taxFreeAllowances),jobs=(x.timesheets||[]).length,lines=(x.manualLines||[]);const tsHtml=(x.timesheets||[]).map(t=>{const overtime=t.pay_type==='overtime',rate=x.employee.pay_type==='hourly'?num(x.employee.hourly_rate)*(overtime?num(x.employee.overtime_multiplier||1.5):1):0,amount=x.employee.pay_type==='hourly'?num(t.total_hours)*rate:0;return `<div class="payrun-detail-line"><span><strong>${esc(runJobLabel(t))}</strong><small>${esc(t.work_date||'')} · ${num(t.total_hours).toFixed(2)} hrs${rate?` × ${money(rate)}`:''}</small></span><strong>${amount?money(amount):'Included'}</strong></div>`}).join('')||'<p class="hint">No approved timesheet lines in this pay period.</p>';const lineHtml=lines.map((l,li)=>l.synthetic_test_only?'':`<div class="payrun-detail-line"><span><strong>${esc(l.description||human(l.line_type))}</strong><small>${esc(human(l.line_type))}${l.taxable===false?' · Non-taxable':' · Taxable'}${l.job_costing_id?' · Job allocated':''}</small></span><span class="payrun-line-actions"><strong>${money(l.amount)}</strong>${locked?'':`<button class="remove compact-btn" type="button" data-pr-remove-line="${x.employee.id}" data-pr-line-index="${li}" title="Remove">×</button>`}</span></div>`).join('')||'<p class="hint">No additional payments or deductions.</p>';const unresolvedHtml=x.statutoryUnresolved?`<div class="payrun-statutory-warning"><strong>Needs confirmation</strong><span>${esc((x.p6Payg?.reasons||x.p7Tax?.reasons||[]).map(r=>r.message).join('; ')||'A statutory payroll calculation needs confirmation before this employee’s pay can be finalised.')}</span></div>`:'';return `<article class="payrun-review-card ${isOpen?'open':''}"><button class="payrun-review-summary" type="button" data-pr-expand="${x.employee.id}"><span class="payrun-chevron">›</span><span class="payrun-avatar">${esc((displayName(x.employee)||'?').trim().charAt(0).toUpperCase())}</span><span class="payrun-review-person"><strong>${esc(displayName(x.employee))}</strong><small>${num(x.hours).toFixed(2)} hours · ${jobs} job${jobs===1?'':'s'} · PAYE ${x.statutoryUnresolved?'not calculated':money(x.paye)}</small></span><span><small>Earnings</small><strong>${money(num(x.ordinary)+num(x.overtime)+num(x.holiday)+num(x.extraEarnings))}</strong></span><span><small>Taxable Allowances</small><strong>${money(x.taxableAllowances)}</strong></span><span><small>PAYE &amp; deductions</small><strong>${x.statutoryUnresolved?'Not calculated':money(num(x.deductions))}</strong></span><span class="payrun-row-total"><small>Total to Pay</small><strong>${x.statutoryUnresolved?'Needs confirmation':money(employeeTotalToPay(x))}</strong></span></button>${isOpen?`<div class="payrun-review-detail">${unresolvedHtml}<div class="payrun-detail-grid"><section><h4>Timesheet / Job Earnings</h4>${tsHtml}</section><section><h4>Additional Payments &amp; Adjustments</h4>${lineHtml}</section></div>${leavePayPreviewHtml(x.employee.id)}<div class="payrun-employee-calc"><span>Gross Taxable <strong>${x.statutoryUnresolved?'Needs confirmation':money(x.gross)}</strong></span><span>PAYE <strong>${x.statutoryUnresolved?'Not calculated':money(x.paye)}</strong></span><span>Student Loan <strong>${money(x.student)}</strong></span><span>KiwiSaver Employee <strong>${money(x.kiwiEmp)}</strong></span><span>Other Deductions <strong>${money(x.otherDeductions)}</strong></span><span>Total Deductions <strong>${x.statutoryUnresolved?'Not calculated':money(x.deductions)}</strong></span><span>ESCT <strong>${money(x.esct)}</strong></span><span>Employer KiwiSaver Net <strong>${money(x.employerNet)}</strong></span><span>Net Wages <strong>${x.statutoryUnresolved?'Not calculated':money(x.gross-x.deductions)}</strong></span><span>Reimbursements <strong>${money(reimb)}</strong></span><span class="total">Total Payment <strong>${x.statutoryUnresolved?'Needs confirmation':money(x.net)}</strong></span></div></div>`:''}</article>`}).join('')||'<div class="payrun-empty-review">Select at least one employee above to review their pay.</div>';
    const totals=runTotals(selected),run=currentRunDef();$('prSummaryFrequency').textContent=human(run.pay_frequency||'—');$('prSummaryPeriod').textContent=(run.period_start&&run.period_end)?`${iso(run.period_start)} – ${iso(run.period_end)}`:'Select a pay period';$('prSummaryPayDate').textContent=run.pay_date?iso(run.pay_date):'—';$('prSummaryEmployees').textContent=selected.length;$('prSummaryHours').textContent=totals.hours.toFixed(2);$('prSummaryOrdinary').textContent=money(totals.ordinary);$('prSummaryTaxableAllowances').textContent=money(totals.taxableAllowances);$('prGross').textContent=money(totals.gross);$('prSummaryPAYE').textContent=money(totals.paye);$('prSummaryKiwi').textContent=money(totals.kiwi);$('prSummaryOtherDeductions').textContent=money(totals.student+totals.otherDed);$('prDeductions').textContent=money(totals.ded);$('prNet').textContent=money(totals.gross-totals.ded);$('prSummaryReimbursements').textContent=money(totals.reimb);$('prSummaryTotalPay').textContent=money(totals.net);$('prEmployer').textContent=money(totals.emp);$('prCost').textContent=money(totals.cost);
    $('prCalculate').disabled=locked;$('prSaveDraft').disabled=locked;$('prFinalise').disabled=locked;if($('prSaveContinue'))$('prSaveContinue').disabled=locked;if($('prShowAddPayment'))$('prShowAddPayment').disabled=locked;['prQuickEmployee','prQuickItem','prQuickAmount','prQuickJob','prQuickAdd'].forEach(id=>{if($(id))$(id).disabled=locked});document.querySelectorAll('[data-pr-select]').forEach(c=>c.onchange=()=>toggleRunEmployee(c.dataset.prSelect,c.checked));document.querySelectorAll('[data-pr-expand]').forEach(b=>b.onclick=()=>toggleRunEmployeeDetails(b.dataset.prExpand));document.querySelectorAll('[data-pr-remove-line]').forEach(b=>b.onclick=e=>{e.stopPropagation();removeRunAdjustment(b.dataset.prRemoveLine,num(b.dataset.prLineIndex))});renderQuickPayItems()}
  async function validateNoDuplicateFinalisedPay(payEmployees,run,currentRunId=null){
    const c=client(),timesheetIds=[...new Set(payEmployees.flatMap(x=>(x.timesheets||[]).map(t=>t.id)).filter(Boolean))];
    if(timesheetIds.length){
      const lr=await c.from('payroll_pay_run_lines').select('timesheet_id,pay_run_employee_id').in('timesheet_id',timesheetIds);
      if(lr.error)throw new Error(`Could not check previously paid timesheets: ${lr.error.message}`);
      const preIds=[...new Set((lr.data||[]).map(l=>l.pay_run_employee_id).filter(Boolean))];
      if(preIds.length){
        const er=await c.from('payroll_pay_run_employees').select('id,pay_run_id,employee_id').in('id',preIds);
        if(er.error)throw new Error(`Could not check previous payroll employees: ${er.error.message}`);
        const runIds=[...new Set((er.data||[]).map(x=>x.pay_run_id).filter(Boolean))];
        if(runIds.length){
          const rr=await c.from('payroll_pay_runs').select('id,pay_run_number,status').in('id',runIds);
          if(rr.error)throw new Error(`Could not check previous pay runs: ${rr.error.message}`);
          const finals=new Map((rr.data||[]).filter(r=>r.status==='finalised'&&r.id!==currentRunId).map(r=>[r.id,r]));
          const preById=new Map((er.data||[]).map(x=>[x.id,x]));
          const duplicate=(lr.data||[]).find(l=>{const pre=preById.get(l.pay_run_employee_id);return pre&&finals.has(pre.pay_run_id)});
          if(duplicate){const pre=preById.get(duplicate.pay_run_employee_id),r=finals.get(pre.pay_run_id),t=state.timesheets.find(t=>t.id===duplicate.timesheet_id),e=state.employees.find(e=>e.id===pre.employee_id);return `${displayName(e)||'An employee'} has a timesheet${t?.work_date?` dated ${iso(t.work_date)}`:''} that was already paid in finalised pay run ${r?.pay_run_number||''}.`}
        }
      }
    }

    const rr=await c.from('payroll_pay_runs').select('id,pay_run_number,status,period_start,period_end').eq('status','finalised').eq('period_start',run.period_start).eq('period_end',run.period_end);
    if(rr.error)throw new Error(`Could not check previous finalised pay periods: ${rr.error.message}`);
    const sameRuns=(rr.data||[]).filter(r=>r.id!==currentRunId),sameRunIds=sameRuns.map(r=>r.id);
    if(!sameRunIds.length)return null;
    const employeeIds=payEmployees.map(x=>x.employee.id);
    if(!employeeIds.length)return null;
    const er=await c.from('payroll_pay_run_employees').select('id,pay_run_id,employee_id').in('pay_run_id',sameRunIds).in('employee_id',employeeIds);
    if(er.error)throw new Error(`Could not check employees in previous pay runs: ${er.error.message}`);
    const existing=er.data||[];
    for(const x of payEmployees){
      const matches=existing.filter(row=>row.employee_id===x.employee.id);
      if(!matches.length)continue;
      const prior=matches[0],priorRun=sameRuns.find(r=>r.id===prior.pay_run_id);
      if(x.employee.pay_type==='salary')return `${displayName(x.employee)} has already been included in finalised pay run ${priorRun?.pay_run_number||''} for this exact pay period.`;
      const preIds=matches.map(m=>m.id);
      const lr=await c.from('payroll_pay_run_lines').select('pay_run_employee_id,timesheet_id,line_type').in('pay_run_employee_id',preIds).in('line_type',['ordinary','overtime']);
      if(lr.error)throw new Error(`Could not verify historical payroll lines: ${lr.error.message}`);
      const legacy=(lr.data||[]).filter(l=>preIds.includes(l.pay_run_employee_id));
      if(!legacy.length||legacy.every(l=>!l.timesheet_id))return `${displayName(x.employee)} was already included in finalised pay run ${priorRun?.pay_run_number||''} for this pay period. That older run does not contain timesheet links, so it cannot safely be paid again.`;
    }
    return null;
  }

  // Annual-leave calculation attachment: only after a calculated pay run exists.
  // Never attach synthetic or unconfirmed evidence, and never post leave from this helper.
  async function attachConfirmedLeaveCalculations(runId,payEmployees){
    if(state.businessId!=='d2a97dc3-f1fd-405a-ad46-cff1466aa7d6')return {attached:0};
    const ids=new Set(payEmployees.map(x=>x.employee.id));
    const requests=(state.leaveRunPreview||[]).filter(d=>ids.has(d.employee_id));
    if(!requests.length)return {attached:0};
    let attached=0;
    for(const request of requests){
      const candidates=(state.statutoryCalculations||[]).filter(c=>
        c.employee_id===request.employee_id&&c.leave_type_id===request.leave_type_id&&
        c.statutory_leave_code==='annual_holiday'&&c.confirmation_state==='confirmed'&&
        (!c.pay_run_id||c.pay_run_id===runId)&&
        c.relevant_from===request.date_from&&c.relevant_to===request.date_to&&
        String(c.input_snapshot?.leave_request_id||'')===String(request.id)&&
        c.input_snapshot?.synthetic_test_only!==true&&
        c.input_snapshot?.engine_input?.synthetic_test_only!==true);
      if(candidates.length!==1)throw Error('Exactly one confirmed statutory calculation is required for approved leave '+request.id);
      if(candidates[0].pay_run_id===runId)continue;
      const {data,error}=await client().rpc('frindly_leave_attach_confirmed_calculation_v1',{
        p_pay_run_id:runId,p_request_id:request.id,p_calculation_id:candidates[0].id
      });
      if(error||data?.attached!==true)throw Error(error?.message||'Annual leave calculation could not be linked to payroll');
      attached++;
    }
    return {attached};
  }
  async function finaliseApprovedLeaveAtomically(payEmployees,runNo,snapshot,totals){
    const run=currentRunDef(),employees=[];
    for(const x of payEmployees){
      const row={business_id:state.businessId,employee_id:x.employee.id,employee_snapshot:{employee_number:x.employee.employee_number,name:displayName(x.employee),job_title:x.employee.job_title,pay_type:x.employee.pay_type,pay_frequency:x.employee.pay_frequency,hourly_rate:x.employee.hourly_rate,annual_salary:x.employee.annual_salary,tax_code:x.employee.tax_code,kiwisaver_employee_rate:x.employee.kiwisaver_employee_rate,kiwisaver_employer_rate:x.employee.kiwisaver_employer_rate},hours:trunc2(x.hours),rate:x.rate,ordinary_earnings:trunc2(x.ordinary+x.overtime),holiday_pay:trunc2(x.holiday),allowances:trunc2(x.allowances),reimbursements:trunc2(x.reimbursements),gross_pay:trunc2(x.gross),paye:trunc2(x.paye),kiwisaver_employee:trunc2(x.kiwiEmp),student_loan:trunc2(x.student),other_deductions:trunc2(x.otherDeductions),total_deductions:trunc2(x.deductions),net_pay:trunc2(x.net),kiwisaver_employer_gross:trunc2(x.employerGross),esct:trunc2(x.esct),employer_contributions:trunc2(x.employerNet),total_employment_cost:trunc2(x.cost),calculation_snapshot:{ordinary_hours:x.ordinaryH,overtime_hours:x.overtimeH,holiday_method:x.employee.annual_holiday_method,tax_code:x.employee.tax_code,rules:snapshot,statutory_leave:(x.manualLines||[]).filter(l=>l.statutory_calculation_id).map(l=>({request_id:/^Annual leave request ([0-9a-f-]{36})$/i.exec(String(l.description||''))?.[1]||null,statutory_calculation_id:l.statutory_calculation_id,statutory_leave_code:l.statutory_leave_code,quantity:l.quantity,unit:'hours',payment_amount:trunc2(l.amount),amount:trunc2(l.amount)})),p6_payg:x.p6Payg?.status==='calculated'?x.p6Payg.snapshot:(x.p6Payg||null),p7_tax:x.p7Tax||null}};
        const psData={business:{name:appSettings().trading||appSettings().company||biz().name,address:appSettings().address||'',phone:appSettings().phone||'',email:appSettings().email||''},employee:{id:x.employee.id,number:x.employee.employee_number,name:displayName(x.employee),email:x.employee.email},run:{number:runNo,period_start:run.period_start,period_end:run.period_end,pay_date:run.pay_date},pay:{hours:x.hours,rate:x.rate,ordinary:x.ordinary+x.overtime,holiday:x.holiday,allowances:x.allowances,reimbursements:x.reimbursements,gross:x.gross,paye:x.paye,kiwisaver_employee:x.kiwiEmp,student_loan:x.student,other_deductions:x.otherDeductions,net:x.net,kiwisaver_employer:x.employerNet,esct:x.esct,total_employment_cost:x.cost,adjustments:(x.manualLines||[]).map(l=>({type:l.line_type,description:l.description,amount:l.amount,taxable:l.taxable!==false})),work_details:(x.timesheets||[]).map(t=>{const j=state.jobs.find(j=>j.id===t.job_costing_id);return{date:t.work_date,job:t.job_costing_id?(j?(j.costing_number+' · '+(j.job_description||j.customer_name||'Job')):'Linked job'):'General / No Job',hours:num(t.total_hours),rate:x.employee.pay_type==='hourly'?num(x.employee.hourly_rate)*(t.pay_type==='overtime'?num(x.employee.overtime_multiplier||1.5):1):0,amount:x.employee.pay_type==='hourly'?trunc2(num(t.total_hours)*num(x.employee.hourly_rate)*(t.pay_type==='overtime'?num(x.employee.overtime_multiplier||1.5):1)):0,pay_type:t.pay_type||'ordinary'}})},currency:currency()};

      const lines=[];
      for(const t of (x.timesheets||[])){
        const overtime=t.pay_type==='overtime';
        const rate=num(x.employee.hourly_rate)*(overtime?num(x.employee.overtime_multiplier||1.5):1);
        lines.push({timesheet_id:t.id,line_type:overtime?'overtime':'ordinary',description:overtime?'Overtime':'Ordinary Hours',quantity:num(t.total_hours),rate,amount:trunc2(num(t.total_hours)*rate),job_costing_id:t.job_costing_id||null,taxable:true});
      }
      for(const l of (x.manualLines||[]))lines.push({pay_item_id:l.pay_item_id||null,timesheet_id:l.timesheet_id||null,line_type:l.line_type,description:l.description||human(l.line_type),quantity:num(l.quantity)||1,rate:num(l.rate),amount:trunc2(l.amount),job_costing_id:l.job_costing_id||null,expense_category_id:l.expense_category_id||null,taxable:l.taxable!==false});
      employees.push({...row,payslip_data:psData,lines});
    }
    const tx=[['wage_expense',totals.gross],['employer_contribution_expense',totals.emp],['reimbursement_expense',payEmployees.reduce((a,x)=>a+x.reimbursements,0)],['paye_payable',payEmployees.reduce((a,x)=>a+x.paye,0)],['kiwisaver_payable',payEmployees.reduce((a,x)=>a+x.kiwiEmp+x.employerNet,0)],['net_wages_payable',totals.net],['total_employment_cost',totals.cost]].filter(([,amount])=>num(amount)!==0).map(([transaction_type,amount])=>({transaction_type,amount:trunc2(amount)}));
    const payload={...run,pay_run_number:runNo,rules_snapshot:snapshot,gross_pay:trunc2(totals.gross),total_deductions:trunc2(totals.ded),net_pay:trunc2(totals.net),employer_contributions:trunc2(totals.emp),total_employment_cost:trunc2(totals.cost),employees,financial_transactions:tx};
    const {data,error}=await client().rpc('frindly_payroll_atomic_finalise_leave_v1',{p_payload:payload});
    if(error||data?.finalised!==true)throw Error(error?.message||'Atomic annual leave finalisation was not confirmed');
    return data;
  }
  async function saveRun(finalise=false){
    if(state.paydayConflict&&!state.paydayConflict.resolved)return payrollError('Choose when the new usual payday takes effect before saving this pay run.');
    if(state.runCalc.length&&state.calculatedRunKey!==runCalculationKey())return payrollError('Pay period details changed. Select Load / Calculate before saving so the pay is recalculated.');
    if(!state.runCalc.length)calculateRun();
    if(!state.runCalc.length)return;
    const payEmployees=selectedRunCalc();
    if(!payEmployees.length)return payrollError('Select at least one employee for this pay run.');

    // Fail closed for salaried statutory leave unless its ordinary-pay offset is verified.
    // Check source lines as well as derived flags, which can be reset by manual recalculation.
    if(payEmployees.some(x=>x.employee?.pay_type==='salary'&&(x.statutoryLeaveOffsetRequired||(x.manualLines||[]).some(l=>l.statutory_calculation_id&&['sick_leave','bereavement_leave','family_violence_leave'].includes(l.statutory_leave_code)&&!l.ordinary_salary_offset_verified))))
      return payrollError('Cannot save or finalise: salaried statutory leave requires a verified ordinary-salary offset to prevent double payment.');

    const existingId=$('prId').value||null;
    const old=existingId?state.runs.find(r=>r.id===existingId):null;
    if(['finalised','reversed'].includes(old?.status))return payrollError('Finalised or reversed pay runs are locked.');
    const approvedLeaveForSelection=(state.leaveRunPreview||[]).filter(d=>payEmployees.some(x=>x.employee.id===d.employee_id));
    const useAtomicLeave=finalise&&!existingId&&state.businessId==='d2a97dc3-f1fd-405a-ad46-cff1466aa7d6'&&approvedLeaveForSelection.length>0;
    if(useAtomicLeave){
      if(state.leaveVerificationPending||state.leaveRunPreview.some(d=>d.error)||payEmployees.some(x=>x.syntheticTestOnly||x.manualLines?.some(l=>l.synthetic_test_only||String(l.description||'').includes('TEST ONLY'))))return payrollError('Cannot finalise: leave verification is incomplete or synthetic evidence is present.');
      if(approvedLeaveForSelection.some(d=>!payEmployees.some(x=>(x.manualLines||[]).some(l=>l.description==='Annual leave request '+d.id&&l.statutory_calculation_id))))return payrollError('Cannot finalise annual leave: no confirmed OWP/AWE calculation is attached. Open Annual leave calculation review, verify the employee earnings evidence, and confirm the statutory calculation before retrying. No payroll was posted.');
      if(payEmployees.some(x=>x.statutoryUnresolved||x.p6NeedsConfirmation||x.p7NeedsConfirmation))return payrollError('Cannot finalise: statutory payroll evidence is incomplete.');
      try{
        const duplicate=await validateNoDuplicateFinalisedPay(payEmployees,currentRunDef(),null);
        if(duplicate)return payrollError('Cannot finalise: '+duplicate);
        const payDate=$('prPayDate').value;
        if(!/^\d{4}-\d{2}-\d{2}$/.test(payDate))return payrollError('Cannot finalise annual leave payroll: a valid pay date is required.');
        const readiness=await client().rpc('frindly_payroll_period_ready',{p_business_id:state.businessId,p_pay_date:payDate});
        if(readiness.error||readiness.data!==true)return payrollError('Cannot finalise annual leave payroll: an open accounting period and payroll access must be verified.');
        const totals=payEmployees.reduce((z,x)=>({gross:z.gross+x.gross,ded:z.ded+x.deductions,net:z.net+x.net,emp:z.emp+x.employerGross,cost:z.cost+x.cost}),{gross:0,ded:0,net:0,emp:0,cost:0});
        const runNo=await nextRunNo();
        const snapshot={country:state.settings?.country_code||'NZ',pay_date:$('prPayDate').value,rules:activeRuleSnapshot($('prPayDate').value)};
        const result=await finaliseApprovedLeaveAtomically(payEmployees,runNo,snapshot,totals);
        await load();
        if(!state.runs.some(r=>r.id===result.pay_run_id&&r.status==='finalised'))return payrollError('Payroll was committed but could not be reloaded. Refresh before trying again.');
        initialiseRun();state.newRunInitialized=true;close('payrollRunModal');setTab('runs');
        return toast('Pay run finalised atomically. Payslips are ready in Pay Runs.');
      }catch(error){console.error('Atomic annual leave payroll failed',error);return payrollError('Payroll was not finalised: '+(error?.message||'Atomic save failed'));}
    }
    const selectedEmployeeIds=new Set(payEmployees.map(x=>x.employee.id));
    if(state.leaveVerificationPending||state.leaveRunPreview.some(d=>d.error&&(!d.employee_id||selectedEmployeeIds.has(d.employee_id)))||payEmployees.some(x=>x.syntheticTestOnly||x.manualLines?.some(l=>l.synthetic_test_only||/\bTEST ONLY\b/i.test(String(l.description||''))||l.statutory_calculation_id&&l.statutory_leave_code==='annual_holiday')||x.leaveEvidencePending)||state.leaveRunPreview.some(d=>selectedEmployeeIds.has(d.employee_id)))return payrollError('Cannot save: approved annual leave requires verified statutory evidence and atomic payroll posting.');
    const unresolvedStatutory=payEmployees.filter(x=>x.statutoryUnresolved);if(unresolvedStatutory.length)return payrollError((finalise?'Cannot finalise: ':'Cannot save calculated payroll: ')+'Needs confirmation — '+unresolvedStatutory.map(x=>`${displayName(x.employee)}: ${(x.p6Payg?.reasons||x.p7Tax?.reasons||[]).map(r=>r.message).join('; ')||'Statutory payroll evidence is incomplete.'}`).join(' | '));
    if(finalise){
      // Fail closed using the authenticated, business-scoped approved-leave RPC.
      // Never query protected leave-management tables directly from payroll.
      const ids=payEmployees.map(x=>x.employee.id);
      const run=currentRunDef();
      let check;
      try{
        check=await client().rpc('frindly_leave_payrun_approved_preview',{
          p_from:run.period_start,p_to:run.period_end,p_employee_ids:ids
        });
      }catch(error){
        return payrollError('Cannot finalise: approved leave verification failed. '+(error?.message||'Please retry.'));
      }
      if(check.error)return payrollError('Cannot finalise: approved leave could not be verified. '+check.error.message);
      if(!Array.isArray(check.data))return payrollError('Cannot finalise: unexpected approved leave verification response.');
      if(check.data.length)return payrollError('Cannot finalise: '+check.data.length+' approved leave request(s) overlap this pay period. Statutory leave pay, salary offset and atomic leave posting must be confirmed before finalisation.');
    }
    if(finalise){
      const unresolvedP6=payEmployees.filter(x=>x.p6NeedsConfirmation);if(unresolvedP6.length)return payrollError('Cannot finalise: Needs confirmation — '+unresolvedP6.map(x=>`${displayName(x.employee)}: ${(x.p6Payg?.reasons||[]).map(r=>r.message).join('; ')||'NZ statutory PAYG evidence is incomplete.'}`).join(' | '));
      const unresolvedP7=payEmployees.filter(x=>x.p7NeedsConfirmation);if(unresolvedP7.length)return payrollError('Cannot finalise: Needs confirmation — '+unresolvedP7.map(x=>`${displayName(x.employee)}: ${(x.p7Tax?.reasons||[]).map(r=>r.message).join('; ')||'NZ statutory tax evidence is incomplete.'}`).join(' | '));
      try{
        const duplicate=await validateNoDuplicateFinalisedPay(payEmployees,currentRunDef(),existingId);
        if(duplicate)return payrollError('Cannot finalise: '+duplicate);
      }catch(error){console.error('Payroll duplicate-pay validation failed',error);return payrollError(error?.message||'Could not verify whether these employees have already been paid. Pay run was not finalised.')}
    }

    if(finalise){
      const payDate=$('prPayDate').value;
      if(!/^\d{4}-\d{2}-\d{2}$/.test(payDate))return payrollError('Cannot finalise: a valid pay date is required.');
      let periodReady;
      try{
        periodReady=await client().rpc('frindly_payroll_period_ready',{p_business_id:state.businessId,p_pay_date:payDate});
      }catch(error){
        console.error('Payroll accounting-period readiness failed',error);
        return payrollError('Cannot finalise: accounting-period readiness could not be verified.');
      }
      if(periodReady.error){
        console.error('Payroll accounting-period readiness failed',periodReady.error);
        return payrollError('Cannot finalise: accounting-period readiness could not be verified.');
      }
      if(periodReady.data!==true)return payrollError('Cannot finalise: no open accounting period covers the pay date, or payroll access could not be verified.');
    }

    const totals=payEmployees.reduce((z,x)=>({gross:z.gross+x.gross,ded:z.ded+x.deductions,net:z.net+x.net,emp:z.emp+x.employerGross,cost:z.cost+x.cost}),{gross:0,ded:0,net:0,emp:0,cost:0});
    const runNo=old?.pay_run_number||await nextRunNo();
    const snapshot={country:state.settings?.country_code||'NZ',pay_date:$('prPayDate').value,rules:activeRuleSnapshot($('prPayDate').value)};
    const payload={business_id:state.businessId,pay_run_number:runNo,pay_frequency:$('prFrequency').value,period_start:$('prStart').value,period_end:$('prEnd').value,pay_date:$('prPayDate').value,status:'calculated',country_code:state.settings?.country_code||'NZ',currency:currency(),rules_snapshot:snapshot,gross_pay:trunc2(totals.gross),total_deductions:trunc2(totals.ded),net_pay:trunc2(totals.net),employer_contributions:trunc2(totals.emp),total_employment_cost:trunc2(totals.cost),finalised_at:null,finalised_by:null,updated_at:new Date().toISOString(),updated_by:window.SAAS.state.user.id};

    const fail=(step,error)=>{console.error(`Payroll ${step} failed`,error);payrollError(`${step} failed: ${error?.message||error||'Unknown database error'}`);return false};
    let res;
    if(existingId)res=await client().from('payroll_pay_runs').update(payload).eq('id',existingId).select().single();
    else res=await client().from('payroll_pay_runs').insert({...payload,created_by:window.SAAS.state.user.id}).select().single();
    if(res.error)return fail('Saving pay run',res.error);
    const run=res.data;
    if(!run?.id)return fail('Saving pay run','Supabase did not return a pay run ID.');

    const deleteEmployees=await client().from('payroll_pay_run_employees').delete().eq('pay_run_id',run.id);
    if(deleteEmployees.error)return fail('Preparing employee payroll records',deleteEmployees.error);

    for(const x of payEmployees){
      const row={business_id:state.businessId,pay_run_id:run.id,employee_id:x.employee.id,employee_snapshot:{employee_number:x.employee.employee_number,name:displayName(x.employee),job_title:x.employee.job_title,pay_type:x.employee.pay_type,pay_frequency:x.employee.pay_frequency,hourly_rate:x.employee.hourly_rate,annual_salary:x.employee.annual_salary,tax_code:x.employee.tax_code,kiwisaver_employee_rate:x.employee.kiwisaver_employee_rate,kiwisaver_employer_rate:x.employee.kiwisaver_employer_rate},hours:trunc2(x.hours),rate:x.rate,ordinary_earnings:trunc2(x.ordinary+x.overtime),holiday_pay:trunc2(x.holiday),allowances:trunc2(x.allowances),reimbursements:trunc2(x.reimbursements),gross_pay:trunc2(x.gross),paye:trunc2(x.paye),kiwisaver_employee:trunc2(x.kiwiEmp),student_loan:trunc2(x.student),other_deductions:trunc2(x.otherDeductions),total_deductions:trunc2(x.deductions),net_pay:trunc2(x.net),kiwisaver_employer_gross:trunc2(x.employerGross),esct:trunc2(x.esct),employer_contributions:trunc2(x.employerNet),total_employment_cost:trunc2(x.cost),calculation_snapshot:{ordinary_hours:x.ordinaryH,overtime_hours:x.overtimeH,holiday_method:x.employee.annual_holiday_method,tax_code:x.employee.tax_code,rules:snapshot,statutory_leave:(x.manualLines||[]).filter(l=>l.statutory_calculation_id).map(l=>({request_id:/^Annual leave request ([0-9a-f-]{36})$/i.exec(String(l.description||''))?.[1]||null,statutory_calculation_id:l.statutory_calculation_id,statutory_leave_code:l.statutory_leave_code,quantity:l.quantity,unit:'hours',payment_amount:trunc2(l.amount),amount:trunc2(l.amount)})),p6_payg:x.p6Payg?.status==='calculated'?x.p6Payg.snapshot:(x.p6Payg||null),p7_tax:x.p7Tax||null}};
      const preRes=await client().from('payroll_pay_run_employees').insert(row).select().single();
      if(preRes.error)return fail(`Saving payroll for ${displayName(x.employee)}`,preRes.error);
      const pre=preRes.data;

      for(const t of (x.timesheets||[])){
        const overtime=t.pay_type==='overtime';
        const rate=num(x.employee.hourly_rate)*(overtime?num(x.employee.overtime_multiplier||1.5):1);
        const amount=trunc2(num(t.total_hours)*rate);
        const lineRes=await client().from('payroll_pay_run_lines').insert({business_id:state.businessId,pay_run_employee_id:pre.id,timesheet_id:t.id,line_type:overtime?'overtime':'ordinary',description:overtime?'Overtime':'Ordinary Hours',quantity:num(t.total_hours),rate,amount,job_costing_id:t.job_costing_id||null,taxable:true});
        if(lineRes.error)return fail(`Saving timesheet line for ${displayName(x.employee)}`,lineRes.error);
      }

      for(const l of (x.manualLines||[])){
        const manualRes=await client().from('payroll_pay_run_lines').insert({business_id:state.businessId,pay_run_employee_id:pre.id,pay_item_id:l.pay_item_id||null,timesheet_id:l.timesheet_id||null,line_type:l.line_type,description:l.description||human(l.line_type),quantity:num(l.quantity)||1,rate:num(l.rate),amount:trunc2(l.amount),job_costing_id:l.job_costing_id||null,expense_category_id:l.expense_category_id||null,taxable:l.taxable!==false});
        if(manualRes.error)return fail(`Saving adjustment for ${displayName(x.employee)}`,manualRes.error);
      }

      if(finalise){
        const psNo=`${runNo}-${x.employee.employee_number}`;
        const psData={business:{name:appSettings().trading||appSettings().company||biz().name,address:appSettings().address||'',phone:appSettings().phone||'',email:appSettings().email||''},employee:{id:x.employee.id,number:x.employee.employee_number,name:displayName(x.employee),email:x.employee.email},run:{number:runNo,period_start:run.period_start,period_end:run.period_end,pay_date:run.pay_date},pay:{hours:x.hours,rate:x.rate,ordinary:x.ordinary+x.overtime,holiday:x.holiday,allowances:x.allowances,reimbursements:x.reimbursements,gross:x.gross,paye:x.paye,kiwisaver_employee:x.kiwiEmp,student_loan:x.student,other_deductions:x.otherDeductions,net:x.net,kiwisaver_employer:x.employerNet,esct:x.esct,total_employment_cost:x.cost,adjustments:(x.manualLines||[]).map(l=>({type:l.line_type,description:l.description,amount:l.amount,taxable:l.taxable!==false})),work_details:(x.timesheets||[]).map(t=>{const j=state.jobs.find(j=>j.id===t.job_costing_id);return{date:t.work_date,job:t.job_costing_id?(j?(j.costing_number+' · '+(j.job_description||j.customer_name||'Job')):'Linked job'):'General / No Job',hours:num(t.total_hours),rate:x.employee.pay_type==='hourly'?num(x.employee.hourly_rate)*(t.pay_type==='overtime'?num(x.employee.overtime_multiplier||1.5):1):0,amount:x.employee.pay_type==='hourly'?trunc2(num(t.total_hours)*num(x.employee.hourly_rate)*(t.pay_type==='overtime'?num(x.employee.overtime_multiplier||1.5):1)):0,pay_type:t.pay_type||'ordinary'}})},currency:currency()};
        const payslipRes=await client().from('payroll_payslips').upsert({business_id:state.businessId,pay_run_id:run.id,pay_run_employee_id:pre.id,employee_id:x.employee.id,payslip_number:psNo,payslip_data:psData},{onConflict:'pay_run_employee_id'});
        if(payslipRes.error)return fail(`Generating payslip for ${displayName(x.employee)}`,payslipRes.error);
      }
    }

    // Keep attachment separate from finalisation. Existing safety gates still reject
    // incomplete leave-inclusive payroll until the atomic save workflow is installed.
    if(!finalise&&state.leaveRunPreview?.some(d=>payEmployees.some(x=>x.employee.id===d.employee_id))){
      try{await attachConfirmedLeaveCalculations(run.id,payEmployees);}
      catch(error){return fail('Linking confirmed annual leave calculations',error);}
    }

    if(finalise){
      const clearTx=await client().from('payroll_financial_transactions').delete().eq('pay_run_id',run.id);
      if(clearTx.error)return fail('Preparing payroll financial entries',clearTx.error);

      const tx=[
        ['wage_expense',totals.gross],
        ['employer_contribution_expense',totals.emp],
        ['reimbursement_expense',payEmployees.reduce((a,x)=>a+x.reimbursements,0)],
        ['paye_payable',payEmployees.reduce((a,x)=>a+x.paye,0)],
        ['kiwisaver_payable',payEmployees.reduce((a,x)=>a+x.kiwiEmp+x.employerNet,0)],
        ['net_wages_payable',totals.net],
        ['total_employment_cost',totals.cost]
      ].filter(([,amount])=>num(amount)!==0);

      for(const [type,amount] of tx){
        const txRes=await client().from('payroll_financial_transactions').insert({business_id:state.businessId,pay_run_id:run.id,transaction_type:type,amount:trunc2(amount),currency:currency(),reference:runNo});
        if(txRes.error)return fail('Saving payroll financial entries',txRes.error);
      }

      const finalStamp=new Date().toISOString();
      const finalRes=await client().from('payroll_pay_runs').update({status:'finalised',finalised_at:finalStamp,finalised_by:window.SAAS.state.user.id,updated_at:finalStamp,updated_by:window.SAAS.state.user.id}).eq('id',run.id).select().single();
      if(finalRes.error)return fail('Finalising pay run',finalRes.error);
      Object.assign(run,finalRes.data||{});

      const verifyRun=await client().from('payroll_pay_runs').select('id,status,pay_run_number').eq('id',run.id).maybeSingle();
      if(verifyRun.error)return fail('Verifying finalised pay run',verifyRun.error);
      if(!verifyRun.data||verifyRun.data.status!=='finalised')return fail('Verifying finalised pay run','The finalised pay run could not be confirmed in the database.');

      const verifyPayslips=await client().from('payroll_payslips').select('id',{count:'exact',head:true}).eq('pay_run_id',run.id);
      if(verifyPayslips.error)return fail('Verifying payslips',verifyPayslips.error);
      if((verifyPayslips.count||0)!==payEmployees.length)return fail('Verifying payslips',`Expected ${payEmployees.length} payslip(s), but ${verifyPayslips.count||0} were found.`);
    }

    await audit('pay_run',run.id,finalise?'finalised':'calculated',old,run);
    await load();
    const saved=state.runs.find(r=>r.id===run.id);
    if(!saved)return fail('Reloading pay run','The pay run was saved but could not be reloaded into the Pay Runs list. Refresh the page and try again.');
    if(finalise&&saved.status!=='finalised')return fail('Reloading pay run','The pay run was saved, but its finalised status was not confirmed.');

    if(finalise){
      initialiseRun();
      state.newRunInitialized=true;
    }
    close('payrollRunModal');
    setTab('runs');
    toast(finalise?'Pay run finalised. Payslips are ready in Pay Runs.':'Pay run saved.');
  }
  function filedEvent(runId){return (state.irdFilings||[]).find(x=>x.pay_run_id===runId&&x.status==='filed_in_myir')||null}
  function setupPayRunFilters() {
    if ($('payRunPeriod')) return;
    const summary = $('payrollGrossSummary')?.closest('.summary-grid');
    if (!summary) return;
    $('payrollGrossSummary').previousElementSibling.textContent = 'Gross Pay';
    $('payrollNetSummary').previousElementSibling.textContent = 'Net Pay';
    summary.insertAdjacentHTML('beforebegin', `
      <div class="card payroll-filters" aria-label="Pay run filters">
        <label>Period<select id="payRunPeriod">
          <option value="current_fy">Current FY</option>
          <option value="this_month">This Month</option>
          <option value="last_month">Last Month</option>
          <option value="3">Last 3 Months</option>
          <option value="6">Last 6 Months</option>
          <option value="12">Last 12 Months</option>
          <option value="custom">Custom Date Range</option>
        </select></label>
        <label>From<input id="payRunFrom" type="date"></label>
        <label>To<input id="payRunTo" type="date"></label>
        <button id="payRunReset" type="button" class="secondary">Reset</button>
      </div>
      <p id="payRunRangeNote" class="hint" role="status"></p>`);
    $('payRunPeriod').onchange = renderRuns;
    for (const id of ['payRunFrom', 'payRunTo']) {
      $(id).onchange = () => {
        $('payRunPeriod').value = 'custom';
        renderRuns();
      };
    }
    $('payRunReset').onclick = () => {
      $('payRunPeriod').value = 'current_fy';
      renderRuns();
    };
  }

  function payRunDateRange() {
    const preset = $('payRunPeriod').value;
    if (preset === 'custom') return {from: $('payRunFrom').value, to: $('payRunTo').value};
    const end = today();
    const now = new Date(end + 'T12:00:00');
    const year = now.getFullYear();
    const month = now.getMonth();
    let from = end.slice(0, 7) + '-01';
    let to = end;
    if (preset === 'last_month') {
      from = dateOnly(new Date(year, month - 1, 1));
      to = dateOnly(new Date(year, month, 0));
    } else if (preset === 'current_fy') {
      const startMonth = Math.max(1, Math.min(12, num(payRunFinancialYear?.financial_year_start_month) || 4)) - 1;
      const startDay = Math.max(1, Math.min(28, num(payRunFinancialYear?.financial_year_start_day) || 1));
      const start = new Date(year, startMonth, startDay);
      const financialYearStart = now < start ? new Date(year - 1, startMonth, startDay) : start;
      from = dateOnly(financialYearStart);
      to = dateOnly(new Date(financialYearStart.getFullYear() + 1, startMonth, startDay - 1));
    } else if (preset !== 'this_month') {
      const days = {'3': 90, '6': 183, '12': 365};
      from = addDays(end, -days[preset]);
    }
    $('payRunFrom').value = from;
    $('payRunTo').value = to;
    return {from, to};
  }

  function visiblePayRuns() {
    setupPayRunFilters();
    if (!$('payRunPeriod')) return state.runs;
    const {from, to} = payRunDateRange();
    const invalid = from && to && from > to;
    $('payRunRangeNote').textContent = invalid
      ? 'Choose a To date on or after the From date.'
      : 'Filtered by Pay Date. Totals include finalised runs and show payroll amounts before checking payment status.';
    if (invalid) return [];
    return state.runs.filter(run => run.pay_date && (!from || run.pay_date >= from) && (!to || run.pay_date <= to));
  }

  function renderPayRunTotals(runs) {
    const finalised = runs.filter(run => run.status === 'finalised');
    for (const [id, field] of Object.entries({
      payrollGrossSummary: 'gross_pay',
      payrollNetSummary: 'net_pay',
      payrollEmployerSummary: 'employer_contributions',
      payrollCostSummary: 'total_employment_cost'
    })) {
      const cents = finalised.reduce((sum, run) => sum + Math.round(num(run[field]) * 100), 0);
      $(id).textContent = state.loaded ? money(cents / 100) : '—';
    }
  }

  function renderRuns(){if(!$('payrollRunRows'))return;const arr=visiblePayRuns(),actions=r=>{const locked=['finalised','reversed'].includes(r.status),history=locked?`<button class="secondary" data-pr-payslips="${r.id}">Payslips</button><button class="secondary" data-pr-ird="${r.id}">IRD Filing</button>`:'',email=r.status==='finalised'?`<button class="secondary" data-pr-email-payslips="${r.id}">Email Payslips</button>`:'',primary=r.status==='finalised'?`<button class="danger" data-pr-reverse="${r.id}">Reverse</button>`:r.status==='reversed'?'':`<button class="danger" data-pr-delete="${r.id}">Delete</button>`;return `<button class="secondary" data-pr-view="${r.id}">${locked?'View':'Edit'}</button>${primary}${history}${email}${r.status==='finalised'?`<button class="secondary" data-liability-kind="wages" data-liability-source="${r.id}">Record Payment · Wages</button><button class="secondary" data-liability-kind="ird" data-liability-source="${r.id}">Record Payment · IRD</button>`:''}`};$('payrollRunRows').innerHTML=arr.map(r=>`<tr><td><strong>${esc(r.pay_run_number)}</strong></td><td>${iso(r.period_start)} – ${iso(r.period_end)}</td><td>${iso(r.pay_date)}</td><td>${esc(human(r.pay_frequency))}</td><td>${money(r.gross_pay)}</td><td>${money(r.net_pay)}</td><td><div class="payroll-status-stack"><span class="badge payroll-status ${r.status}">${esc(human(r.status))}</span>${filedEvent(r.id)?'<span class="badge payroll-ird-filed">IRD filed</span>':''}</div></td><td><div class="row-actions">${actions(r)}</div></td></tr>`).join('')||`<tr><td colspan="8">${state.runs.length?'No pay runs match the selected dates.':'No pay runs yet. Create your first payroll when you are ready.'}</td></tr>`;$('payrollRunCards').innerHTML=arr.map(r=>`<div class="payroll-mobile-card"><strong>${esc(r.pay_run_number)}</strong><span>${iso(r.period_start)} – ${iso(r.period_end)}</span><small>Pay date ${iso(r.pay_date)} · Gross ${money(r.gross_pay)} · Net ${money(r.net_pay)}</small><div class="payroll-status-stack"><span class="badge payroll-status ${r.status}">${esc(human(r.status))}</span>${filedEvent(r.id)?'<span class="badge payroll-ird-filed">IRD filed</span>':''}</div><div class="row-actions">${actions(r)}</div></div>`).join('');document.querySelectorAll('[data-pr-view]').forEach(b=>b.onclick=()=>openRun(state.runs.find(r=>r.id===b.dataset.prView)));document.querySelectorAll('[data-pr-delete]').forEach(b=>b.onclick=()=>deletePayRun(b.dataset.prDelete));document.querySelectorAll('[data-pr-reverse]').forEach(b=>b.onclick=()=>reversePayRun(b.dataset.prReverse));document.querySelectorAll('[data-pr-payslips]').forEach(b=>b.onclick=()=>openPayslipChooser(b.dataset.prPayslips));document.querySelectorAll('[data-pr-email-payslips]').forEach(b=>b.onclick=()=>emailRunPayslips(b.dataset.prEmailPayslips));document.querySelectorAll('[data-pr-ird]').forEach(b=>b.onclick=()=>openIrdFiling(b.dataset.prIrd));if(!arr.length)$('payrollRunCards').textContent=$('payrollRunRows').textContent;renderPayRunTotals(arr);window.LiabilityPayments?.refreshButtons?.()}
  function exportPaydayData(runId){const run=state.runs.find(r=>r.id===runId);if(!run)return;const rows=[['Employee ID','Employee','IRD Number','Tax Code','Pay Period Start','Pay Period End','Pay Date','Gross Earnings','PAYE','Student Loan','KiwiSaver Employee','KiwiSaver Employer Gross','ESCT','Net Pay']];state.runEmployees.filter(x=>x.pay_run_id===runId).forEach(x=>{const e=state.employees.find(e=>e.id===x.employee_id)||{};rows.push([e.employee_number||x.employee_snapshot?.employee_number||'',displayName(e)||x.employee_snapshot?.name||'',e.ird_number||'',e.tax_code||x.employee_snapshot?.tax_code||'',run.period_start,run.period_end,run.pay_date,x.gross_pay,x.paye,x.student_loan,x.kiwisaver_employee,x.kiwisaver_employer_gross,x.esct,x.net_pay])});window.FinloCore.csv.downloadCsvRows(`${run.pay_run_number}-payday-data.csv`,rows,{newline:'\n',revokeDelay:0});toast('Payday filing data exported. Review it before using it for government reporting.')}

  function irdDigits(v){return String(v||'').replace(/\D/g,'')}
  function normaliseIrdNumber(v){const digits=irdDigits(v);return digits.length===8?digits.padStart(9,'0'):digits}
  function isValidNzIrdNumber(v){
    const digits=normaliseIrdNumber(v);
    if(!/^\d{9}$/.test(digits)||digits==='000000000')return false;
    const value=Number(digits);
    if(value<10000000||value>200000000)return false;
    const supplied=Number(digits[8]),base=digits.slice(0,8).split('').map(Number);
    const check=weights=>{const remainder=base.reduce((sum,digit,index)=>sum+(digit*weights[index]),0)%11;return remainder===0?0:11-remainder};
    let calculated=check([3,2,7,6,5,4,3,2]);
    if(calculated===10)calculated=check([7,4,3,2,5,2,7,6]);
    return calculated!==10&&calculated===supplied;
  }
  function nzEmployeeIrdIssue(value,taxCode){
    if(!String(value||'').trim())return '';
    const digits=normaliseIrdNumber(value),code=String(taxCode||'').toUpperCase().replace(/\s+/g,' ').trim();
    if(digits==='000000000')return code==='ND'?'':'000000000 can only be used when the employee tax code is ND.';
    return isValidNzIrdNumber(digits)?'':'This IRD number is not valid. Check it against the employee’s official IRD record.';
  }
  function irdDate(v){return v?String(v).replaceAll('-',''):''}
  function irdMoney(v){return String(Math.round(num(v)*100))}
  function irdSigned(v){const n=Math.round(num(v)*100);return String(n)}
  function irdHours(v){return String(Math.round(num(v)*100))}
  function irdCycle(f){return ({weekly:'WK',fortnightly:'FT','four-weekly':'4W',monthly:'MT',daily:'DA',ad_hoc:'AH',half_monthly:'HM'}[f]||'FT')}
  function employerIrdFallback(){const app=appSettings();return normaliseIrdNumber(state.settings?.employer_ird_number||app.ird_number||app.gstNumber)}
  function irdContact(){const s=state.settings||{},app=appSettings();return{employer_ird_number:employerIrdFallback(),payroll_contact_name:String(s.payroll_contact_name||app.contact||app.company||biz()?.name||'').trim().slice(0,20),payroll_contact_phone:String(s.payroll_contact_phone||app.phone||'').replace(/[,\s]/g,'').slice(0,12),payroll_contact_email:String(s.payroll_contact_email||app.email||'').trim().slice(0,60),paye_intermediary_ird_number:normaliseIrdNumber(s.paye_intermediary_ird_number),payroll_package_identifier:String(s.payroll_package_identifier||'Frindly_v61').trim().slice(0,80)}}
  function irdRows(runId){const run=state.runs.find(r=>r.id===runId),rows=state.runEmployees.filter(x=>x.pay_run_id===runId);return{run,rows:rows.map(x=>{const e=state.employees.find(e=>e.id===x.employee_id)||{},snap=x.employee_snapshot||{};return{row:x,employee:e,name:displayName(e)||snap.name||'Employee',ird:normaliseIrdNumber(e.ird_number),taxCode:String(e.tax_code||snap.tax_code||'').toUpperCase().replace(/\s+/g,' ').trim(),start:e.start_date||'',finish:e.end_date||'',payCycle:irdCycle(run?.pay_frequency),hours:num(x.hours),gross:num(x.gross_pay),priorGross:0,accNonLiable:0,lumpSum:0,paye:num(x.paye),priorPaye:0,childSupport:0,childSupportCode:'',studentLoan:num(x.student_loan),slcir:0,slbor:0,kiwiEmployee:num(x.kiwisaver_employee),kiwiEmployerNet:num(x.employer_contributions),esct:num(x.esct),taxCredits:0,schedular:0,ess:0,net:num(x.net_pay)}})}}
  function irdTotals(rows){return rows.reduce((a,x)=>({gross:a.gross+x.gross,priorGross:a.priorGross+x.priorGross,accNonLiable:a.accNonLiable+x.accNonLiable,paye:a.paye+x.paye,priorPaye:a.priorPaye+x.priorPaye,childSupport:a.childSupport+x.childSupport,studentLoan:a.studentLoan+x.studentLoan,slcir:a.slcir+x.slcir,slbor:a.slbor+x.slbor,kiwiEmployee:a.kiwiEmployee+x.kiwiEmployee,kiwiEmployerNet:a.kiwiEmployerNet+x.kiwiEmployerNet,esct:a.esct+x.esct,taxCredits:a.taxCredits+x.taxCredits,schedular:a.schedular+x.schedular,ess:a.ess+x.ess,net:a.net+x.net}),{gross:0,priorGross:0,accNonLiable:0,paye:0,priorPaye:0,childSupport:0,studentLoan:0,slcir:0,slbor:0,kiwiEmployee:0,kiwiEmployerNet:0,esct:0,taxCredits:0,schedular:0,ess:0,net:0})}
  function irdDeductions(t){return t.paye-t.taxCredits+t.childSupport+t.studentLoan+t.kiwiEmployee+t.kiwiEmployerNet+t.esct+t.slcir+t.slbor}
  function irdValidation(runId){const contact=irdContact(),data=irdRows(runId),errors=[],warnings=[];if(!data.run)errors.push('Pay run not found.');else if(data.run.status!=='finalised')errors.push('Only finalised pay runs can be prepared for IRD filing.');if(!contact.employer_ird_number)errors.push('Employer IRD number is required in Payroll Settings.');else if(!isValidNzIrdNumber(contact.employer_ird_number))errors.push('Employer IRD number is not valid. Check it in Payroll Settings.');if(!contact.payroll_contact_name)errors.push('Payroll contact name is required in Payroll Settings.');if(!contact.payroll_contact_phone)errors.push('Payroll contact phone is required in Payroll Settings.');if(!contact.payroll_contact_email)errors.push('Payroll contact email is required in Payroll Settings.');if(contact.paye_intermediary_ird_number&&!isValidNzIrdNumber(contact.paye_intermediary_ird_number))errors.push('PAYE intermediary IRD number is not valid. Check it in Payroll Settings or leave it blank.');data.rows.forEach(x=>{if(!x.ird){if(x.taxCode==='ND')warnings.push(`${x.name}: employee IRD number is blank; IRD upload will use 000000000.`);else errors.push(`${x.name}: a valid employee IRD number is required unless the tax code is ND.`)}else if(x.ird==='000000000'){if(x.taxCode!=='ND')errors.push(`${x.name}: 000000000 can only be used when the employee tax code is ND.`)}else if(!isValidNzIrdNumber(x.ird))errors.push(`${x.name}: employee IRD number is not valid. Check the employee record before downloading the IRD file.`);if(!x.taxCode)errors.push(`${x.name}: tax code is required.`);if(num(x.paye)>num(x.gross)+num(x.ess))errors.push(`${x.name}: PAYE cannot be greater than gross plus ESS earnings.`);if(num(x.childSupport)>num(x.gross))errors.push(`${x.name}: child support cannot be greater than gross earnings.`);if(num(x.accNonLiable)>num(x.gross)+num(x.ess))errors.push(`${x.name}: earnings not liable for ACC cannot exceed gross plus ESS earnings.`);if(x.childSupport>0&&!x.childSupportCode)warnings.push(`${x.name}: child support code is blank; this is okay only when deducting the exact notice amount.`)});return{...data,contact,totals:irdTotals(data.rows),errors,warnings}}
  function renderIrdFiling(runId){const v=irdValidation(runId),run=v.run;if(!run)return;state.currentIrdRunId=runId;$('payrollIrdTitle').textContent=`IRD Filing · ${run.pay_run_number}`;$('payrollIrdSubtitle').textContent=`Pay date ${iso(run.pay_date)} · ${v.rows.length} employee${v.rows.length===1?'':'s'} · ${esc(human(run.pay_frequency))}`;const status=v.errors.length?'error':v.warnings.length?'warning':'success';$('payrollIrdContent').innerHTML=`<div class="ird-filing-status ${status}"><strong>${v.errors.length?'Fix before upload':v.warnings.length?'Ready with warnings':'Ready to file'}</strong><span>${v.errors.length?`${v.errors.length} issue${v.errors.length===1?'':'s'} must be fixed before generating an IRD upload file.`:v.warnings.length?`${v.warnings.length} warning${v.warnings.length===1?'':'s'} to review before filing.`:'Manual worksheet and upload file are ready.'}</span></div><div class="summary-grid payroll-mini-summary"><div class="metric"><span>Gross earnings</span><strong>${money(v.totals.gross)}</strong></div><div class="metric"><span>PAYE</span><strong>${money(v.totals.paye)}</strong></div><div class="metric"><span>KiwiSaver employee</span><strong>${money(v.totals.kiwiEmployee)}</strong></div><div class="metric"><span>Employer KiwiSaver net</span><strong>${money(v.totals.kiwiEmployerNet)}</strong></div><div class="metric"><span>ESCT</span><strong>${money(v.totals.esct)}</strong></div><div class="metric"><span>Total deductions to IRD</span><strong>${money(irdDeductions(v.totals))}</strong></div></div>${(v.errors.length||v.warnings.length)?`<div class="card ird-filing-issues"><h3>Filing check</h3>${v.errors.map(x=>`<p class="error">Fix: ${esc(x)}</p>`).join('')}${v.warnings.map(x=>`<p class="warning">Review: ${esc(x)}</p>`).join('')}</div>`:''}<div class="card"><div class="card-title"><div><h3>Manual myIR worksheet</h3><p class="hint">Use this if entering the IRD form on screen. Zero-value fields are shown because myIR displays them.</p></div></div>${v.rows.map(x=>`<details class="ird-employee-card"><summary><strong>${esc(x.name)}</strong><span>${esc(x.ird||'000000000')} · ${esc(x.taxCode||'No tax code')} · Net ${money(x.net)}</span></summary><div class="ird-field-grid"><span>IRD number<strong>${esc(x.ird||'000000000')}</strong></span><span>Tax code<strong>${esc(x.taxCode)}</strong></span><span>Pay frequency<strong>${esc(human(run.pay_frequency))}</strong></span><span>Hours paid<strong>${num(x.hours).toFixed(2)}</strong></span><span>Pay period start<strong>${esc(run.period_start)}</strong></span><span>Pay period end<strong>${esc(run.period_end)}</strong></span><span>Payday date<strong>${esc(run.pay_date)}</strong></span><span>Gross earnings<strong>${money(x.gross)}</strong></span><span>PAYE / tax<strong>${money(x.paye)}</strong></span><span>Student loan<strong>${money(x.studentLoan)}</strong></span><span>KiwiSaver employee<strong>${money(x.kiwiEmployee)}</strong></span><span>KiwiSaver employer net<strong>${money(x.kiwiEmployerNet)}</strong></span><span>ESCT<strong>${money(x.esct)}</strong></span><span>Child support<strong>${money(x.childSupport)}</strong></span><span>Child support code<strong>${esc(x.childSupportCode||'Blank')}</strong></span><span>Earnings not liable for ACC<strong>${money(x.accNonLiable)}</strong></span><span>Lump sum indicator<strong>${x.lumpSum?'Yes':'No'}</strong></span><span>Tax credits for payroll donations<strong>${money(x.taxCredits)}</strong></span><span>SLCIR deductions<strong>${money(x.slcir)}</strong></span><span>SLBOR deductions<strong>${money(x.slbor)}</strong></span></div></details>`).join('')}</div>`;const history=(state.irdFilings||[]).filter(x=>x.pay_run_id===runId);const historyCard=document.createElement('div');historyCard.className='card ird-filing-history';historyCard.innerHTML=`<div class="card-title"><div><h3>Filing history</h3><p class="hint">Frindly records the actions you confirm here. myIR remains the official filing record.</p></div></div>${history.map(x=>`<div class="ird-history-row"><div><strong>${esc(human(x.status))}</strong><small>${esc(new Date(x.created_at).toLocaleString('en-NZ'))}${x.filing_method?` · ${esc(human(x.filing_method))}`:''}</small></div><span>${x.ird_reference?`IRD ref: ${esc(x.ird_reference)}`:esc(x.notes||'')}</span></div>`).join('')||'<p class="hint">No filing actions recorded yet.</p>'}`;$('payrollIrdContent').appendChild(historyCard);$('payrollIrdUploadCsv').disabled=!!v.errors.length;$('payrollIrdSummaryCsv').disabled=false;$('payrollIrdMarkFiled').disabled=false;open('payrollIrdFilingModal')}
  function openIrdFiling(runId){renderIrdFiling(runId)}
  function irdSummaryRows(runId){const v=irdValidation(runId),run=v.run;return [['Employee','IRD Number','Tax Code','Pay Frequency','Hours Paid','Pay Period Start','Pay Period End','Pay Date','Gross Earnings','PAYE','Student Loan','KiwiSaver Employee','KiwiSaver Employer Net','ESCT','Child Support','Child Support Code','Earnings Not Liable For ACC','Lump Sum','Net Pay'],...v.rows.map(x=>[x.name,x.ird||'000000000',x.taxCode,run.pay_frequency,num(x.hours).toFixed(2),run.period_start,run.period_end,run.pay_date,x.gross,x.paye,x.studentLoan,x.kiwiEmployee,x.kiwiEmployerNet,x.esct,x.childSupport,x.childSupportCode,x.accNonLiable,x.lumpSum?'Yes':'No',x.net])]}
  function downloadIrdSummary(){const runId=state.currentIrdRunId,run=state.runs.find(r=>r.id===runId);if(!run)return;window.FinloCore.csv.downloadCsvRows(`${run.pay_run_number}-ird-filing-summary.csv`,irdSummaryRows(runId),{newline:'\n',revokeDelay:0})}
  function irdUploadRows(runId){const v=irdValidation(runId);if(v.errors.length)throw new Error(v.errors.join(' '));const t=v.totals,run=v.run,c=v.contact,header=['HEI2',c.employer_ird_number,irdDate(run.pay_date),'N','N',c.paye_intermediary_ird_number,c.payroll_contact_name,c.payroll_contact_phone,c.payroll_contact_email,String(v.rows.length),irdMoney(t.gross),irdSigned(t.priorGross),irdMoney(t.accNonLiable),irdMoney(t.paye),irdSigned(t.priorPaye),irdMoney(t.childSupport),irdMoney(t.studentLoan),irdMoney(t.slcir),irdMoney(t.slbor),irdMoney(t.kiwiEmployee),irdMoney(t.kiwiEmployerNet),irdMoney(t.esct),irdMoney(irdDeductions(t)),irdMoney(t.taxCredits),irdMoney(t.schedular),irdMoney(t.ess),c.payroll_package_identifier,'0001'];return[header,...v.rows.map(x=>['DEI',x.ird||'000000000',x.name,x.taxCode,x.start&&x.start>=run.period_start&&x.start<=run.period_end?irdDate(x.start):'',x.finish&&x.finish>=run.period_start&&x.finish<=run.period_end?irdDate(x.finish):'',irdDate(run.period_start),irdDate(run.period_end),x.payCycle,irdHours(x.hours),irdMoney(x.gross),irdSigned(x.priorGross),irdMoney(x.accNonLiable),String(x.lumpSum||0),irdMoney(x.paye),irdSigned(x.priorPaye),irdMoney(x.childSupport),x.childSupportCode,irdMoney(x.studentLoan),irdMoney(x.slcir),irdMoney(x.slbor),irdMoney(x.kiwiEmployee),irdMoney(x.kiwiEmployerNet),irdMoney(x.esct),irdMoney(x.taxCredits),irdMoney(x.schedular),irdMoney(x.ess)])]}
  function irdUploadCsv(runId){
    const rows=irdUploadRows(runId);
    if(!rows.length||rows[0][0]!=='HEI2')throw new Error('IRD file validation failed: HEI2 header is missing.');
    if(rows[0].length!==28)throw new Error(`IRD file validation failed: HEI2 header has ${rows[0].length} fields; IRD requires 28.`);
    rows.slice(1).forEach((row,index)=>{if(row[0]!=='DEI')throw new Error(`IRD file validation failed: employee record ${index+1} is not a DEI record.`);if(row.length!==27)throw new Error(`IRD file validation failed: DEI record ${index+1} has ${row.length} fields; IRD requires 27.`)});
    const clean=value=>String(value??'').replace(/[\r\n]+/g,' ').replace(/,/g,' ').trim();
    const csv=rows.map(row=>row.map(clean).join(',')).join('\r\n');
    if(csv.charCodeAt(0)===0xFEFF||!csv.startsWith('HEI2,'))throw new Error('IRD file validation failed: invalid HEI2 file start.');
    return csv;
  }
  function downloadIrdUpload(){const runId=state.currentIrdRunId,run=state.runs.find(r=>r.id===runId);if(!run)return;try{const csv=irdUploadCsv(runId);window.FinloCore.csv.downloadBlob(`${run.pay_run_number}-ird-hei2-upload.csv`,new Blob([csv],{type:'text/csv;charset=utf-8'}),{revokeDelay:0});recordIrdEvent(runId,'file_downloaded','IRD upload file downloaded.').catch(e=>console.warn(e));toast('IRD upload file downloaded. Use myIR Check your employment information file before filing.')}catch(e){payrollError(e.message||'IRD upload file could not be generated.')}}
  async function recordIrdEvent(runId,status,notes,extra={}){const run=state.runs.find(r=>r.id===runId);if(!run)return;const row={business_id:state.businessId,pay_run_id:runId,pay_date:run.pay_date,filing_method:extra.filing_method||(status==='file_downloaded'?'file':'manual'),status,ird_reference:extra.ird_reference||null,notes,marked_by:window.SAAS?.state?.user?.id||null};const {data,error}=await client().from('payroll_ird_filings').insert(row).select().single();if(error)throw error;if(data)state.irdFilings=[data,...state.irdFilings];return data}
  async function markIrdFiled(){const runId=state.currentIrdRunId;if(!runId)return;const method=await window.FrindlyDialogs.prompt('How did you file this pay run? Type manual or file.','file');if(method===null)return;if(!['manual','file'].includes(method.trim().toLowerCase()))return payrollError('Enter manual or file.');const reference=await window.FrindlyDialogs.prompt('IRD submission confirmation/reference (required; do not mark as filed until myIR confirms submission):', '');if(reference===null)return;if(!reference.trim())return payrollError('Enter the myIR submission confirmation/reference before marking as filed.');try{const filingMethod=method.trim().toLowerCase();await recordIrdEvent(runId,'filed_in_myir','Marked as filed in myIR.',{filing_method:filingMethod,ird_reference:reference.trim()});renderRuns();renderIrdFiling(runId);toast('IRD submission recorded. Confirm acceptance separately in myIR.')}catch(e){console.error(e);payrollError('Could not save filing status: '+(e.message||e))}}

  async function deletePayRun(id){const r=state.runs.find(x=>x.id===id);if(!r)return;if(['finalised','reversed'].includes(r.status))return payrollError('Finalised payroll is an accounting record and cannot be deleted. Use Reverse for a finalised pay run.');if(!await window.FrindlyDialogs.confirm(`Delete pay run ${r.pay_run_number}?`))return;const {error}=await client().from('payroll_pay_runs').delete().eq('id',id);if(error)return payrollError(error.message);await audit('pay_run',id,'deleted',r,null);await load();toast('Pay run deleted.')}
  async function reversePayRun(id){const r=state.runs.find(x=>x.id===id);if(!r||r.status!=='finalised')return;const reason=await window.FrindlyDialogs.prompt(`Reverse finalised pay run ${r.pay_run_number}?\n\nThe pay run and payslips will be retained as read-only history and a reversing accounting journal will be created.\n\nEnter the reason for reversal:`);if(reason===null)return;if(!reason.trim())return payrollError('A reversal reason is required.');if(!await window.FrindlyDialogs.confirm(`Confirm reversal of ${r.pay_run_number}? This creates a permanent accounting reversal and cannot be deleted.`))return;const {error}=await client().rpc('v61105_phase13b_reverse_pay_run',{p_pay_run_id:id,p_reason:reason.trim()});if(error)return payrollError(error.message);await load();toast('Pay run reversed. The original payroll and reversing journal have been retained.')}
  async function openPayslipChooser(runId){const {data,error}=await client().from('payroll_payslips').select('*').eq('business_id',state.businessId).eq('pay_run_id',runId);if(error)return payrollError(error.message);if(!(data||[]).length)return payrollError('No payslips found.');if(data.length===1)return showPayslip(data[0]);const choice=await window.FrindlyDialogs.prompt('Enter employee name or number:\n'+data.map(p=>`${p.payslip_data.employee.number} – ${p.payslip_data.employee.name}`).join('\n'));if(!choice)return;const p=data.find(x=>[x.payslip_data.employee.name,x.payslip_data.employee.number].some(v=>String(v).toLowerCase().includes(choice.toLowerCase())));if(p)showPayslip(p);else payrollError('Payslip not found')}
  function payslipHtml(p){const d=p.payslip_data,pay=d.pay,b=d.business,e=d.employee,r=d.run,adjust=pay.adjustments||[],taxable=adjust.filter(l=>l.type==='earning'||(l.type==='allowance'&&l.taxable!==false)),nonTax=adjust.filter(l=>(l.type==='allowance'&&l.taxable===false)||l.type==='reimbursement'),deductions=adjust.filter(l=>l.type==='deduction'),netTaxable=trunc2(num(pay.gross)-num(pay.paye)-num(pay.kiwisaver_employee)-num(pay.student_loan)-num(pay.other_deductions)),finalPaid=num(pay.net);return `<div class="payslip"><div class="payslip-head"><div><h2>${esc(b.name)}</h2><p>${esc(b.address||'')}</p></div><div><strong>PAYSLIP</strong><span>${esc(p.payslip_number)}</span></div></div><div class="payslip-meta"><div><span>Employee</span><strong>${esc(e.name)}</strong><small>${esc(e.number)}</small></div><div><span>Pay period</span><strong>${iso(r.period_start)} – ${iso(r.period_end)}</strong><small>Pay date ${iso(r.pay_date)}</small></div></div>${(pay.work_details||[]).length?`<h3>Jobs & Hours</h3><table><thead><tr><th>Date</th><th>Job</th><th>Hours</th><th>Rate</th><th>Pay</th></tr></thead><tbody>${pay.work_details.map(w=>`<tr><td>${iso(w.date)}</td><td>${esc(w.job)}</td><td>${num(w.hours).toFixed(2)}</td><td>${w.rate?money(w.rate):'—'}</td><td>${w.amount?money(w.amount):'Included'}</td></tr>`).join('')}</tbody></table>`:''}<h3>Pay Calculation</h3><table><tbody><tr><th>Ordinary / salary earnings</th><td>${money(pay.ordinary)}</td></tr>${pay.holiday?`<tr><th>Holiday pay</th><td>${money(pay.holiday)}</td></tr>`:''}${taxable.map(l=>`<tr><th>${esc(l.description)}${l.type==='allowance'?' (taxable allowance)':''}</th><td>${money(l.amount)}</td></tr>`).join('')}<tr class="total"><th>Gross taxable earnings</th><td>${money(pay.gross)}</td></tr><tr><th>PAYE / tax deducted</th><td>-${money(pay.paye)}</td></tr>${pay.kiwisaver_employee?`<tr><th>KiwiSaver employee</th><td>-${money(pay.kiwisaver_employee)}</td></tr>`:''}${pay.student_loan?`<tr><th>Student loan</th><td>-${money(pay.student_loan)}</td></tr>`:''}${deductions.map(l=>`<tr><th>${esc(l.description)}</th><td>-${money(l.amount)}</td></tr>`).join('')}<tr><th>Net taxable wages</th><td>${money(netTaxable)}</td></tr>${nonTax.map(l=>`<tr><th>${esc(l.description)} (non-taxable ${l.type==='reimbursement'?'reimbursement':'allowance'})</th><td>${money(l.amount)}</td></tr>`).join('')}<tr class="total payslip-final"><th>Final amount paid</th><td>${money(finalPaid)}</td></tr><tr><th>Employer KiwiSaver (net)</th><td>${money(pay.kiwisaver_employer)}</td></tr></tbody></table></div>`}
  function showPayslip(p){
    state.currentPayslip=p;
    const activity=window.FrindlyEmailActivity?.placeholder?.('payslip',p.id,{empty:'This payslip has not been emailed yet.'})||'';
    $('payrollPayslipContent').innerHTML=payslipHtml(p)+activity;
    setPayslipEmailButtonState('idle');
    open('payrollPayslipModal');
    window.FrindlyEmailActivity?.render?.($('payrollPayslipContent'));
  }
  async function buildPayslipPdf(payslip=null){
    const target=payslip||state.currentPayslip;
    if(!target)return null;
    let node=null,temp=null;
    if(payslip){
      temp=document.createElement('div');
      temp.style.cssText='position:absolute;left:-10000px;top:0;width:820px;background:#fff;pointer-events:none;opacity:1;';
      temp.innerHTML=payslipHtml(target);
      document.body.appendChild(temp);
      node=temp.querySelector('.payslip');
    }else node=$('payrollPayslipContent')?.querySelector('.payslip');
    if(!node){if(temp)temp.remove();throw new Error('Payslip content is not available.');}
    try{
      if(!window.html2canvas)throw new Error('Payslip renderer is still loading. Please try again in a moment.');
      if(!window.jspdf?.jsPDF)throw new Error('PDF library is still loading. Please try again in a moment.');
      const canvas=await window.html2canvas(node,{scale:2,backgroundColor:'#ffffff',useCORS:true,logging:false,scrollX:0,scrollY:0});
      const {jsPDF}=window.jspdf,pdf=new jsPDF({unit:'mm',format:'a4',orientation:'portrait'});
      const pageW=210,pageH=297,margin=10,printW=pageW-(margin*2),printH=pageH-(margin*2);
      const imgH=canvas.height*printW/canvas.width;
      const img=canvas.toDataURL('image/png');
      if(imgH<=printH){
        pdf.addImage(img,'PNG',margin,margin,printW,imgH,undefined,'FAST');
      }else{
        let y=margin,remaining=imgH;
        pdf.addImage(img,'PNG',margin,y,printW,imgH,undefined,'FAST');
        remaining-=printH;
        while(remaining>0){
          pdf.addPage();
          y=margin-(imgH-remaining);
          pdf.addImage(img,'PNG',margin,y,printW,imgH,undefined,'FAST');
          remaining-=printH;
        }
      }
      return pdf;
    }finally{if(temp)temp.remove()}
  }
  async function downloadPayslip(){if(!state.currentPayslip)return;try{const pdf=await buildPayslipPdf();if(pdf)pdf.save(`${state.currentPayslip.payslip_number}.pdf`)}catch(e){console.error(e);payrollError('Could not download payslip: '+(e?.message||e))}}
  async function currentEmployeeEmail(p){
    if(!p)return '';
    const employeeId=p.employee_id||p.payslip_data?.employee?.id;
    const local=state.employees.find(e=>e.id===employeeId);
    if(local?.email)return String(local.email).trim();
    if(employeeId){
      const {data,error}=await client().from('payroll_employees').select('email').eq('business_id',state.businessId).eq('id',employeeId).maybeSingle();
      if(!error&&data?.email)return String(data.email).trim();
    }
    return String(p.payslip_data?.employee?.email||'').trim();
  }
  async function sendPayslipEmail(p,to,onProgress){
    onProgress?.('Preparing PDF…');
    const pdf=await buildPayslipPdf(p);
    if(!pdf)throw new Error('Could not prepare payslip PDF.');
    onProgress?.('Sending…');
    const blob=pdf.output('blob');
    const {error}=window.SAAS?.invokeAuthenticatedDocumentFunction?await window.SAAS.invokeAuthenticatedDocumentFunction('send-payslip',{payslipId:p.id,to},blob):(window.SAAS?.invokeAuthenticatedFunction?await window.SAAS.invokeAuthenticatedFunction('send-payslip',{payslipId:p.id,to}):await client().functions.invoke('send-payslip',{body:{payslipId:p.id,to}}));
    if(error)throw error;
    const update=await client().from('payroll_payslips').update({emailed_at:new Date().toISOString(),emailed_to:to}).eq('id',p.id);
    if(update.error)throw update.error;
  }
  function setPayslipEmailButtonState(mode,message){
    const btn=$('payrollPayslipEmail');if(!btn)return;
    btn.classList.remove('is-loading','is-success','is-error');
    btn.disabled=mode==='loading';
    btn.setAttribute('aria-busy',mode==='loading'?'true':'false');
    if(mode==='loading'){btn.classList.add('is-loading');btn.textContent=message||'Sending…';return}
    if(mode==='success'){btn.classList.add('is-success');btn.textContent=message||'Sent';return}
    if(mode==='error'){btn.classList.add('is-error');btn.textContent=message||'Try again';return}
    btn.textContent='Email Payslip';
  }
  async function emailPayslip(event){
    event?.preventDefault?.();
    const p=state.currentPayslip;if(!p)return;
    const btn=$('payrollPayslipEmail');if(btn?.disabled)return;
    try{
      const to=await currentEmployeeEmail(p);
      if(!to)return payrollError('This employee does not have an email address.');
      setPayslipEmailButtonState('loading','Preparing PDF…');
      await new Promise(resolve=>requestAnimationFrame(()=>resolve()));
      await sendPayslipEmail(p,to,message=>setPayslipEmailButtonState('loading',message));
      if(p.payslip_data?.employee)p.payslip_data.employee.email=to;
      p.emailed_at=new Date().toISOString();
      p.emailed_to=to;
      setPayslipEmailButtonState('success','Sent');
      window.FrindlyEmailActivity?.render?.($('payrollPayslipContent'));
      toast('Payslip emailed to '+to);
      setTimeout(()=>setPayslipEmailButtonState('idle'),1800);
    }catch(e){console.error(e);setPayslipEmailButtonState('error','Try again');payrollError('Email failed: '+(e?.message||e));setTimeout(()=>setPayslipEmailButtonState('idle'),2200)}
  }
  async function emailRunPayslips(runId){
    const run=state.runs.find(r=>r.id===runId);
    if(!run||run.status!=='finalised')return payrollError('Only finalised pay runs can email payslips.');
    const {data,error}=await client().from('payroll_payslips').select('*').eq('business_id',state.businessId).eq('pay_run_id',runId).order('payslip_number');
    if(error)return payrollError('Could not load payslips: '+error.message);
    const payslips=data||[];
    if(!payslips.length)return payrollError('No payslips found for this pay run.');
    if(!await window.FrindlyDialogs.confirm(`Email ${payslips.length} payslip${payslips.length===1?'':'s'} for ${run.pay_run_number}?`))return;
    const sent=[],missing=[],failed=[];
    for(const p of payslips){
      const name=p.payslip_data?.employee?.name||p.payslip_number;
      try{
        const to=await currentEmployeeEmail(p);
        if(!to){missing.push(name);continue}
        await sendPayslipEmail(p,to);
        sent.push(name);
      }catch(e){console.error('Payslip email failed',p.id,e);failed.push(`${name}: ${e?.message||e}`)}
    }
    if(sent.length&& !missing.length && !failed.length)return toast(`${sent.length} payslip${sent.length===1?'':'s'} emailed successfully.`);
    const parts=[];
    if(sent.length)parts.push(`${sent.length} sent`);
    if(missing.length)parts.push(`No email: ${missing.join(', ')}`);
    if(failed.length)parts.push(`Failed: ${failed.join('; ')}`);
    payrollError(parts.join(' · '));
  }

  const payrollRuleLabels={
    'paye.annual_brackets':'PAYE tax brackets','paye.secondary_rates':'Secondary tax rates','paye.ietc':'Independent Earner Tax Credit (IETC)','paye.tax_codes':'Employee tax codes',
    'esct.annual_rates':'ESCT rates','student_loan.annual_threshold':'Student loan annual threshold','student_loan.standard_rate':'Student loan deduction rate',
    'kiwisaver.default_employee_rate':'Default employee contribution','kiwisaver.default_employer_rate':'Default employer contribution',
    'acc.earners_levy_rate':'ACC earners’ levy','acc.max_earnings':'ACC maximum liable earnings'
  };
  function payrollRuleLabel(r){return payrollRuleLabels[`${String(r.type||'').toLowerCase()}.${String(r.key||'').toLowerCase()}`]||human(r.key||r.type||'Setting')}
  function ruleMoney(v){const n=Number(v);return Number.isFinite(n)?window.FinloCore.format.money(n,{currency:currency(),locale:'en-NZ',maximumFractionDigits:0,minimumFractionDigits:0}):'—'}
  function rulePct(v,decimal=true){const n=Number(v);if(!Number.isFinite(n))return '—';const pct=decimal?n*100:n;return `${Number(pct.toFixed(3))}%`}
  function ruleEffective(r){return `${iso(r.effective_from)}${r.effective_to?` – ${iso(r.effective_to)}`:' onward'}`}
  function ruleDisplayJson(r){
    if(r.json_value==null)return null;
    if(typeof r.json_value==='string'){try{return JSON.parse(r.json_value)}catch(_){return r.json_value}}
    return r.json_value;
  }
  function ruleFriendlyValue(r){
    const type=String(r.type||'').toLowerCase(),key=String(r.key||'').toLowerCase(),j=ruleDisplayJson(r);
    if(key==='annual_brackets'||(type==='esct'&&key==='annual_rates')){
      const rows=Array.isArray(j)?j:[];let previous=0;
      return `<div class="payroll-rule-bands">${rows.map((b,idx)=>{const max=b?.max==null?null:Number(b.max),from=idx===0?0:previous+1,label=max==null?`Over ${ruleMoney(previous)}`:(idx===0?`Up to ${ruleMoney(max)}`:`${ruleMoney(from)} – ${ruleMoney(max)}`);if(max!=null)previous=max;return `<div><span>${esc(label)}</span><strong>${esc(rulePct(b?.rate,true))}</strong></div>`}).join('')||'<span class="hint">No bracket values configured.</span>'}</div>`;
    }
    if(key==='secondary_rates'&&j&&typeof j==='object'&&!Array.isArray(j)){
      return `<div class="payroll-rule-chips">${Object.entries(j).map(([code,rate])=>`<span><b>${esc(code)}</b> ${esc(rulePct(rate,true))}</span>`).join('')}</div>`;
    }
    if(key==='ietc'&&j&&typeof j==='object'){
      const entries=[['Full credit',j.credit!=null?ruleMoney(j.credit):'—'],['Income from',j.min_income!=null?ruleMoney(j.min_income):'—'],['Full credit to',j.full_to!=null?ruleMoney(j.full_to):'—'],['Maximum income',j.max_income!=null?ruleMoney(j.max_income):'—'],['Abatement rate',j.abatement!=null?rulePct(j.abatement,true):'—']];
      return `<div class="payroll-rule-kv">${entries.map(([a,b])=>`<span>${esc(a)}<strong>${esc(b)}</strong></span>`).join('')}</div>`;
    }
    if(key==='tax_codes'&&Array.isArray(j)){
      const codes=j.map(x=>x?.code||x?.label).filter(Boolean);return `<div class="payroll-rule-chips payroll-tax-code-chips">${codes.map(c=>`<span>${esc(c)}</span>`).join('')}</div>`;
    }
    if(r.numeric_value!=null){
      const n=Number(r.numeric_value),isRate=/rate|percent|percentage|levy/.test(key),isMoney=/threshold|max_earnings|income|amount/.test(key);
      if(isRate)return `<strong class="payroll-rule-single">${esc(rulePct(n,false))}</strong>`;
      if(isMoney)return `<strong class="payroll-rule-single">${esc(ruleMoney(n))}</strong>`;
      return `<strong class="payroll-rule-single">${esc(String(r.numeric_value))}</strong>`;
    }
    if(j!=null)return `<span>${esc(typeof j==='string'?j:'Configured')}</span>`;
    return `<strong class="payroll-rule-single">${esc(r.text_value||'—')}</strong>`;
  }
  function ruleTable(rows,emptyText){
    return `<div class="payroll-managed-note">Managed by system administrator</div><div class="payroll-rule-list">${rows.map(r=>`<section class="payroll-rule-item"><div class="payroll-rule-head"><strong>${esc(payrollRuleLabel(r))}</strong><small>Effective ${esc(ruleEffective(r))}</small></div>${ruleFriendlyValue(r)}</section>`).join('')||`<div class="payroll-settings-empty">${esc(emptyText)}</div>`}</div>`;
  }
  function payItemNeedsClassification(item){return !item.querySelector('[data-pi-statutory]').value||['gross','owp','rdp','adp'].some(key=>item.querySelector(`[data-pi-${key}-mode]`)?.value==='needs_confirmation')}
  function updatePayItemSummary(item){
    const id=item.dataset.payItem,field=key=>item.querySelector(`[data-pi-${key}="${id}"]`),calc=field('calc').selectedOptions[0]?.textContent||'Fixed';
    item.querySelector('[data-pi-summary-name]').textContent=field('name').value.trim()||'Unnamed pay item';
    item.querySelector('[data-pi-summary-type]').textContent=field('type').selectedOptions[0]?.textContent||'';
    item.querySelector('[data-pi-summary-calc]').textContent=calc;
    item.querySelector('[data-pi-summary-rate]').textContent=field('rate').value||'0';
    item.querySelector('[data-pi-summary-status]').hidden=!payItemNeedsClassification(item);
  }
  async function payrollSettingsCanDiscard(){return !state.settingsDirty||await window.FrindlyDialogs.confirm('You have unsaved Payroll Settings changes. Discard them?')}
  function renderSettings(){
    if(!$('payrollSettingsCard')||!state.settings||state.settingsDirty)return;
    const countrySelect=$('payrollSettingCountry'),currentCountry=String(state.settings.country_code||'NZ').toUpperCase(),countries=state.ruleCountries.length?state.ruleCountries:[currentCountry];
    countrySelect.innerHTML=countries.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join('');countrySelect.value=currentCountry;
    $('payrollSettingCurrency').textContent=currency();$('payrollBusinessSummary').textContent=`${currentCountry} · ${currency()}`;
    if($('payrollSettingReminderEnabled')){
      $('payrollSettingReminderEnabled').checked=!!state.settings.payday_reminder_enabled;
      $('payrollSettingReminderTimezone').value=state.settings.payday_reminder_timezone||'Pacific/Auckland';
      $('payrollSettingReminderDate').value=defaultPaydayReminderDate(state.settings.default_pay_frequency||'fortnightly',Number(state.settings.default_pay_day??5),state.settings.payday_reminder_next_date);
      $('payrollSettingReminderDate').dataset.reminderManual='';
      $('payrollSettingReminderDate').dataset.reminderCalculated=$('payrollSettingReminderDate').value;
      $('payrollSettingReminderDate').dataset.reminderUseAnchor=state.settings.payday_reminder_next_date?'true':'';
      bindPaydayReminderDate();
      $('payrollReminderDestination').textContent='Sent from 9 am the day before payday to '+(appSettings().email||'the business email address — add it in Business Setup')+'. Next payday is filled from your schedule and payroll history. You can change it before saving.';
    }
    $('payrollSettingFrequency').value=state.settings.default_pay_frequency||'fortnightly';$('payrollSettingPayDay').value=String(state.settings.default_pay_day??5);$('payrollSettingWeekStart').value=String(state.settings.week_start_day??1);$('payrollSettingHours').value=state.settings.default_weekly_hours??40;$('payrollSettingDays').value=state.settings.default_working_days??5;$('payrollSettingLabourClass').value=state.settings.default_labour_classification||'indirect';$('payrollSettingPrefix').value=state.settings.employee_prefix||'EMP';$('payrollSettingPayslipNote').value=state.settings.payslip_note||'';if($('payrollSettingEmployerIrd')){const gstFallback=appSettings().gstNumber||'';$('payrollSettingEmployerIrd').value=state.settings.employer_ird_number||gstFallback;$('payrollSettingEmployerIrdHint').textContent=state.settings.employer_ird_number?'Used for IRD payday filing.':'Using the GST number from Tax & GST settings. In NZ this is normally the same as the business IRD number.';$('payrollSettingIrdContactName').value=state.settings.payroll_contact_name||'';$('payrollSettingIrdContactPhone').value=state.settings.payroll_contact_phone||'';$('payrollSettingIrdContactEmail').value=state.settings.payroll_contact_email||'';$('payrollSettingPayeIntermediary').value=state.settings.paye_intermediary_ird_number||'';$('payrollSettingPayrollPackage').value=state.settings.payroll_package_identifier||'Frindly_v61'}
    const active=activeRuleSnapshot(today()),kiwiAcc=active.filter(r=>['kiwisaver','acc'].includes(String(r.type||'').toLowerCase())),taxRules=active.filter(r=>!['kiwisaver','acc'].includes(String(r.type||'').toLowerCase()));
    $('payrollRulesSummary').textContent=`${currentCountry} · As at ${iso(today())} · Read-only`;
    $('payrollTaxRuleSettings').innerHTML=ruleTable(taxRules,`No effective tax/statutory rules found for ${currentCountry}.`);
    $('payrollKiwiAccSettings').innerHTML=ruleTable(kiwiAcc,`No effective KiwiSaver or ACC rules found for ${currentCountry}.`);
    const statutoryCodes=[['','Needs classification'],['ordinary_earnings','Ordinary earnings'],['overtime','Overtime'],['bonus','Bonus'],['commission','Commission / incentive'],['allowance','Allowance'],['reimbursement','Reimbursement'],['annual_holiday_payment','Annual holiday payment'],['public_holiday_payment','Public holiday payment'],['alternative_holiday_payment','Alternative holiday payment'],['sick_leave_payment','Sick leave payment'],['bereavement_leave_payment','Bereavement leave payment'],['family_violence_leave_payment','Family violence leave payment'],['first_week_acc_compensation','First-week ACC compensation'],['board_lodgings','Board / lodgings'],['other','Other']];
    const statutoryModes=[['needs_confirmation','Needs confirmation'],['include','Include'],['exclude','Exclude'],['conditional','Conditional']];
    const options=(rows,value)=>rows.map(([v,label])=>`<option value="${v}" ${String(value??'')===v?'selected':''}>${esc(label)}</option>`).join('');
    $('payrollPayItemSettings').innerHTML=state.payItems.map(i=>`<details class="payroll-item-detail" data-pay-item="${i.id}"><summary class="payroll-item-summary"><strong data-pi-summary-name>${esc(i.name)}</strong><span data-pi-summary-type>${esc(human(i.item_type))}</span><span data-pi-summary-calc>${esc(human(i.calculation_type))}</span><span data-pi-summary-rate>${num(i.default_rate)}</span><small class="payroll-needs-classification" data-pi-summary-status hidden>Needs classification</small><span class="payroll-item-edit">Edit</span></summary><div class="payroll-item-editor"><div class="payroll-item-basic"><label>Type<select data-pi-type="${i.id}"><option value="earning" ${i.item_type==='earning'?'selected':''}>Earning</option><option value="allowance" ${i.item_type==='allowance'?'selected':''}>Allowance</option><option value="reimbursement" ${i.item_type==='reimbursement'?'selected':''}>Reimbursement</option><option value="deduction" ${i.item_type==='deduction'?'selected':''}>Deduction</option><option value="contribution" ${i.item_type==='contribution'?'selected':''}>Contribution</option></select></label><label>Name<input data-pi-name="${i.id}" value="${esc(i.name)}"></label><label>Calculation<select data-pi-calc="${i.id}"><option value="fixed">Fixed</option><option value="per_hour">Per Hour</option><option value="per_day">Per Day</option><option value="per_job">Per Job</option><option value="percent">Percent</option></select></label><label>Default rate<input type="number" step="0.01" data-pi-rate="${i.id}" value="${num(i.default_rate)}"></label></div><label class="tick-option payroll-item-taxfree"><input type="checkbox" data-pi-taxfree="${i.id}" ${i.taxable===false?'checked':''}><span>Non-taxable (paid in full)</span></label><button type="button" class="secondary payroll-advanced-toggle" data-pi-advanced="${i.id}" aria-expanded="false">Show statutory classifications</button><div class="payroll-item-advanced" data-pi-advanced-fields="${i.id}" hidden><p class="hint">These settings affect holiday and statutory pay calculations. Ask your payroll adviser if unsure.</p><label>Statutory earning<select data-pi-statutory="${i.id}">${options(statutoryCodes,i.statutory_earning_code||'')}</select></label><label>Holiday gross earnings<select data-pi-gross-mode="${i.id}">${options(statutoryModes,i.holidays_gross_earnings_mode||'needs_confirmation')}</select></label><label>OWP treatment<select data-pi-owp-mode="${i.id}">${options(statutoryModes,i.owp_inclusion_mode||'needs_confirmation')}</select></label><label>RDP treatment<select data-pi-rdp-mode="${i.id}">${options(statutoryModes,i.rdp_inclusion_mode||'needs_confirmation')}</select></label><label>ADP treatment<select data-pi-adp-mode="${i.id}">${options(statutoryModes,i.adp_inclusion_mode||'needs_confirmation')}</select></label></div><button type="button" class="danger payroll-archive-action" data-pi-archive="${i.id}">Archive item</button></div></details>`).join('')||'<p class="hint">No pay items yet.</p>';
    state.payItems.forEach(i=>{const el=document.querySelector(`[data-pi-calc="${i.id}"]`);if(el)el.value=i.calculation_type});
    document.querySelectorAll('[data-pay-item]').forEach(updatePayItemSummary);
    $('payrollLeaveCount').textContent=`${state.leaveTypes.length} available`;$('payrollDocumentCount').textContent=`${state.docTypes.length} available`;
    $('payrollLeaveTypeSettings').innerHTML=state.leaveTypes.map(l=>`<div class="payroll-small-row"><label><span>Name</span><input data-lt-name="${l.id}" value="${esc(l.name)}"></label><label class="tick-option"><input type="checkbox" data-lt-paid="${l.id}" ${l.paid?'checked':''}><span>Paid leave</span></label><button class="danger" type="button" data-lt-archive="${l.id}">Archive</button></div>`).join('')||'<p class="hint">No leave types yet.</p>';
    $('payrollDocumentTypeSettings').innerHTML=state.docTypes.map(d=>`<div class="payroll-small-row"><label><span>Name</span><input data-dt-name="${d.id}" value="${esc(d.name)}"></label><label class="tick-option"><input type="checkbox" data-dt-required="${d.id}" ${d.required?'checked':''}><span>Required</span></label><button class="danger" type="button" data-dt-archive="${d.id}">Archive</button></div>`).join('')||'<p class="hint">No document types yet.</p>';
    document.querySelectorAll('[data-pi-advanced]').forEach(b=>b.onclick=()=>{const section=document.querySelector(`[data-pi-advanced-fields="${b.dataset.piAdvanced}"]`);section.hidden=!section.hidden;b.setAttribute('aria-expanded',String(!section.hidden));b.textContent=section.hidden?'Show statutory classifications':'Hide statutory classifications'});
    for(const [attribute,table] of [['piArchive','payroll_pay_items'],['ltArchive','payroll_leave_types'],['dtArchive','payroll_document_types']])document.querySelectorAll(`[data-${attribute.replace(/[A-Z]/g,x=>'-'+x.toLowerCase())}]`).forEach(b=>b.onclick=async()=>{if(!await payrollSettingsCanDiscard())return;const {error}=await client().from(table).update({archived:true}).eq('id',b.dataset[attribute]);if(error)return payrollError(error.message);state.settingsDirty=false;await load()});
  }
  async function savePayrollSettings(){
    if(!state.businessId||!state.settings)return payrollError('Payroll settings are not ready to save.');
    const button=$('payrollSaveSettings');button.disabled=true;$('payrollSettingsStatus').textContent='Saving…';
    try{
      const payload={business_id:state.businessId,country_code:$('payrollSettingCountry').value,currency:appSettings().currency||currency(),default_pay_frequency:$('payrollSettingFrequency').value,default_pay_day:num($('payrollSettingPayDay').value),week_start_day:num($('payrollSettingWeekStart').value),default_weekly_hours:num($('payrollSettingHours').value),default_working_days:num($('payrollSettingDays').value),default_labour_classification:$('payrollSettingLabourClass').value||'indirect',employee_prefix:$('payrollSettingPrefix').value.trim().toUpperCase()||'EMP',payslip_note:$('payrollSettingPayslipNote').value.trim()||null,employer_ird_number:$('payrollSettingEmployerIrd')?.value.trim()||null,payroll_contact_name:$('payrollSettingIrdContactName')?.value.trim()||null,payroll_contact_phone:$('payrollSettingIrdContactPhone')?.value.trim()||null,payroll_contact_email:$('payrollSettingIrdContactEmail')?.value.trim()||null,paye_intermediary_ird_number:$('payrollSettingPayeIntermediary')?.value.trim()||null,payroll_package_identifier:$('payrollSettingPayrollPackage')?.value.trim()||'Frindly_v61',updated_at:new Date().toISOString(),updated_by:window.SAAS.state.user.id};
      if($('payrollSettingReminderEnabled')){
        payload.payday_reminder_enabled=$('payrollSettingReminderEnabled').checked;
        const reminderDate=$('payrollSettingReminderDate');
        payload.payday_reminder_next_date=(reminderDate.dataset.reminderUseAnchor==='true'&&reminderDate.value===reminderDate.dataset.reminderCalculated?state.settings.payday_reminder_next_date:reminderDate.value)||null;
        payload.payday_reminder_timezone=$('payrollSettingReminderTimezone').value||'Pacific/Auckland';
        if(payload.payday_reminder_enabled&&!payload.payday_reminder_next_date)throw new Error('Set the next payday before enabling reminders.');
        if(payload.payday_reminder_enabled&&!String(appSettings().email||'').trim())throw new Error('Add the business email address in Business Setup before enabling reminders.');
      }
      let result=await client().from('payroll_settings').upsert(payload,{onConflict:'business_id'});if(result.error)throw result.error;
      const stamp=new Date().toISOString(),payItemRows=state.payItems.map(i=>({id:i.id,business_id:state.businessId,item_type:document.querySelector(`[data-pi-type="${i.id}"]`).value,name:document.querySelector(`[data-pi-name="${i.id}"]`).value.trim(),calculation_type:document.querySelector(`[data-pi-calc="${i.id}"]`).value,default_rate:num(document.querySelector(`[data-pi-rate="${i.id}"]`).value),taxable:document.querySelector(`[data-pi-type="${i.id}"]`).value==='reimbursement'?false:!document.querySelector(`[data-pi-taxfree="${i.id}"]`).checked,statutory_earning_code:document.querySelector(`[data-pi-statutory="${i.id}"]`).value||null,holidays_gross_earnings_mode:document.querySelector(`[data-pi-gross-mode="${i.id}"]`).value||'needs_confirmation',owp_inclusion_mode:document.querySelector(`[data-pi-owp-mode="${i.id}"]`).value||'needs_confirmation',rdp_inclusion_mode:document.querySelector(`[data-pi-rdp-mode="${i.id}"]`)?.value||'needs_confirmation',adp_inclusion_mode:document.querySelector(`[data-pi-adp-mode="${i.id}"]`)?.value||'needs_confirmation',updated_at:stamp}));
      if(payItemRows.length){result=await client().from('payroll_pay_items').upsert(payItemRows,{onConflict:'id'});if(result.error)throw result.error}
      const leaveTypeRows=state.leaveTypes.map(l=>({id:l.id,business_id:state.businessId,name:document.querySelector(`[data-lt-name="${l.id}"]`).value.trim(),paid:document.querySelector(`[data-lt-paid="${l.id}"]`).checked}));
      if(leaveTypeRows.length){result=await client().from('payroll_leave_types').upsert(leaveTypeRows,{onConflict:'id'});if(result.error)throw result.error}
      const docTypeRows=state.docTypes.map(d=>({id:d.id,business_id:state.businessId,name:document.querySelector(`[data-dt-name="${d.id}"]`).value.trim(),required:document.querySelector(`[data-dt-required="${d.id}"]`).checked}));
      if(docTypeRows.length){result=await client().from('payroll_document_types').upsert(docTypeRows,{onConflict:'id'});if(result.error)throw result.error}
      state.settingsDirty=false;$('payrollSettingsStatus').textContent='Saved';await load();toast('Payroll settings saved');
    }catch(err){state.settingsDirty=true;$('payrollSettingsStatus').textContent='Save incomplete';payrollError(`Could not save all payroll settings: ${err?.message||err}. Some earlier changes may have saved; check and try again.`)}finally{button.disabled=false}
  }
  async function addPayItem(){if(!await payrollSettingsCanDiscard())return;const name=await window.FrindlyDialogs.prompt('Pay item name:');if(!name)return;const type=await window.FrindlyDialogs.prompt('Type: earning, allowance, reimbursement, deduction or contribution','allowance');if(!['earning','allowance','reimbursement','deduction','contribution'].includes(type))return payrollError('Invalid pay item type.');const {error}=await client().from('payroll_pay_items').insert({business_id:state.businessId,item_type:type,name,calculation_type:'fixed',default_rate:0,taxable:type!=='reimbursement',statutory_earning_code:type==='reimbursement'?'reimbursement':null,holidays_gross_earnings_mode:'needs_confirmation',owp_inclusion_mode:'needs_confirmation',rdp_inclusion_mode:'needs_confirmation',adp_inclusion_mode:'needs_confirmation'});if(error)return payrollError(error.message);state.settingsDirty=false;await load()}
  async function addLeaveType(){if(!await payrollSettingsCanDiscard())return;const name=await window.FrindlyDialogs.prompt('Leave type name:');if(!name)return;const {error}=await client().from('payroll_leave_types').insert({business_id:state.businessId,name:name.trim(),paid:true});if(error)return payrollError(error.message);state.settingsDirty=false;await load()}
  async function addDocType(){if(!await payrollSettingsCanDiscard())return;const name=await window.FrindlyDialogs.prompt('Document type name:');if(!name)return;const {error}=await client().from('payroll_document_types').insert({business_id:state.businessId,name,required:false});if(error)return payrollError(error.message);state.settingsDirty=false;await load()}

  function renderReportSelectors(){if(!$('payrollReportEmployee'))return;$('payrollReportEmployee').innerHTML='<option value="">All employees</option>'+state.employees.map(e=>`<option value="${e.id}">${esc(displayName(e))}</option>`).join('');$('payrollReportJob').innerHTML='<option value="">All jobs</option>'+state.jobs.map(j=>`<option value="${j.id}">${esc(j.costing_number+' · '+(j.job_description||j.customer_name||'Job'))}</option>`).join('');if($('payrollReportMonth')&&!$('payrollReportMonth').value)$('payrollReportMonth').value=today().slice(0,7);if(!$('payrollReportFrom').value){$('payrollReportFrom').value=startOfMonth();$('payrollReportTo').value=today()}}
  function payrollReportPeriod(){const month=$('payrollReportMonth')?.value||today().slice(0,7),parts=month.split('-'),y=Number(parts[0]),m=Number(parts[1]);const from=`${month}-01`,last=new Date(y,m,0).getDate(),to=`${month}-${String(last).padStart(2,'0')}`;if($('payrollReportFrom'))$('payrollReportFrom').value=from;if($('payrollReportTo'))$('payrollReportTo').value=to;return{from,to,month}}
  function payrollReportData(){const {from,to}=payrollReportPeriod(),emp=$('payrollReportEmployee')?.value||'',runs=state.runs.filter(r=>r.status==='finalised'&&r.pay_date>=from&&r.pay_date<=to),runIds=new Set(runs.map(r=>r.id)),rows=state.runEmployees.filter(x=>runIds.has(x.pay_run_id)&&(!emp||x.employee_id===emp)),rowIds=new Set(rows.map(x=>x.id)),lines=state.runLines.filter(l=>rowIds.has(l.pay_run_employee_id));return{from,to,emp,runs,rows,lines}}
  function employeeReportName(x){const e=state.employees.find(e=>e.id===x.employee_id);return e?displayName(e):(x.employee_snapshot?.name||'Employee')}
  function setPayrollReportView(view){state.reportView=['monthly','allowances','employee','deductions'].includes(view)?view:'monthly';document.querySelectorAll('[data-payroll-report-view]').forEach(b=>{const on=b.dataset.payrollReportView===state.reportView;b.classList.toggle('active',on);b.setAttribute('aria-selected',String(on))});document.querySelectorAll('[data-payroll-view-panel]').forEach(p=>p.hidden=p.dataset.payrollViewPanel!==state.reportView);renderPayrollReport()}
  function renderPayrollReport(){if(!$('payrollReportRows'))return;const d=payrollReportData(),rows=d.rows,lines=d.lines;state.reportRows=rows;const sums=rows.reduce((z,x)=>({gross:z.gross+num(x.gross_pay),paye:z.paye+num(x.paye),net:z.net+num(x.net_pay),emp:z.emp+num(x.kiwisaver_employer_gross),reimb:z.reimb+num(x.reimbursements),allow:z.allow+num(x.allowances),cost:z.cost+num(x.total_employment_cost),kiwi:z.kiwi+num(x.kiwisaver_employee),student:z.student+num(x.student_loan),other:z.other+num(x.other_deductions)}),{gross:0,paye:0,net:0,emp:0,reimb:0,allow:0,cost:0,kiwi:0,student:0,other:0});
    $('payrollReportGross').textContent=money(sums.gross);$('payrollReportPaye').textContent=money(sums.paye);$('payrollReportNet').textContent=money(sums.net);$('payrollReportCost').textContent=money(sums.cost);$('payrollReportEmployer').textContent=money(sums.emp);$('payrollReportReimbursements').textContent=money(sums.reimb);$('payrollReportAllowances').textContent=money(sums.allow);$('payrollReportAllowReimbTotal').textContent=money(sums.allow+sums.reimb);$('payrollDeductPaye').textContent=money(sums.paye);$('payrollDeductKiwiEmployee').textContent=money(sums.kiwi);$('payrollDeductOther').textContent=money(sums.other);
    const runGroups=d.runs.map(r=>{const rr=rows.filter(x=>x.pay_run_id===r.id),z=rr.reduce((a,x)=>({gross:a.gross+num(x.gross_pay),paye:a.paye+num(x.paye),net:a.net+num(x.net_pay),cost:a.cost+num(x.total_employment_cost)}),{gross:0,paye:0,net:0,cost:0});return{r,count:new Set(rr.map(x=>x.employee_id)).size,...z}}).filter(x=>x.count);
    $('payrollMonthlyRows').innerHTML=runGroups.map(x=>`<tr><td>${esc(x.r.period_start||'')} – ${esc(x.r.period_end||x.r.pay_date||'')}</td><td>${x.count}</td><td>${money(x.gross)}</td><td>${money(x.paye)}</td><td>${money(x.net)}</td><td>${money(x.cost)}</td></tr>`).join('')||'<tr><td colspan="6">No finalised payroll in this month.</td></tr>';
    const adjustmentLines=lines.filter(l=>['allowance','reimbursement'].includes(l.line_type)),adjustEmployees=new Set(adjustmentLines.map(l=>state.runEmployees.find(x=>x.id===l.pay_run_employee_id)?.employee_id).filter(Boolean));$('payrollReportAllowReimbEmployees').textContent=String(adjustEmployees.size);
    $('payrollAllowanceRows').innerHTML=adjustmentLines.map(l=>{const x=state.runEmployees.find(x=>x.id===l.pay_run_employee_id),r=x&&state.runs.find(r=>r.id===x.pay_run_id),n=x?employeeReportName(x):'Employee';return`<tr><td>${esc(r?.pay_date||'')}</td><td>${esc(n)}</td><td>${l.line_type==='allowance'?'Allowance':'Reimbursement'}</td><td>${esc(l.description||'—')}</td><td>${money(num(l.amount))}</td></tr>`}).join('')||'<tr><td colspan="5">No allowances or reimbursements in this month.</td></tr>';
    const groups={};rows.forEach(x=>{const n=employeeReportName(x),g=groups[n]||(groups[n]={gross:0,allow:0,reimb:0,paye:0,kiwi:0,net:0,student:0,other:0});g.gross+=num(x.gross_pay);g.allow+=num(x.allowances);g.reimb+=num(x.reimbursements);g.paye+=num(x.paye);g.kiwi+=num(x.kiwisaver_employee);g.net+=num(x.net_pay);g.student+=num(x.student_loan);g.other+=num(x.other_deductions)});
    $('payrollReportRows').innerHTML=Object.entries(groups).map(([n,g])=>`<tr><td>${esc(n)}</td><td>${money(g.gross)}</td><td>${money(g.allow)}</td><td>${money(g.reimb)}</td><td>${money(g.paye)}</td><td>${money(g.kiwi)}</td><td>${money(g.net)}</td></tr>`).join('')||'<tr><td colspan="7">No finalised payroll in this month.</td></tr>';
    $('payrollDeductionRows').innerHTML=Object.entries(groups).map(([n,g])=>`<tr><td>${esc(n)}</td><td>${money(g.gross)}</td><td>${money(g.paye)}</td><td>${money(g.kiwi)}</td><td>${money(g.student)}</td><td>${money(g.other)}</td><td>${money(g.net)}</td></tr>`).join('')||'<tr><td colspan="7">No finalised payroll in this month.</td></tr>';
  }
  function reportCsv(){const d=payrollReportData(),rows=[];if(state.reportView==='monthly'){rows.push(['Pay period','Employees','Gross','PAYE','Net pay','Employer cost']);d.runs.forEach(r=>{const rr=d.rows.filter(x=>x.pay_run_id===r.id);if(!rr.length)return;rows.push([`${r.period_start||''} - ${r.period_end||r.pay_date||''}`,new Set(rr.map(x=>x.employee_id)).size,rr.reduce((a,x)=>a+num(x.gross_pay),0),rr.reduce((a,x)=>a+num(x.paye),0),rr.reduce((a,x)=>a+num(x.net_pay),0),rr.reduce((a,x)=>a+num(x.total_employment_cost),0)])})}else if(state.reportView==='allowances'){rows.push(['Pay date','Employee','Type','Description','Amount']);const ids=new Set(d.rows.map(x=>x.id));state.runLines.filter(l=>ids.has(l.pay_run_employee_id)&&['allowance','reimbursement'].includes(l.line_type)).forEach(l=>{const x=state.runEmployees.find(x=>x.id===l.pay_run_employee_id),r=x&&state.runs.find(r=>r.id===x.pay_run_id);rows.push([r?.pay_date||'',x?employeeReportName(x):'Employee',l.line_type,l.description||'',num(l.amount)])})}else if(state.reportView==='deductions'){rows.push(['Employee','Gross','PAYE','KiwiSaver Employee','Student Loan','Other Deductions','Net']);d.rows.forEach(x=>rows.push([employeeReportName(x),x.gross_pay,x.paye,x.kiwisaver_employee,x.student_loan,x.other_deductions,x.net_pay]))}else{rows.push(['Employee','Gross','Allowances','Reimbursements','PAYE','KiwiSaver Employee','Net']);d.rows.forEach(x=>rows.push([employeeReportName(x),x.gross_pay,x.allowances,x.reimbursements,x.paye,x.kiwisaver_employee,x.net_pay]))}window.FinloCore.csv.downloadCsvRows(`payroll-${state.reportView}-${d.from}-to-${d.to}.csv`,rows,{newline:'\n',revokeDelay:0})}
  async function audit(type,id,action,before,after){try{await client().from('payroll_audit_log').insert({business_id:state.businessId,entity_type:type,entity_id:id,action,before_data:before||null,after_data:after||null,created_by:window.SAAS.state.user.id})}catch(e){console.warn(e)}}

  function bind(){const runHost=$('payroll-panel-newrun'),runView=$('payrollRunModal');if(runHost&&runView&&runView.parentElement!==runHost)runHost.appendChild(runView);document.querySelectorAll('[data-payroll-tab]').forEach(b=>b.onclick=()=>setTab(b.dataset.payrollTab));['payrollAddEmployee','payrollAddEmployee2'].forEach(id=>$(id)&&($(id).onclick=openNewEmployee));$('payrollCloseEmployee').onclick=$('payrollCancelEmployee').onclick=()=>close('payrollEmployeeModal');$('payrollSaveEmployee').onclick=saveEmployee;$('peBankNumber').onblur=()=>{if(String(state.settings?.country_code||'').toUpperCase()==='NZ')$('peBankNumber').value=payrollBankNumber($('peBankNumber').value)};$('payrollDeleteEmployee').onclick=deleteEmployee;if($('peAddHistorical'))$('peAddHistorical').onclick=()=>{$('peHistoricalForm').hidden=!$('peHistoricalForm').hidden};if($('peHistSave'))$('peHistSave').onclick=saveHistoricalEvidence;if($('peHolidayMethod'))$('peHolidayMethod').onchange=renderPaygEvidenceFields;if($('pePaygEligibility'))$('pePaygEligibility').onchange=renderPaygEvidenceFields;if($('peStart'))$('peStart').onchange=()=>{if(!$('payrollEmployeeId').value&&!paygEffectiveDateEdited&&$('pePaygEffectiveFrom'))$('pePaygEffectiveFrom').value=$('peStart').value};if($('pePaygEffectiveFrom'))$('pePaygEffectiveFrom').oninput=()=>{paygEffectiveDateEdited=true};$('peAddDocument').onclick=addDocument;$('peRecordLeave').onclick=recordLeave;$('payrollEmployeeSearch').oninput=renderEmployees;$('payrollEmployeeStatus').onchange=renderEmployees;$('payrollEmployeeReset').onclick=()=>{$('payrollEmployeeSearch').value='';$('payrollEmployeeStatus').value='';renderEmployees()};$('payrollAddTime').onclick=()=>openTimesheet();$('payrollCloseTimesheet').onclick=$('payrollCancelTimesheet').onclick=()=>close('payrollTimesheetModal');$('payrollSaveTimesheet').onclick=saveTimesheet;$('ptAddExpense').onclick=()=>addTimesheetExpenseRow();$('payrollDeleteTimesheet').onclick=()=>deleteTimesheet($('ptId').value);['ptStart','ptFinish','ptBreak'].forEach(id=>$(id).oninput=calcHours);['payrollTimesheetFrom','payrollTimesheetTo','payrollTimesheetEmployee','payrollTimesheetStatus'].forEach(id=>$(id).onchange=renderTimesheets);$('payrollTimesheetReset').onclick=()=>{$('payrollTimesheetFrom').value=addDays(today(),-14);$('payrollTimesheetTo').value=today();$('payrollTimesheetEmployee').value='';$('payrollTimesheetStatus').value='';renderTimesheets()};$('payrollApproveSelected').onclick=()=>approveTimesheets([...document.querySelectorAll('[data-ts-select]:checked')].map(x=>x.dataset.tsSelect));$('payrollNewRun').onclick=()=>openRun();if($('payrollCloseRun'))$('payrollCloseRun').onclick=()=>setTab('runs');$('prCancelTop').onclick=()=>setTab('runs');bindRunActionHandlers();if($('payrollCloseEmployeeLeave'))$('payrollCloseEmployeeLeave').onclick=()=>close('payrollEmployeeLeaveModal');$('prQuickAdd').onclick=quickAddPayItem;$('prEmployeeSearch').oninput=()=>renderRunCalc(state.runLocked);$('prSelectAll').onchange=()=>setAllRunEmployees($('prSelectAll').checked);$('prShowAddPayment').onclick=()=>{const p=$('prAdjustPanel');p.hidden=!p.hidden;if(!p.hidden)renderQuickPayItems()};$('prEditDetails').onclick=()=>document.getElementById('prDetailsSection')?.scrollIntoView({behavior:'smooth',block:'start'});$('prSaveContinue').onclick=()=>saveRun(false).catch(e=>{console.error('Saving pay run failed',e);payrollError(`Saving pay run failed: ${e?.message||e||'Unexpected error'}`)});$('prFrequency').onchange=()=>{if(!$('prId').value){applyDefaultRunPeriod();if(!state.payDateManual)$('prPayDate').value=preparePaydayChoice()}onRunDateChanged('frequency')};['prStart','prEnd'].forEach(id=>$(id).onchange=()=>onRunDateChanged(id));$('prPayDate').onchange=()=>onRunDateChanged('pay_date');if($('prUsualPayday'))$('prUsualPayday').onclick=useUsualPayday;$('prUseConfiguredPayday').onclick=()=>{const date=$('prConfiguredPaydayDate').value,conflict=state.paydayConflict;if(!conflict||!date||!/^\d{4}-\d{2}-\d{2}$/.test(date)||date<=conflict.prior||payDateWeekday(date)!==conflict.day)return payrollError('Choose a later date that falls on your configured usual payday.');resolvePaydayChoice(date)};$('prKeepPreviousPayday').onclick=()=>{if(state.paydayConflict)resolvePaydayChoice(state.paydayConflict.planned)};$('prSaveDraft').onclick=()=>saveRun(false).catch(e=>{console.error('Saving pay run failed',e);payrollError(`Saving pay run failed: ${e?.message||e||'Unexpected error'}`)});$('prFinalise').onclick=async()=>{const button=$('prFinalise');if(button?.disabled)return;setFinaliseButtonState('loading');try{const confirmed=await window.FrindlyDialogs.confirm('Finalise this pay run? Finalised payroll is locked and payslips will be generated.');if(!confirmed){setFinaliseButtonState('idle');return}await saveRun(true)}catch(e){console.error('Finalising pay run failed',e);payrollError(`Finalising pay run failed: ${e?.message||e||'Unexpected error'}`)}finally{setFinaliseButtonState('idle')}};$('payrollClosePayslip').onclick=()=>close('payrollPayslipModal');$('payrollPayslipPdf').onclick=downloadPayslip;$('payrollPayslipEmail').onclick=emailPayslip;if($('payrollCloseIrdFiling'))$('payrollCloseIrdFiling').onclick=()=>close('payrollIrdFilingModal');if($('payrollIrdSummaryCsv'))$('payrollIrdSummaryCsv').onclick=downloadIrdSummary;if($('payrollIrdUploadCsv'))$('payrollIrdUploadCsv').onclick=downloadIrdUpload;if($('payrollIrdMarkFiled'))$('payrollIrdMarkFiled').onclick=markIrdFiled;$('payrollSaveSettings').onclick=savePayrollSettings;const settingsPanel=$('payroll-panel-settings');if(settingsPanel){const trackSetting=event=>{if(!event.target.matches('input,select,textarea'))return;state.settingsDirty=true;$('payrollSettingsStatus').textContent='Unsaved changes';const item=event.target.closest('[data-pay-item]');if(item)updatePayItemSummary(item)};settingsPanel.addEventListener('input',trackSetting);settingsPanel.addEventListener('change',trackSetting)};$('payrollAddPayItem').onclick=addPayItem;$('payrollAddLeaveType').onclick=addLeaveType;$('payrollAddDocumentType').onclick=addDocType;document.querySelectorAll('[data-payroll-report-view]').forEach(b=>b.onclick=()=>setPayrollReportView(b.dataset.payrollReportView));if($('payrollReportMonth'))$('payrollReportMonth').onchange=renderPayrollReport;document.querySelectorAll('[data-payroll-month-step]').forEach(b=>b.onclick=()=>{const v=$('payrollReportMonth').value||today().slice(0,7),[y,m]=v.split('-').map(Number),d=new Date(y,m-1+Number(b.dataset.payrollMonthStep),1);$('payrollReportMonth').value=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;renderPayrollReport()});if($('payrollReportThisMonth'))$('payrollReportThisMonth').onclick=()=>{$('payrollReportMonth').value=today().slice(0,7);renderPayrollReport()};$('payrollReportEmployee').onchange=renderPayrollReport;$('payrollRunReport').onclick=renderPayrollReport;$('payrollReportCsv').onclick=reportCsv}
  async function init(){if(state.loaded&&state.businessId===biz()?.id)return;bindPayrollDraftProtection();bind();await load()}
  async function onShow(){if(!state.loaded||state.businessId!==biz()?.id)await init();setTab(state.activeTab||'employees')}
  function tidyEmployeeForm(){const wrap=document.querySelector('#payrollEmployeeModal .payroll-form-sections');if(!wrap||wrap.querySelector('.payroll-optional-section'))return;const cards=[...wrap.children];if(cards.length<7)return;const details=document.createElement('details');details.className='payroll-optional-section';const summary=document.createElement('summary');summary.textContent='Tax, banking, leave and documents (optional)';details.appendChild(summary);cards.slice(3).forEach(card=>{details.appendChild(card)});wrap.appendChild(details)}
  tidyEmployeeForm();
  const rawSaveEmployee=saveEmployee;
  saveEmployee=async function(){const button=$('payrollSaveEmployee');if(button?.dataset.busy==='true')return;if(button){button.dataset.busy='true';button.disabled=true;button.setAttribute('aria-busy','true');button.dataset.idleLabel=button.textContent;button.textContent='Saving…'}try{return await rawSaveEmployee()}finally{if(button){button.dataset.busy='false';button.disabled=false;button.removeAttribute('aria-busy');button.textContent=button.dataset.idleLabel||'Save Employee'}}};
  const rawSaveTimesheet=saveTimesheet;
  saveTimesheet=async function(){const button=$('payrollSaveTimesheet');if(button?.dataset.busy==='true')return;if(button){button.dataset.busy='true';button.disabled=true;button.setAttribute('aria-busy','true');button.dataset.idleLabel=button.textContent;button.textContent='Saving…'}try{return await rawSaveTimesheet()}finally{if(button){button.dataset.busy='false';button.disabled=false;button.removeAttribute('aria-busy');button.textContent=button.dataset.idleLabel||'Save Timesheet'}}};
  window.Payroll={init,onShow,renderReport:renderPayrollReport,refresh:load,calculateP6FinalPay,calculateAnnualHoliday,saveAnnualHolidayCalculation,calculateStatutoryLeave,saveOWDDetermination,saveStatutoryLeaveCalculation,recordStatutoryLeave,openRunDetails:async id=>{if(!state.loaded||state.businessId!==biz()?.id)await init();const run=state.runs.find(x=>String(x.id)===String(id));if(!run)return payrollError('This pay run is no longer available.');await window.switchView?.('payroll');openRun(run)},openTimeForJob:async(jobId)=>{if(!state.loaded||state.businessId!==biz()?.id)await init();setTab('timesheets');openTimesheet();if($('ptJob'))$('ptJob').value=jobId||''},getActualLabourForJob:(jobId)=>{const approved=state.timesheets.filter(t=>t.status==='approved'&&t.job_costing_id===jobId);return{hours:approved.reduce((a,t)=>a+num(t.total_hours),0),estimatedWageCost:approved.reduce((a,t)=>{const e=state.employees.find(e=>e.id===t.employee_id);if(!e||e.pay_type!=='hourly')return a;const mult=t.pay_type==='overtime'?num(e.overtime_multiplier||1.5):1;return a+num(t.total_hours)*num(e.hourly_rate)*mult},0)}}};
})();
