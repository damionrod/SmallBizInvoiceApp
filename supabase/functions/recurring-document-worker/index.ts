import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.98.0';
import {platformFrom,validReplyTo,recordEmailActivity} from '../_shared/email-sender.ts';
import {storePdfAndAttachment} from '../_shared/document-attachment.ts';
import {appOrigin,createOpaqueToken,hashOpaqueToken} from '../_shared/invoice-payments.ts';
import {invoiceMessage} from './message.mjs';
import {invoicePdf} from './pdf.ts';
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
Deno.serve(async req=>{
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 const secret=req.headers.get('x-frindly-worker-secret')||'';
 if(secret.length!==64)return reply({error:'Unauthorized'},401);
 const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 if(!url||!key)return reply({error:'Worker configuration unavailable'},503);
 const admin=createClient(url,key),auth=await admin.rpc('frindly_payday_worker_authorized',{p_secret:secret});
 if(auth.error||auth.data!==true)return reply({error:'Unauthorized'},401);
 try{
  const body=await req.json().catch(()=>({})),resend=Deno.env.get('RESEND_API_KEY');
  const due=await admin.rpc('frindly_recurring_due');if(due.error)throw due.error;
  if(body.dry_run===true)return reply({dry_run:true,due:due.data?.length||0,email_configured:!!resend});
  let generated=0,sent=0,failed=0;
  for(const candidate of due.data||[]){
   const result=await admin.rpc('frindly_recurring_generate',{p_kind:candidate.kind,p_rule:candidate.rule_id});
   if(result.error){failed++;console.error('Recurring generation failed',candidate.rule_id,result.error.message);continue;}
   const job=result.data;if(!job)continue;if(job.status==='failed'){failed++;continue;}generated++;
   if(!job.token)continue;
   try{
    if(!resend)throw Error('Email service is not configured.');
    const ready=await admin.rpc('frindly_recurring_email_ready',{p_id:job.id,p_token:job.token});if(ready.error||!ready.data)throw Error('Schedule paused or changed before email delivery.');
    const occurrence=await admin.from('recurring_document_occurrences').select('email_payload,attempts,created_at').eq('id',job.id).single();if(occurrence.error)throw occurrence.error;
    if(occurrence.data.attempts>1&&Date.now()-Date.parse(occurrence.data.created_at)>23*3600000)throw Error('Delivery needs manual review before retrying: the email provider duplicate-protection window has expired. Check email history.');
    const existing=await admin.from('email_delivery_events').select('provider_message_id').eq('business_id',job.business_id).eq('source_id',job.document_id).eq('message_type','invoice').order('created_at',{ascending:false}).limit(1);
    // A manually sent invoice must not be emailed again by this occurrence.
    if(!existing.error&&existing.data?.[0]?.provider_message_id){await finish(job,existing.data[0].provider_message_id);continue;}
    let payload=occurrence.data.email_payload;
    if(!payload){
     const inv=await admin.from('invoices').select('*').eq('business_id',job.business_id).eq('id',job.document_id).single();if(inv.error)throw inv.error;if(inv.data.lifecycle_state!=='issued')throw Error('The generated invoice is not issued.');
     const biz=await admin.from('businesses').select('name,settings').eq('id',job.business_id).single();if(biz.error)throw biz.error;
     const settings=biz.data.settings||{},invoice=inv.data;if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(invoice.customer_email||''))throw Error('A valid customer email is required.');
     const message=invoiceMessage(invoice,{company:biz.data.name,...settings});
     payload={from:platformFrom(message.senderName),to:[invoice.customer_email],subject:message.subject,html:message.html,text:message.text,attachments:[await storePdfAndAttachment(admin,job.business_id,'invoice',invoice.id,await invoicePdf(invoice,settings),invoice.invoice_number+'.pdf')]};
     const replyTo=validReplyTo(settings.outboundEmail||settings.email||invoice.company_snapshot?.email);if(replyTo)payload.reply_to=replyTo;
     const enabled=await admin.rpc('v6181_invoice_payments_enabled',{p_business_id:job.business_id});
     if(!enabled.error&&enabled.data===true){
      const ps=await admin.from('invoice_payment_settings').select('stripe_account_id,connect_status').eq('business_id',job.business_id).maybeSingle();
      if(ps.data?.stripe_account_id&&ps.data.connect_status==='active'){
       const token=createOpaqueToken(),hash=await hashOpaqueToken(token);const link=await admin.from('invoice_payment_links').insert({business_id:job.business_id,invoice_id:invoice.id,token_hash:hash,active:true});if(link.error)throw link.error;
       const payUrl=`${appOrigin()}/pay.html?token=${encodeURIComponent(token)}`;payload.html+=`<p><a href="${payUrl}">Pay this invoice securely online</a></p>`;payload.text+='\nPay online: '+payUrl;
      }
     }
     const saved=await admin.from('recurring_document_occurrences').update({email_payload:payload}).eq('id',job.id).eq('claim_token',job.token);if(saved.error)throw saved.error;
    }
    const stillReady=await admin.rpc('frindly_recurring_email_ready',{p_id:job.id,p_token:job.token});if(stillReady.error||!stillReady.data)throw Error('Schedule paused before email delivery.');
    const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${resend}`,'Content-Type':'application/json','Idempotency-Key':`recurring-invoice/${job.id}`},body:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
    const data=await response.json();if(!response.ok||!data.id)throw Error(`Email provider rejected the recurring invoice (${response.status}).`);
    await finish(job,data.id);sent++;
    await recordEmailActivity(admin,{business_id:job.business_id,message_type:'invoice',source_table:'invoices',source_id:job.document_id,recipient:payload.to[0],subject:payload.subject,provider_message_id:data.id,metadata:{action:'invoice',recurring_occurrence_id:job.id,invoice_number:job.document_number}}).catch(()=>{});
   }catch(error){failed++;console.error('Recurring invoice email failed',job.id,String(error));await admin.rpc('frindly_recurring_finish',{p_id:job.id,p_token:job.token,p_error:String(error)});}
  }
  return reply({generated,sent,failed});
  async function finish(job:any,provider:string){const r=await admin.rpc('frindly_recurring_finish',{p_id:job.id,p_token:job.token,p_provider:provider});if(r.error)throw r.error;}
 }catch(error){console.error('Recurring worker failed',String(error));return reply({error:'Recurring processing failed'},500);}
});
