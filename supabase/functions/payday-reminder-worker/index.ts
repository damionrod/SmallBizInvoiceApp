import {createClient} from 'https://esm.sh/@supabase/supabase-js@2.98.0';
import {platformFrom,recordEmailActivity} from '../_shared/email-sender.ts';
import {paydayMessage} from './message.mjs';
const reply=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
Deno.serve(async req=>{
 if(req.method!=='POST')return reply({error:'Method not allowed'},405);
 const secret=req.headers.get('x-frindly-worker-secret')||'';
 if(secret.length!==64)return reply({error:'Unauthorized'},401);
 const url=Deno.env.get('SUPABASE_URL'),key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 if(!url||!key)return reply({error:'Worker configuration unavailable'},503);
 const admin=createClient(url,key);
 const auth=await admin.rpc('frindly_payday_worker_authorized',{p_secret:secret});
 if(auth.error||auth.data!==true)return reply({error:'Unauthorized'},401);
 try{
  const body=await req.json().catch(()=>({}));
  const resend=Deno.env.get('RESEND_API_KEY');
  if(body.dry_run===true){
   const r=await admin.from('payroll_settings').select('id',{count:'exact',head:true}).eq('payday_reminder_enabled',true);
   if(r.error)throw r.error;
   return reply({dry_run:true,enabled_businesses:r.count,email_configured:!!resend});
  }
  if(!resend)throw Error('Email service is not configured');
  const claimed=await admin.rpc('frindly_claim_payday_reminders',{p_limit:10});
  if(claimed.error)throw claimed.error;
  let sent=0,failed=0,cancelled=0;
  for(const job of claimed.data||[]){
   try{
    const due=await admin.rpc('frindly_payday_job_is_due',{p_id:job.id,p_token:job.claim_token});
    if(due.error)throw due.error;
    if(!due.data){await admin.rpc('frindly_finish_payday_reminder',{p_id:job.id,p_token:job.claim_token,p_error:'cancelled'});cancelled++;continue;}
    const message=paydayMessage(job);
    const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:`Bearer ${resend}`,'Content-Type':'application/json','Idempotency-Key':`payday-reminder/${job.business_id}/${job.pay_date}`},body:JSON.stringify({from:platformFrom('Frindly'),to:[job.recipient],...message}),signal:AbortSignal.timeout(10000)});
    const result=await response.json();
    if(!response.ok||!result.id)throw Error(`Email provider rejected reminder (${response.status})`);
    const done=await admin.rpc('frindly_finish_payday_reminder',{p_id:job.id,p_token:job.claim_token,p_provider_id:result.id});
    if(done.error)throw done.error;
    sent++;
    await recordEmailActivity(admin,{business_id:job.business_id,message_type:'payday_reminder',source_table:'payday_reminder_jobs',source_id:job.id,recipient:job.recipient,subject:message.subject,provider_message_id:result.id,metadata:{pay_date:job.pay_date}}).catch(()=>{});
   }catch(error){failed++;console.error('Payday reminder failed',job.id,String(error));await admin.rpc('frindly_finish_payday_reminder',{p_id:job.id,p_token:job.claim_token,p_error:String(error)});}
  }
  return reply({claimed:claimed.data?.length||0,sent,failed,cancelled});
 }catch(error){console.error('Payday reminder worker failed',String(error));return reply({error:'Payday reminder worker could not complete'},500);}
});
