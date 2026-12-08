import {PDFDocument,StandardFonts,rgb} from 'https://esm.sh/pdf-lib@1.17.1';
// Build from the generated document, never from an earlier invoice's attachment.
export async function invoicePdf(inv:any,settings:any){
 const pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold);let page=pdf.addPage([595,842]),y=790;
 const clean=(s:unknown)=>String(s??'').replace(/[^\x20-\x7e\xa0-\xff]/g,' '),line=(text:unknown,size=11,strong=false)=>{const f=strong?bold:font;for(const raw of clean(text).split(/\r?\n/)){let words=raw.split(' '),row='';for(const word of words){const candidate=row?row+' '+word:word;if(f.widthOfTextAtSize(candidate,size)>490&&row){draw(row,size,f);row=word}else row=candidate}draw(row,size,f)}};
 function draw(text:string,size:number,f:any){if(y<60){page=pdf.addPage([595,842]);y=790}page.drawText(text,{x:50,y,size,font:f,color:rgb(.12,.18,.27)});y-=size+7}
 const snap=inv.company_snapshot||{},currency=settings.currency||snap.currency||'NZD',money=(v:unknown)=>`${currency} ${Number(v||0).toFixed(2)}`;
 line(settings.company||snap.company||settings.trading||'Invoice',18,true);line(settings.address||snap.address||'');line(settings.email||snap.email||'');line(settings.phone||snap.phone||'');line((settings.gstNumber||snap.gstNumber)?'GST number: '+(settings.gstNumber||snap.gstNumber):'');y-=12;
 line('INVOICE '+inv.invoice_number,18,true);line(`Invoice date: ${inv.invoice_date}     Due date: ${inv.due_date||''}`);line('Bill to: '+inv.customer_name,12,true);line(inv.customer_address||'');line(inv.customer_email||'');if(inv.reference)line('Reference: '+inv.reference);y-=12;
 for(const item of inv.items||[]){line(item.description||item.name||'Service',11,true);if(item.detail||item.extra)line(item.detail||item.extra);line(`${item.qty} x ${money(item.unit_price)} (ex GST)                         ${money(Number(item.qty)*Number(item.unit_price))}`)}
 y-=12;line('Subtotal: '+money(inv.subtotal));if(Number(inv.discount_amount))line('Discount: -'+money(inv.discount_amount));if(Number(inv.extra_fee))line('Service fee: '+money(inv.extra_fee));line('GST: '+money(inv.gst));line('Total: '+money(inv.total),14,true);line('Balance due: '+money(inv.balance_due??inv.total),12,true);y-=10;
 if(inv.customer_note)line(inv.customer_note);if(settings.bankAccount||snap.bankAccount)line('Bank account: '+(settings.bankAccount||snap.bankAccount));line('Payment reference: '+inv.invoice_number);
 return new File([new Uint8Array(await pdf.save()).buffer],inv.invoice_number+'.pdf',{type:'application/pdf'});
}
