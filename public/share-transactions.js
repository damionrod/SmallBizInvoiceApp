/* Share transaction history: uses existing capital receipts and shareholder writer. No bank journals are created here. */
(()=>{'use strict';
const el=id=>document.getElementById(id), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let data=null,busy=false;
const client=()=>window.SAAS?.client?.(), business=()=>window.SAAS?.state?.business?.id;
async function rpc(name,args){const {data,error}=await client().rpc(name,args||{});if(error)throw Error(error.message);return data;}
function modal(){if(el('shareTxModal'))return el('shareTxModal');const m=document.createElement('div');m.id='shareTxModal';m.className='modal';m.setAttribute('role','dialog');m.setAttribute('aria-modal','true');m.innerHTML='<div class="modal-box" style="max-width:750px;max-height:90vh;overflow:auto"><button class="close" id="shareTxClose" type="button" aria-label="Close">×</button><h2>Share transactions</h2><p class="hint">Record share issues and private transfers. Company money must first be recorded using Money In. This register does not create bank movements.</p><div id="shareTxBody"></div></div>';document.body.append(m);el('shareTxClose').onclick=()=>{if(!busy)m.classList.remove('open')};return m;}
async function loadStatement(){
 const bid=business();
 const [snapshot,history]=await Promise.all([
  rpc('frindly_share_transactions_snapshot'),
  rpc('frindly_owner_current_account_history',{p_business_id:bid}).then(rows=>({rows})).catch(()=>({error:true}))
 ]);
 if(business()!==bid)return null;
 return {...snapshot,current_account_history:history.rows||[],current_account_error:!!history.error};
}
function repayableStatement(owner,fmt){
 if(data.current_account_error)return '<h4>Repayable current account</h4><p role="status">Repayable transactions could not be loaded. Refer to the current-account balance in the register above.</p>';
 const rows=(data.current_account_history||[]).filter(e=>e.owner_id===owner.id);
 const balance=Number(rows.at(-1)?.running_balance||0);
 const position=b=>b>0.005?'Business owes '+owner.name:b<-.005?owner.name+' owes business':'Settled';
 return '<section class="owner-repayable-statement"><h4>Repayable current account</h4><p class="hint">Loans, business expenses paid personally, repayments and adjustments. These do not change capital contributed or shares held.</p>'+
  '<p><strong>'+esc(position(balance))+(Math.abs(balance)>0.005?' · '+fmt(Math.abs(balance)):'')+'</strong></p>'+
  '<div style="overflow-x:auto"><table style="width:100%"><thead><tr><th>Date</th><th>Details / reference</th><th>Added / paid personally</th><th>Repaid / withdrawn</th><th>Running balance</th></tr></thead><tbody>'+
  (rows.length?rows.map(e=>{const amount=Number(e.amount||0),running=Number(e.running_balance||0),label=e.entry_type==='expense_paid_personally'?'Business expense paid personally — repayable':e.description||String(e.entry_type||'Current-account transaction').replaceAll('_',' ');
   return '<tr><td style="white-space:nowrap">'+esc(e.entry_date||'—')+'</td><td>'+esc(label)+(e.source_reference?'<div class="hint">'+esc(e.source_reference)+'</div>':'')+'</td><td>'+(amount>0?fmt(amount):'—')+'</td><td>'+(amount<0?fmt(-amount):'—')+'</td><td>'+fmt(Math.abs(running))+'<div class="hint">'+esc(position(running))+'</div></td></tr>';
  }).join(''):'<tr><td colspan="5">No repayable current-account transactions recorded.</td></tr>')+'</tbody></table></div></section>';
}
function showInvestments(){
 const target=el('finOwnerRegisterRows');if(!target||!data)return;
 let p=el('shareInvestmentHistory');
 if(!p){p=document.createElement('section');p.id='shareInvestmentHistory';p.style.cssText='margin-top:14px;padding:12px;border:1px solid #dce4ed;border-radius:8px';target.closest('.card')?.append(p);}
 const history=data.investment_history||[],buybacks=data.buyback_history||[],expenseCapital=data.expense_capital_history||[];
 const fmt=n=>'$'+Number(n||0).toFixed(2);
 p.innerHTML='<h3>Shareholder investments &amp; repayable funds</h3><p class="hint">Capital received, supplier expenses paid personally as capital, and share buybacks. Direct supplier payments do not create bank receipts.</p>'+
 (data.owners||[]).map(o=>{
  const receipts=history.filter(h=>h.owner_id===o.id),returns=buybacks.filter(h=>h.owner_id===o.id),directCapital=expenseCapital.filter(h=>h.owner_id===o.id);
  const invested=receipts.reduce((a,h)=>a+Number(h.amount||0),0)+directCapital.reduce((a,h)=>a+Number(h.amount||0),0),paid=returns.reduce((a,h)=>a+Number(h.amount||0),0);
  const pending=receipts.filter(h=>!h.linked_share_transaction_id).reduce((a,h)=>a+Number(h.amount||0),0);
  const lines=[
   ...directCapital.map(h=>({date:h.received_on||'',id:h.id,type:'in',amount:Number(h.amount||0),description:'Capital contribution — supplier paid personally',detail:h.expense_number||'',shares:h.linked_share_transaction_id?'+'+h.allocated_shares:'No shares issued',pending:!h.linked_share_transaction_id,direct:true})),
   ...receipts.map(h=>({date:h.received_on||'',id:h.id,type:'in',amount:Number(h.amount||0),description:'Share capital investment',detail:h.reference||h.description||'',shares:h.linked_share_transaction_id?'+'+h.allocated_shares:'Awaiting allocation',pending:!h.linked_share_transaction_id})),
   ...returns.map(h=>({date:h.paid_on||'',id:h.id,type:'out',amount:Number(h.amount||0),description:'Share buyback',detail:h.change_id?'Confirmed'+(h.completion_date?' · '+h.completion_date:''):'Share cancellation pending',shares:h.change_id?'-'+h.cancelled_shares:'Pending',pending:!h.change_id}))
  ].sort((a,b)=>a.date.localeCompare(b.date)||a.type.localeCompare(b.type)||a.id.localeCompare(b.id));
  return '<details style="margin:10px 0" open><summary style="cursor:pointer;font-weight:600">'+esc(o.name)+' — Investment, shareholding &amp; current-account statement</summary>'+
   '<div style="display:flex;gap:24px;flex-wrap:wrap;margin:12px 0;padding:10px;background:#f7f9fc;border-radius:8px"><div><small>Total capital contributed</small><div><strong>'+fmt(invested)+'</strong></div></div><div><small>Buybacks paid</small><div><strong>'+fmt(paid)+'</strong></div></div><div><small>Net capital movement</small><div><strong>'+fmt(invested-paid)+'</strong></div></div>'+(pending?'<div><small>Awaiting share allocation</small><div><strong>'+fmt(pending)+'</strong></div></div>':'')+'</div>'+
   '<p class="hint">Net capital movement includes bank receipts and supplier expenses paid personally as capital, less buybacks paid. It is not the remaining accounting value of shares. The shareholder register above shows actual shares held.</p>'+
   (data.can_write?'<div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0 12px"><button type="button" class="secondary" data-owner-cash data-owner-id="'+esc(o.id)+'" data-kind="in" data-purpose="capital_contribution">Record share investment</button><button type="button" class="secondary" data-owner-cash data-owner-id="'+esc(o.id)+'" data-kind="in" data-purpose="owner_funds_introduced">Record repayable funds</button><button type="button" class="secondary" data-owner-shares>Manage shares</button></div>':'')+
   '<div style="overflow-x:auto"><table style="width:100%"><thead><tr><th>Date</th><th>Description</th><th style="text-align:right">Money in</th><th style="text-align:right">Money out</th><th>Shares</th><th>Action / status</th></tr></thead><tbody>'+
   (lines.length?lines.map(h=>'<tr><td style="white-space:nowrap">'+esc(h.date||'—')+'</td><td><strong>'+esc(h.description)+'</strong>'+(h.detail?'<div class="hint">'+esc(h.detail)+'</div>':'')+'</td><td style="text-align:right">'+(h.type==='in'?fmt(h.amount):'—')+'</td><td style="text-align:right">'+(h.type==='out'?fmt(h.amount):'—')+'</td><td style="white-space:nowrap">'+esc(h.shares)+'</td><td>'+(h.type==='in'?(h.direct?(h.pending?(data.can_write?'<button type="button" class="secondary" data-expense-capital-id="'+esc(h.id)+'">Issue shares</button>':'No shares issued'):'Allocated'):(h.pending?(data.can_write?'<button type="button" class="secondary" data-investment-id="'+esc(h.id)+'">Allocate shares</button>':'Awaiting allocation'):'Allocated')):(h.pending?'<button type="button" class="secondary" data-buyback-finalize="'+esc(h.id)+'">Complete cancellation</button>':'Confirmed'))+'</td></tr>').join(''):'<tr><td colspan="6">No investment or buyback transactions recorded.</td></tr>')+
   '</tbody></table></div>'+repayableStatement(o,fmt)+'</details>';
 }).join('');
 p.querySelectorAll('[data-owner-cash]').forEach(b=>b.onclick=()=>openOwnerCash(b.dataset.ownerId,b.dataset.kind,b.dataset.purpose));
 p.querySelectorAll('[data-owner-shares]').forEach(b=>b.onclick=()=>open());
 p.querySelectorAll('[data-investment-id]').forEach(b=>b.onclick=()=>open(b.dataset.investmentId));p.querySelectorAll('[data-expense-capital-id]').forEach(b=>b.onclick=()=>open(null,b.dataset.expenseCapitalId));
 p.querySelectorAll('[data-buyback-finalize]').forEach(b=>b.onclick=()=>{const id=b.dataset.buybackFinalize;if(window.CashTransactions?.view)window.CashTransactions.view(id);else window.alert('Open Financials → Money In & Out and select this buyback payment to confirm its share cancellation.');});
}
const option=(x,label)=>'<option value="'+esc(x.id)+'">'+esc(label)+'</option>';
function render(){const body=el('shareTxBody');if(!body||!data)return;
const owners=data.owners||[],tx=data.transactions||[],receipts=data.capital_receipts||[],directReceipts=(data.expense_capital_history||[]).filter(x=>!x.linked_share_transaction_id),allReceipts=[...receipts,...directReceipts.map(c=>({...c,id:'expense:'+c.id}))];
showInvestments();body.innerHTML='<div class="table-scroll"><table><thead><tr><th>Date</th><th>Type</th><th>Shareholder</th><th>Shares</th><th>Price / share</th><th>Amount</th></tr></thead><tbody>'+ (tx.length?tx.map(t=>'<tr><td>'+esc(t.effective_date)+'</td><td>'+esc(t.transaction_type.replace('_',' '))+'</td><td>'+esc(owners.find(o=>o.id===t.to_owner_id)?.name||'Former shareholder')+'</td><td>'+esc(t.shares)+'</td><td>'+(t.price_per_share==null?'Not recorded':'$'+Number(t.price_per_share).toFixed(2))+'</td><td>'+(t.total_consideration==null?'—':'$'+Number(t.total_consideration).toFixed(2))+'</td></tr>').join(''):'<tr><td colspan="6">No share transactions recorded yet. Existing share quantities are preserved.</td></tr>')+'</tbody></table></div>'+
(data.can_write?'<hr><h3>Record a share transaction</h3><form id="shareTxForm"><div class="form-grid compact"><label>Transaction type<select id="shareTxType"><option value="opening_record">Document existing shares (no cash entry)</option><option value="issue">Issue shares for capital already received</option><option value="transfer">Transfer shares privately</option></select></label><label>Effective date<input id="shareTxDate" type="date" required></label><label>Receiving shareholder<select id="shareTxTo" required><option value="">Choose shareholder</option>'+owners.filter(o=>o.status==='active').map(o=>option(o,o.name+' · '+(o.shares??0)+' shares')).join('')+'</select></label><label id="shareTxFromLabel" hidden>Transferring shareholder<select id="shareTxFrom"><option value="">Choose shareholder</option>'+owners.filter(o=>Number(o.shares)>0).map(o=>option(o,o.name+' · '+o.shares+' shares')).join('')+'</select></label><label id="shareTxClassLabel">Share class<select id="shareTxClass"><option value="Ordinary">Ordinary</option><option value="Preference">Preference</option><option value="Other">Other</option></select></label><label>Number of shares<input id="shareTxShares" type="number" min="0.0001" step="0.0001" required></label><label id="shareTxPriceLabel" hidden>Issue price per share ($)<input id="shareTxPrice" type="number" min="0" step="0.0001"></label><label id="shareTxAmountLabel" hidden>Total investment ($)<input id="shareTxAmount" type="number" min="0" step="0.01"></label><label id="shareTxReceiptLabel" hidden>Existing recorded capital receipt<select id="shareTxReceipt"><option value="">Choose Money In transaction</option>'+allReceipts.map(c=>option(c,(c.description||'Capital received')+' · $'+Number(c.amount).toFixed(2))).join('')+'</select></label><label>Reference / approval note<input id="shareTxReference" maxlength="200" minlength="3" required></label><label>Additional notes<input id="shareTxNote" maxlength="1000"></label></div><p class="hint" id="shareTxHelp"></p><p id="shareTxError" role="alert" style="color:#a12424"></p><button type="submit" class="primary" id="shareTxSave">Record share change</button></form>':'<p class="hint">Only authorised accounting users can record share transactions.</p>');
if(!data.can_write)return;
el('shareTxDate').value=new Date().toLocaleDateString('en-CA',{timeZone:'Pacific/Auckland'});
const update=()=>{const t=el('shareTxType').value;el('shareTxFromLabel').hidden=t!=='transfer';el('shareTxPriceLabel').hidden=false;el('shareTxAmountLabel').hidden=false;el('shareTxClassLabel').hidden=t!=='opening_record';el('shareTxReceiptLabel').hidden=t!=='issue';el('shareTxHelp').textContent=t==='opening_record'?'Document historical shares and their original value without creating a bank entry. Existing shares must match Settings; if no shares exist for this company, you can register the initial shareholding here.':t==='transfer'?'Personal purchase between shareholders: no company cash or ledger entries.':'Select an existing capital receipt or a supplier expense paid personally as capital. No new bank receipt is created.';if(document.activeElement!==el('shareTxAmount'))el('shareTxAmount').value=el('shareTxPrice').value!==''&&el('shareTxShares').value!==''?(Number(el('shareTxShares').value)*Number(el('shareTxPrice').value)).toFixed(2):'';el('shareTxPriceLabel').firstChild.textContent=t==='transfer'?'Private transfer price per share ($) — optional':'Issue price per share ($)';};
el('shareTxType').onchange=update;el('shareTxShares').oninput=()=>{if(el('shareTxType').value==='issue'&&el('shareTxReceipt').value){const receipt=allReceipts.find(c=>c.id===el('shareTxReceipt').value);const qty=Number(el('shareTxShares').value);if(receipt&&qty>0){el('shareTxPrice').value=(Number(receipt.amount)/qty).toFixed(4);el('shareTxAmount').value=Number(receipt.amount).toFixed(2);return;}}update();};el('shareTxPrice').oninput=update;el('shareTxAmount').oninput=()=>{const qty=Number(el('shareTxShares').value);const amt=Number(el('shareTxAmount').value);if(qty>0&&el('shareTxAmount').value!=='')el('shareTxPrice').value=(amt/qty).toFixed(4);};
el('shareTxReceipt').onchange=()=>{const receipt=allReceipts.find(c=>c.id===el('shareTxReceipt').value);if(receipt){el('shareTxTo').value=receipt.owner_id;el('shareTxAmount').value=Number(receipt.amount).toFixed(2);const qty=Number(el('shareTxShares').value);if(qty>0)el('shareTxPrice').value=(Number(receipt.amount)/qty).toFixed(4);}};
el('shareTxTo').onchange=()=>{if(el('shareTxType').value==='opening_record'){const o=owners.find(o=>o.id===el('shareTxTo').value);el('shareTxShares').value=Number(o?.shares)>0?o.shares:'';el('shareTxClass').value=['Ordinary','Preference','Other'].includes(o?.share_class)?o.share_class:'Ordinary';}};
update();
el('shareTxForm').onsubmit=async e=>{e.preventDefault();if(busy)return;const type=el('shareTxType').value,to=el('shareTxTo').value,from=el('shareTxFrom').value,shares=Number(el('shareTxShares').value),price=Number(el('shareTxPrice').value),receipt=el('shareTxReceipt').value;const err=el('shareTxError');err.textContent='';
if(!to||!shares||shares<=0||type==='transfer'&&(!from||from===to)||type==='issue'&&(!receipt||!Number.isFinite(price))){err.textContent='Check the shareholder, share quantity and linked payment.';return;}
if(type==='issue'&&allReceipts.find(x=>x.id===receipt)?.owner_id!==to){err.textContent='The capital receipt must belong to the selected shareholder.';return;}
const payload={type,share_class:type==='opening_record'?el('shareTxClass').value:null,to_owner_id:to,from_owner_id:type==='transfer'?from:null,shares,effective_date:el('shareTxDate').value,reference:el('shareTxReference').value.trim(),note:el('shareTxNote').value.trim(),cash_transaction_id:type==='issue'&&!receipt.startsWith('expense:')?receipt:null,expense_payment_id:type==='issue'&&receipt.startsWith('expense:')?receipt.slice(8):null,price_per_share:el('shareTxPrice').value!==''?price:null,total_consideration:el('shareTxAmount').value!==''?Number(el('shareTxAmount').value):null};
busy=true;el('shareTxSave').disabled=true;
try{await rpc('frindly_record_share_transaction',{p_request_id:crypto.randomUUID(),p_payload:payload});data=await loadStatement();render();window.Financials?.refresh?.();}catch(ex){err.textContent=ex.message;el('shareTxSave').disabled=false;}finally{busy=false;}
};}
async function open(receiptId,expenseCapitalId){const m=modal();m.classList.add('open');el('shareTxBody').textContent='Loading share register…';try{data=await loadStatement();render();if(!data)return;if(receiptId||expenseCapitalId){const c=expenseCapitalId?(data.expense_capital_history||[]).find(x=>x.id===expenseCapitalId&&!x.linked_share_transaction_id):(data.capital_receipts||[]).find(x=>x.id===receiptId);if(c){el('shareTxType').value='issue';el('shareTxType').dispatchEvent(new Event('change'));el('shareTxTo').value=c.owner_id;el('shareTxReceipt').value=expenseCapitalId?'expense:'+c.id:c.id;el('shareTxAmount').value=Number(c.amount).toFixed(2);el('shareTxReference').value=expenseCapitalId?'Share issue against '+(c.expense_number||'capital contribution'):'Share allocation for capital receipt';el('shareTxShares').focus();}else el('shareTxError').textContent='Investment already allocated or unavailable.';}}catch(e){el('shareTxBody').textContent='Unable to load share transactions: '+e.message;}}
function enhanceOwnerPage(){
 const register=el('finOwnerRegisterRows'),add=el('finOwnerAdd'),card=add?.closest('.fin-owner-add-card');
 if(!register||!add||!card)return;
 if(!el('finOwnerAddToggle')){
  const header=card.querySelector('.card-title');
  if(header){
   const title=header.querySelector('h3');if(title)title.textContent='Add a person';
   const note=header.querySelector('p');if(note)note.textContent='Register a director, shareholder or owner first. Money and shares can be linked afterwards.';
   const toggle=document.createElement('button');toggle.id='finOwnerAddToggle';toggle.type='button';toggle.className='secondary';toggle.textContent='+ Add person';toggle.setAttribute('aria-expanded','false');
   header.style.display='flex';header.style.justifyContent='space-between';header.style.alignItems='center';header.style.gap='12px';header.append(toggle);
   const fields=card.querySelector('.fin-owner-add-grid');if(fields){fields.hidden=true;toggle.onclick=()=>{fields.hidden=!fields.hidden;toggle.setAttribute('aria-expanded',String(!fields.hidden));toggle.textContent=fields.hidden?'+ Add person':'Hide form';if(!fields.hidden)el('finOwnerName')?.focus();};}
   add.textContent='Save person';
  }
 }
 if(!el('finOwnerQuickHelp')){
  const help=document.createElement('p');help.id='finOwnerQuickHelp';help.className='hint';help.textContent='Adding a person does not move money or issue shares. After saving, use their profile to record or link investments and manage shareholding.';card.append(help);
 }
 const registerCard=register.closest('.card');
 if(registerCard&&!el('finOwnerProfileHelp')){
  const hint=document.createElement('p');hint.id='finOwnerProfileHelp';hint.className='hint';hint.textContent='Select a person below to review their investment statement or record a linked transaction.';registerCard.querySelector('.card-title')?.append(hint);
 }
}
function openOwnerCash(ownerId,kind,purpose){
 if(!window.CashTransactions?.open){window.alert('Open Financials → Money In & Out to record this transaction.');return;}
 window.CashTransactions.open(kind,{purpose,owner_id:ownerId});
}
function attach(){const register=el('finOwnerRegisterRows');if(!register)return;enhanceOwnerPage();if(el('shareTxOpen'))return;const card=register.closest('.card');const title=card?.querySelector('.card-title');if(!title)return;const b=document.createElement('button');b.type='button';b.id='shareTxOpen';b.className='secondary';b.textContent='Share transactions';b.onclick=()=>open();title.append(b);loadStatement().then(v=>{data=v;showInvestments()}).catch(()=>{});}
window.FrindlyShareTransactions={refresh:async()=>{if(!el('finOwnerRegisterRows'))return;data=await loadStatement();showInvestments();}};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',attach);else attach();
})();
