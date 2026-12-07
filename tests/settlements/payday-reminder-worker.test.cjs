const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');const {stripTypeScriptTypes}=require('node:module');
test('worker authenticates, dry-runs without claiming and uses stable provider idempotency on retry',async()=>{
 const root=path.join(__dirname,'../..'),{paydayMessage}=await import(path.join(root,'supabase/functions/payday-reminder-worker/message.mjs'));
 let src=fs.readFileSync(path.join(root,'supabase/functions/payday-reminder-worker/index.ts'),'utf8').replace(/^import .*;\n/gm,'');src=stripTypeScriptTypes(src);
 let handler;const calls=[],emails=[],job={id:'job',business_id:'business',claim_token:'claim',recipient:'business@example.test',business_name:'Test Business',pay_date:'2026-12-10'};let pending=true,fail=true;
 const admin={from:()=>({select(){return this},eq:async()=>({count:1})}),rpc:async(name,args)=>{calls.push(name);if(name==='frindly_payday_worker_authorized')return {data:args.p_secret==='x'.repeat(64)};if(name==='frindly_claim_payday_reminders')return {data:pending?[job]:[]};if(name==='frindly_payday_job_is_due')return {data:true};if(name==='frindly_finish_payday_reminder'){if(args.p_provider_id)pending=false;return {}};throw Error(name)}};
 vm.runInNewContext(src,{Deno:{env:{get:key=>({SUPABASE_URL:'https://example.test',SUPABASE_SERVICE_ROLE_KEY:'test-service',RESEND_API_KEY:'test-provider'}[key])},serve:fn=>handler=fn},createClient:()=>admin,paydayMessage,platformFrom:()=> 'Frindly <notifications@frindly.co.nz>',recordEmailActivity:async()=>{},Request,Response,AbortSignal,console:{error(){}},fetch:async(url,options)=>{emails.push({url,...options});return {ok:!fail,status:fail?503:200,json:async()=>fail?{}:{id:'provider-message'}};}});
 const req=(secret,body={})=>new Request('https://example.test/worker',{method:'POST',headers:{'x-frindly-worker-secret':secret,'content-type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await handler(req('wrong'))).status,401);assert.equal(calls.length,0);
 let result=await handler(req('x'.repeat(64),{dry_run:true}));assert.equal((await result.json()).dry_run,true);assert.equal(calls.includes('frindly_claim_payday_reminders'),false);assert.equal(emails.length,0);
 result=await handler(req('x'.repeat(64)));assert.equal((await result.json()).failed,1);assert.equal(pending,true);
 fail=false;result=await handler(req('x'.repeat(64)));assert.equal((await result.json()).sent,1);assert.equal(emails[0].headers['Idempotency-Key'],emails[1].headers['Idempotency-Key']);assert.deepEqual(JSON.parse(emails[1].body).to,['business@example.test']);
 result=await handler(req('x'.repeat(64)));assert.equal((await result.json()).sent,0);assert.equal(emails.length,2);
});
