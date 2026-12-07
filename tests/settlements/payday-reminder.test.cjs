const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const root=path.join(__dirname,'../..');
test('reminders work without timesheets or pay runs, respect local dates and deduplicate retries',async()=>{
 const db=new PGlite();await db.waitReady;
 try{
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema vault;create table vault.decrypted_secrets(name text,decrypted_secret text);
 create table public.businesses(id uuid primary key,name text,status text default 'active',settings jsonb);
 create table public.payroll_settings(id uuid primary key default gen_random_uuid(),business_id uuid unique references businesses(id),default_pay_frequency text);
 insert into businesses values('10000000-0000-0000-0000-000000000001','Test Business','active','{"email":"business@example.test"}');
 insert into payroll_settings(business_id,default_pay_frequency) values('10000000-0000-0000-0000-000000000001','weekly');`);
 await db.exec(fs.readFileSync(path.join(root,'supabase/migrations/20261207225938_payday_reminder_schedule.sql'),'utf8'));
 await db.exec(fs.readFileSync(path.join(root,'supabase/migrations/20261207230612_payday_reminder_timezone_validation.sql'),'utf8'));
 const scalar=async(q,args=[])=>Object.values((await db.query(q,args)).rows[0])[0];
 const claim=async(time)=> (await db.query('select * from frindly_claim_payday_reminders($1)',[time])).rows;
 assert.equal(await scalar('select payday_reminder_enabled from payroll_settings'),false);
 await assert.rejects(db.exec("update payroll_settings set payday_reminder_timezone='Invalid/Zone'"),/valid reminder time zone/);
 await assert.rejects(db.exec('update payroll_settings set payday_reminder_enabled=true'),/next payday/);
 await db.exec("update payroll_settings set payday_reminder_enabled=true,payday_reminder_next_date='2026-12-10'");
 await assert.rejects(db.exec("update payroll_settings set payday_reminder_timezone='Invalid/Zone'"),/valid reminder time zone/);
 assert.equal((await claim('2026-12-08T19:45:00Z')).length,0,'not before 9am NZ');
 let rows=await claim('2026-12-08T20:00:00Z');assert.equal(rows.length,1);const first=rows[0];assert.equal(first.recipient,'business@example.test');assert.equal(first.pay_date.toISOString?.().slice(0,10)||first.pay_date,'2026-12-10');
 assert.equal((await claim('2026-12-08T20:01:00Z')).length,0,'concurrent claims cannot duplicate');
 const retry=(await claim('2026-12-08T20:16:00Z'))[0];assert.equal(retry.id,first.id);assert.notEqual(retry.claim_token,first.claim_token);
 await db.query("select frindly_finish_payday_reminder($1,$2,'stale-provider',null)",[first.id,first.claim_token]);assert.equal(await scalar('select status from payday_reminder_jobs'),'sending');
 assert.equal(await scalar('select frindly_payday_job_is_due($1,$2,$3)',[retry.id,retry.claim_token,'2026-12-08T20:16:00Z']),true);
 await db.exec('update payroll_settings set payday_reminder_enabled=false');assert.equal(await scalar('select frindly_payday_job_is_due($1,$2,$3)',[retry.id,retry.claim_token,'2026-12-08T20:16:00Z']),false);
 await db.exec('update payroll_settings set payday_reminder_enabled=true');
 await db.query("select frindly_finish_payday_reminder($1,$2,'provider-id',null)",[retry.id,retry.claim_token]);assert.equal((await claim('2026-12-08T21:00:00Z')).length,0,'sent stays sent');assert.equal((await claim('2026-12-09T20:00:00Z')).length,0,'no reminder on payday');
 assert.equal((await claim('2026-12-15T20:00:00Z')).length,1,'weekly reminders repeat without payroll creation');
 for(const [frequency,anchor,on,expected] of [['fortnightly','2026-12-10','2026-12-11','2026-12-24'],['four-weekly','2026-12-10','2026-12-11','2027-01-07'],['monthly','2026-01-31','2026-02-01','2026-02-28'],['monthly','2026-01-31','2026-03-01','2026-03-31'],['monthly','2028-01-31','2028-02-01','2028-02-29']]){
 const d=await scalar('select frindly_next_reminder_payday($1,$2,$3)',[anchor,frequency,on]);assert.equal(d.toISOString?.().slice(0,10)||d,expected);
 }
 await db.exec('set role authenticated');await assert.rejects(db.exec('select * from payday_reminder_jobs'),/permission denied/);await assert.rejects(db.exec('select * from frindly_claim_payday_reminders()'),/permission denied/);await db.exec('reset role');
 assert.equal((await db.query("select table_name from information_schema.tables where table_name in ('payroll_pay_runs','payroll_timesheets')")).rows.length,0);
 }finally{await db.close()}
});
test('simple payday email escapes names and excludes employee/pay amounts',async()=>{
 const {paydayMessage}=await import(path.join(root,'supabase/functions/payday-reminder-worker/message.mjs'));
 const message=paydayMessage({business_name:'Business <script>',pay_date:'2026-12-10'});
 assert.equal(message.subject,'Reminder: payday is tomorrow');assert.match(message.text,/Thursday, 10 December 2026/);assert.match(message.html,/&lt;script&gt;/);assert.doesNotMatch(message.html,/<script>/);assert.doesNotMatch(message.text,/\$|net wages|paid status/i);
});
