const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function paydayMessage(job){
 const label=new Intl.DateTimeFormat('en-NZ',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(job.pay_date+'T12:00:00Z'));
 const greeting=String(job.business_name||'there');
 return {subject:'Reminder: payday is tomorrow',
  text:`Hi ${greeting},\n\nYour next payday is tomorrow, ${label}.\n\nPlease check your timesheets, prepare payroll and arrange employee payments as needed.\n\nOpen Payroll: https://frindly.co.nz/#payroll\n\nFrindly`,
  html:`<p>Hi ${escapeHtml(greeting)},</p><p>Your next payday is tomorrow, <strong>${escapeHtml(label)}</strong>.</p><p>Please check your timesheets, prepare payroll and arrange employee payments as needed.</p><p><a href="https://frindly.co.nz/#payroll">Open Payroll</a></p><p>Frindly</p>`};
}
