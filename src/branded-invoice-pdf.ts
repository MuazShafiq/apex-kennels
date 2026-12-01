import {appendBezierCurve,beginText,clip,closePath,degrees,endPath,endText,lineTo,moveTo,popGraphicsState,pushGraphicsState,setCharacterSpacing,PDFDocument,rgb,type PDFPage,type PDFFont} from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import {clean,layoutCanvaItems,rawFontAttachment,validatePayablePdf,validatePdfQuote} from './canva-invoice-pdf.ts';
import {validateSnapshot,type ReviewSnapshot} from './staff-saved-review.ts';
import type {ApprovalSnapshot} from './invoice-approval.ts';

const width=595.28,height=841.89,margin=42.7,right=width-margin;
const raven=rgb(18/255,7/255,9/255),powder=rgb(191/255,227/255,244/255),mist=rgb(238/255,246/255,250/255);
const ruleColor=rgb(217/255,229/255,236/255);
const coral=rgb(.99,.43,.43),red=rgb(.62,.07,.17),white=rgb(1,1,1),poppy=rgb(1,.30,.33);
const money=(n:number)=>n.toLocaleString('en-PK');
const decimalMoney=(n:number)=>n.toLocaleString('en-PK',{minimumFractionDigits:2,maximumFractionDigits:2});
const invoiceDate=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
const formatDate=(date:string)=>invoiceDate.format(new Date(date+'T00:00:00Z'));
const stayDate=new Intl.DateTimeFormat('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
const stayDay=(date:string)=>stayDate.format(new Date(date+'T00:00:00Z'));
const stayPeriod=(start:string,end:string)=>start===end?stayDay(end)+' '+end.slice(0,4)
  :stayDay(start)+(start.slice(0,4)===end.slice(0,4)?'':' '+start.slice(0,4))
    +' – '+stayDay(end)+' '+end.slice(0,4);

// Approved export: assets/44080e3504025c9d881868f804cf517e.svg.
const dogPath='M86 5 L86 7 L85 8 L85 35 L71 63 L71 65 L69 68 L69 70 L65 80 L65 83 L64 84 L64 87 L63 88 L63 91 L62 95 L61 96 L61 99 L59 104 L58 114 L56 119 L56 126 L55 127 L54 133 L51 138 L51 140 L45 150 L38 157 L37 159 L37 164 L38 165 L39 170 L42 175 L42 177 L44 180 L49 196 L52 199 L57 201 L67 200 L70 194 L69 187 L62 179 L62 178 L55 171 L52 165 L54 162 L58 161 L60 159 L67 158 L68 157 L65 150 L67 149 L74 156 L80 165 L85 176 L85 178 L87 182 L87 204 L83 209 L74 211 L73 213 L67 218 L25 219 L18 222 L7 233 L7 237 L8 238 L10 238 L11 239 L16 239 L17 240 L53 240 L55 243 L52 245 L50 245 L49 244 L20 244 L19 245 L13 245 L8 247 L5 250 L1 257 L1 270 L4 274 L324 274 L325 273 L327 273 L327 270 L323 268 L319 268 L318 267 L309 267 L308 266 L303 266 L302 265 L297 265 L296 264 L289 264 L288 263 L281 263 L280 262 L272 262 L271 261 L266 261 L265 260 L263 260 L260 257 L260 254 L262 249 L262 245 L263 244 L264 237 L266 234 L266 230 L268 226 L268 219 L267 217 L245 195 L245 194 L235 184 L234 182 L235 180 L239 180 L240 181 L252 180 L258 177 L260 177 L269 172 L277 166 L287 156 L291 150 L292 145 L290 145 L286 148 L279 150 L270 155 L268 155 L255 160 L247 161 L246 162 L231 162 L230 161 L228 161 L224 158 L215 145 L207 137 L192 129 L190 129 L187 127 L185 127 L172 121 L161 118 L155 115 L152 112 L149 111 L140 105 L128 94 L123 87 L122 82 L121 81 L121 74 L122 73 L122 70 L127 64 L131 62 L142 60 L151 56 L159 47 L159 34 L154 32 L136 32 L135 31 L133 31 L124 23 L115 22 L111 20 L106 15 L105 10 L104 9 L104 5 L103 4 L103 2 L101 0 L98 6 L96 8 L93 8 L90 5 Z M191 201 L193 199 L195 201 L198 208 L204 214 L214 220 L220 221 L221 222 L226 222 L227 223 L241 223 L243 224 L249 231 L249 236 L250 237 L250 239 L249 240 L249 244 L248 246 L234 256 L232 256 L229 258 L223 259 L222 260 L212 260 L210 257 L206 254 L192 254 L191 255 L181 255 L180 256 L178 256 L176 254 L177 250 L190 237 L191 237 L196 231 L196 218 L195 217 L195 212 L194 211 L194 209 L191 204 Z M108 167 L110 169 L112 174 L117 176 L163 177 L164 178 L166 178 L169 181 L169 183 L168 184 L158 184 L157 183 L144 182 L144 188 L148 198 L160 210 L171 216 L177 223 L177 228 L174 234 L169 240 L163 243 L152 244 L149 247 L148 251 L145 254 L139 254 L138 253 L133 252 L130 250 L128 250 L122 244 L121 237 L119 234 L112 231 L102 229 L98 226 L98 220 L99 219 L101 211 L103 208 L103 206 L106 199 L106 196 L107 195 L107 168 Z';

export function renderBrandedStaffPdf(review:ReviewSnapshot,date:string,fontSource:Uint8Array):Promise<Uint8Array>{
  return renderInvoice(review,date,fontSource);
}
export function renderBrandedApprovedPdf(approval:ApprovalSnapshot,fontSource:Uint8Array):Promise<Uint8Array>{
  validatePayablePdf(approval);
  return renderInvoice(approval.review,approval.approvedAt.slice(0,10),fontSource,approval);
}

async function renderInvoice(input:ReviewSnapshot,date:string,fontSource:Uint8Array,approval?:ApprovalSnapshot):Promise<Uint8Array>{
  const review=validateSnapshot(input);
  const q=review.quote,b=review.booking;
  validatePdfQuote(q,!!review.ownerOverride);
  const source=await PDFDocument.load(fontSource);
  const pdf=await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  // Static instances converted from the approved design-system WOFF2 files.
  // Their OFL notices are in public/site/*-OFL.txt. Attachments let the Worker
  // embed subsets without fetching fonts or adding a runtime dependency.
  const regular=await pdf.embedFont(rawFontAttachment(source,'ApexInterTightRegular'),{subset:true});
  const mediumBold=await pdf.embedFont(rawFontAttachment(source,'ApexInterTightBold'),{subset:true});
  const strong=await pdf.embedFont(rawFontAttachment(source,'ApexInterTightExtraBold'),{subset:true});
  const bold=await pdf.embedFont(rawFontAttachment(source,'ApexInterTightHeavy'),{subset:true});
  const mono=await pdf.embedFont(rawFontAttachment(source,'ApexJetBrainsMonoSemiBold'),{subset:true});
  const referenceFont=await pdf.embedFont(rawFontAttachment(source,'ApexJetBrainsMonoBold'),{subset:true});
  const glyphs=new Map([regular,mediumBold,strong,bold,mono,referenceFont].map(font=>[font,new Set(font.getCharacterSet())]));
  const requireGlyphs=(value:string,font:PDFFont)=>{
    const supported=glyphs.get(font);
    if(!supported||Array.from(value).some(ch=>!supported.has(ch.codePointAt(0)!)))
      throw new Error('Invoice text needs a supported font');
  };
  const headerArt=await pdf.embedPage(source.getPage(0));
  const route=review.transport?.route;
  const canAnnotateTransport=!!route&&!review.ownerOverride;
  const supportsPackageLabel=q.discounts.length===1&&q.discounts[0].source==='package'&&!review.ownerOverride;
  const discountedDogs=review.pricingSnapshot?.boarding.reduce((n,group)=>n+group.dogs,0)
    ?? q.lines.filter(line=>['Standard boarding','Camera cage boarding'].includes(line.label))
      .reduce((n,line)=>n+line.quantity/q.billedDays,0);
  const notes:string[]=[];
  const lines=q.lines.map(line=>{
    if(!review.ownerOverride&&['Standard boarding','Camera cage boarding'].includes(line.label)){
      const dogs=line.quantity/q.billedDays;
      notes.push(Number.isInteger(dogs)?dogs+' '+(dogs===1?'dog':'dogs')+' · '+q.billedDays+' billed days at the daily rate':'');
      return {...line,label:line.label==='Standard boarding'?'Boarding · standard':'Boarding · camera cage'};
    }
    if(!review.ownerOverride&&['Grooming','Grooming (complimentary)'].includes(line.label)){
      notes.push('Included with every stay');
      return {...line,label:'Grooming'};
    }
    if(line.label==='Pet transport'&&canAnnotateTransport){
      const service=review.transportService;
      const distinctDropoff=route.dropoffLoopDistanceKm!==undefined;
      const trips=service==='both'
        ?'Two separate trips: pick-up '+route.loopDistanceKm+' km, drop-off '+(route.dropoffLoopDistanceKm??route.loopDistanceKm)
          +' km'+(distinctDropoff?' to a different gate':'')
        :service?'One trip to the owner’s gate · '+route.loopDistanceKm+' km':route.totalDrivenKm+' km in total';
      notes.push(trips+(service==='both'&&approval?' · '+route.totalDrivenKm+' km in total':''));
      return {...line,label:service==='both'?'Pick-up & drop-off':service==='dropoff'?'Drop-off':service==='pickup'?'Pick-up':line.label};
    }
    notes.push('');
    return line;
  });
  // Grooming is included with every stay. Show it in the standard display even
  // when the saved quote omitted the optional zero-value line. Owner-edited
  // invoices retain their explicitly selected rows and ordering.
  if(!review.ownerOverride&&!lines.some(line=>line.label==='Grooming')){
    const position=lines.reduce((last,line,index)=>line.label.startsWith('Boarding · ')?index+1:last,0);
    lines.splice(position,0,{label:'Grooming',quantity:1,unitPricePkr:0,totalPkr:0});
    notes.splice(position,0,'Included with every stay');
  }
  const rows=layoutCanvaItems({...q,lines,discounts:[]},regular).flat();
  let page!:PDFPage;
  let cursor=0;
  const rect=(x:number,top:number,w:number,h:number,color:ReturnType<typeof rgb>)=>
    page.drawRectangle({x,y:height-top-h,width:w,height:h,color});
  const rounded=(x:number,top:number,w:number,h:number,r:number,color:ReturnType<typeof rgb>)=>{
    rect(x+r,top,w-2*r,h,color);
    rect(x,top+r,w,h-2*r,color);
    for(const cx of [x+r,x+w-r])for(const cy of [height-top-r,height-top-h+r])
      page.drawCircle({x:cx,y:cy,size:r,color});
  };
  const rotatedPill=(value:string,x:number,top:number,angle:number,outlined:boolean)=>{
    requireGlyphs(value,referenceFont);
    const w=textWidth(value,referenceFont,8,.9)+16,h=18,r=h/2;
    const path=`M ${r} 0 H ${w-r} A ${r} ${r} 0 0 1 ${w-r} ${h} H ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`;
    page.drawSvgPath(path,{x,y:height-top,color:outlined?white:coral,
      ...(outlined?{borderColor:red,borderWidth:1}:{}),rotate:degrees(angle)});
    const radians=angle*Math.PI/180;
    const dx=8*Math.cos(radians)+12*Math.sin(radians);
    const dy=8*Math.sin(radians)-12*Math.cos(radians);
    text(value,x+dx,top-dy,8,referenceFont,outlined?red:raven,.9,angle);
    return w;
  };
  const textWidth=(value:string,font:PDFFont,size:number,tracking=0)=>
    font.widthOfTextAtSize(value,size)+Math.max(0,Array.from(value).length-1)*tracking;
  const drawText=(target:PDFPage,value:string,x:number,top:number,size:number,font:PDFFont,
    color:ReturnType<typeof rgb>,tracking=0,angle=0,opacity=1)=>{
    requireGlyphs(value,font);
    if(tracking)target.pushOperators(pushGraphicsState(),beginText(),setCharacterSpacing(tracking),endText());
    target.drawText(value,{x,y:height-top,size,font,color,rotate:degrees(angle),opacity});
    if(tracking)target.pushOperators(popGraphicsState());
  };
  const text=(value:string,x:number,top:number,size=11,font:PDFFont=regular,color=raven,tracking=0,angle=0)=>
    drawText(page,value,x,top,size,font,color,tracking,angle);
  const label=(value:string,x:number,top:number)=>text(value,x,top,8,referenceFont,raven,1.15);
  const wrapped=(value:string,font:PDFFont,size:number,maxWidth:number,tracking=0):string[]=>{
    requireGlyphs(value,font);
    const lines:string[]=[];
    let line='';
    for(const ch of value){
      if(line&&textWidth(line+ch,font,size,tracking)>maxWidth){
        const split=line.lastIndexOf(' ');
        if(split>0){lines.push(line.slice(0,split));line=line.slice(split+1);}
        else {lines.push(line);line='';}
      }
      if(ch!==' '||line)line+=ch;
    }
    if(line.trim())lines.push(line.trim());
    return lines;
  };
  const fitted=(value:string,x:number,top:number,maxWidth:number,font=bold,alignRight=false)=>{
    const size=[11,10,9,8].find(s=>font.widthOfTextAtSize(value,s)<=maxWidth);
    if(!size)throw new Error('Invoice field exceeds available width');
    text(value,alignRight?x-font.widthOfTextAtSize(value,size):x,top,size,font);
  };
  const block=(label:string,value:string,x:number,top:number,maxWidth:number):number=>{
    text(label,x,top,8,referenceFont,raven,1.15);
    const lines=wrapped(clean(value),mediumBold,11,maxWidth);
    lines.forEach((line,index)=>text(line,x,top+16+index*11,11,mediumBold));
    return top+23+lines.length*11;
  };
  const number=approval?.invoiceNumber??'REVIEW-'+b.id.slice(0,8).toUpperCase();
  const newPage=(first:boolean,table=true)=>{
    page=pdf.addPage([width,height]);
    const header=first?147:74;
    rect(0,0,width,header,raven);
    if(first)page.drawPage(headerArt,{x:0,y:height-header,width,height:header});
    rect(margin,header-3,42,3,poppy);
    rounded(margin,34,33,42,7,powder);
    rounded(margin+11,38,11,3,1.5,raven);
    page.drawSvgPath(dogPath,{x:margin+4,y:height-51,scale:.073,color:raven});
    text('APEX',margin+43,57,25.5,bold,white,-1.25);
    text('KENNELS',margin+43,71,8,mono,poppy,4.1);
    if(first){
      page.drawSvgPath(dogPath,{x:right-154.5,y:height-18,scale:.467,color:poppy});
      page.drawSvgPath(dogPath,{x:right-153,y:height-19.5,scale:.467,color:rgb(.035,.014,.02)});
    }
    if(first)text('DOG BOARDING · NEAR BAWLI, ISLAMABAD',margin,104,8,mono,powder,1.45);
    cursor=first?218:header+51;
    text(first?(approval?'Invoice':'Estimate'):(approval?'Invoice '+number+' · continued':number+' · continued'),
      margin,cursor,first?43.5:18,bold,raven,first?-2.4:0);
    if(!approval)drawText(page,'NOT PAYABLE',106,568,55.5,referenceFont,coral,5.55,24,.13);
    const titleTop=cursor;
    if(first){
      const billedTo=block('BILLED TO',b.customerName,323,185,110);
      const dated=block('DATE',formatDate(date),445,185,108);
      cursor=block(discountedDogs===1?'DOG':'DOGS',b.petNames,323,Math.max(billedTo,dated)+5,229);
      if(b.petBreeds){
        const breed=wrapped(clean(b.petBreeds),regular,9,229);
        breed.forEach((line,i)=>text(line,323,cursor-4+i*11,9,regular));
        cursor+=breed.length*11;
      }
    }
    const status=approval?'ISSUED':'NOT PAYABLE';
    const reference=approval?'NO. '+number:number;
    const pillTop=226.5;
    if(first){
      const statusWidth=rotatedPill(status,margin,pillTop+3,4,false);
      rotatedPill(reference,margin+statusWidth+7,pillTop,-2.5,true);
    }
    if(!approval&&b.synthetic){
      text('SYNTHETIC EXAMPLE',margin,first?pillTop+32:titleTop+18,8,referenceFont,red);
    }
    cursor=Math.max(cursor,first?271:titleTop+30);
    if(first){
      rounded(margin,cursor,right-margin,82.5,10.5,mist);
      label('BOARDING PERIOD',margin+15,cursor+25);
      const period=stayPeriod(b.startDate,b.endDate);
      const periodSize=[17,15,13,11,10,9,8].find(s=>strong.widthOfTextAtSize(period,s)<=300);
      if(!periodSize)throw new Error('Boarding period exceeds available width');
      text(period,margin+15,cursor+46,periodSize,strong,raven,-.22);
      const days=String(q.billedDays);
      text(days,right-15-bold.widthOfTextAtSize(days,22),cursor+32,22,bold);
      fitted('billed days, arrival and collection included',right-15,cursor+47,190,regular,true);
      const x1=margin+19,x2=right-19,y=height-cursor-67;
      page.drawLine({start:{x:x1,y},end:{x:x2,y},thickness:1.5,color:coral});
      if(q.billedDays>1){
        const ticks=Math.min(q.billedDays,60);
        for(let i=0;i<ticks;i++){
          const x=x1+(x2-x1)*i/(ticks-1);
          page.drawLine({start:{x,y:y-3},end:{x,y:y+3},thickness:.8,color:raven,opacity:.55});
        }
      }
      page.drawCircle({x:x1,y,size:4,color:raven});
      page.drawCircle({x:x1,y,size:2.2,color:white});
      page.drawCircle({x:x2,y,size:4,color:raven});
      cursor+=107;
    }
    if(table){
      label('SERVICE',margin,cursor);
      for(const [heading,x] of [['QTY',418],['RATE',481],['AMOUNT',right]] as const)
        label(heading,x-textWidth(heading,referenceFont,8,1.15),cursor);
      rect(margin,cursor+8,right-margin,1,raven);
      cursor+=29;
    }
  };
  newPage(true);
  for(const [index,row] of rows.entries()){
    const note=notes[index]??'';
    const noteLines:string[]=[];
    if(note){
      let part='';
      for(const word of note.split(' ')){
        const next=part?part+' '+word:word;
        if(part&&regular.widthOfTextAtSize(next,9)>248){noteLines.push(part);part=word;}
        else part=next;
      }
      if(part)noteLines.push(part);
    }
    // Very large owner-entered quantities wrap at a thousands separator; no
    // figure is dropped or shrunk below the approved eight-point minimum.
    const quantityLines:string[]=[];
    let numeric='';
    for(const group of row.quantity.match(/[^,]+,?/g)??[row.quantity]){
      if(numeric&&regular.widthOfTextAtSize(numeric+group,8)>61){quantityLines.push(numeric);numeric=group;}
      else numeric+=group;
    }
    if(numeric)quantityLines.push(numeric);
    if(quantityLines.some(line=>regular.widthOfTextAtSize(line,8)>61))throw new Error('Invoice quantity exceeds available width');
    const rowHeight=Math.max(row.height+noteLines.length*11,quantityLines.length*11+10);
    if(cursor+rowHeight>height-250)newPage(false);
    text(String(index+1).padStart(2,'0'),margin,cursor,8,referenceFont);
    row.description.forEach((line,i)=>text(line,margin+25.5,cursor+13*i,10.5,i===0?strong:regular));
    noteLines.forEach((line,i)=>text(line,margin+25.5,cursor+row.description.length*13+i*11,9));
    const grooming=!review.ownerOverride&&lines[index]?.label==='Grooming'&&lines[index]?.totalPkr===0;
    if(grooming)fitted('—',418,cursor,61,regular,true);
    else if(quantityLines.length===1)fitted(row.quantity,418,cursor,61,regular,true);
    else quantityLines.forEach((line,i)=>text(line,418-regular.widthOfTextAtSize(line,8),cursor+i*11,8,regular));
    fitted(grooming?'Free':row.unitPrice,481,cursor,63,regular,true);
    fitted(row.amount,right,cursor,96,strong,true);
    cursor+=rowHeight;
  }
  const discountRows=q.discounts.map(item=>{
    const label=supportsPackageLabel&&discountedDogs>0
      ?'30-day package · '+discountedDogs+' '+(discountedDogs===1?'dog':'dogs')+' × '+money(item.amountPkr/discountedDogs)
      :item.label;
    requireGlyphs(label,regular);
    const parts:string[]=[];
    let part='';
    for(const ch of clean(label)){
      if(part&&regular.widthOfTextAtSize(part+ch,8)>148){
        const split=part.lastIndexOf(' ');
        if(split>0){parts.push(part.slice(0,split));part=part.slice(split+1);}
        else {parts.push(part);part='';}
      }
      part+=ch;
    }
    if(part.trim())parts.push(part.trim());
    return {parts,amount:item.amountPkr,height:Math.max(14,parts.length*10+4)};
  });
  const bottom=height-89;
  const fullDiscountHeight=discountRows.reduce((sum,row)=>sum+row.height,0);
  if(cursor+125>bottom)newPage(false,false);
  let totalsTop=Math.max(cursor+10,height-248);
  if(totalsTop+Math.max(110,100+fullDiscountHeight)>bottom)totalsTop=cursor+10;
  let discountIndex=0;
  // Ordinarily every discount fits in the final totals panel. For unusually
  // long owner-entered discounts, repeat the subtotal on continuation pages
  // and carry the remaining discounts forward without shrinking or dropping
  // their descriptions. Payment and the total stay on the final page.
  const plaqueHeight=46;
  const minTotalOffset=approval?48:33;
  let totalOffset=minTotalOffset;
  while(true){
    rect(margin,totalsTop,right-margin,.75,ruleColor);
    const subtotalTop=totalsTop+(approval&&!discountRows.length?36:22);
    text('Subtotal',331,subtotalTop,9.5);
    fitted(money(q.subtotalPkr),right-3,subtotalTop,136,mediumBold,true);
    let discountTop=subtotalTop+13;
    while(discountIndex<discountRows.length){
      const row=discountRows[discountIndex];
      if(discountTop+row.height+58>bottom)break;
      row.parts.forEach((line,i)=>text(line,331,discountTop+i*10,8,regular));
      fitted('−'+money(row.amount),right-3,discountTop,96,mediumBold,true);
      discountTop+=row.height;
      discountIndex++;
    }
    if(discountIndex===discountRows.length){
      totalOffset=discountRows.length?Math.max(minTotalOffset,discountTop-totalsTop+1):minTotalOffset;
      if(totalsTop+totalOffset+plaqueHeight<=bottom)break;
    }
    newPage(false,false);
    totalsTop=cursor+10;
  }
  if(approval){
    let paymentTop=totalsTop+26;
    label('PAY BY BANK TRANSFER',margin,paymentTop);
    paymentTop+=18;
    const paymentValueX=margin+96;
    text('Bank',margin,paymentTop,9); text('HBL',paymentValueX,paymentTop,9,referenceFont);
    const titleLines=wrapped(clean(approval.payment.accountTitle),referenceFont,9,188);
    text('Account title',margin,paymentTop+15,9);
    titleLines.forEach((line,i)=>text(line,paymentValueX,paymentTop+15+i*11,9,referenceFont));
    const extra=(titleLines.length-1)*11;
    text('Account number',margin,paymentTop+30+extra,9); fitted(approval.payment.accountNumber,paymentValueX,paymentTop+30+extra,188,referenceFont);
    text('IBAN',margin,paymentTop+45+extra,9); fitted(approval.payment.iban,paymentValueX,paymentTop+45+extra,188,referenceFont);
  }else {
    const pricing=review.pricingSnapshot?.transport;
    if(pricing){
      const fuelSource=pricing.fuel.source==='fixed'?'owner-fixed rate':'national rate';
      const fuelDate=formatDate(pricing.fuel.effective.slice(0,10)).replace(/ \d{4}$/, '');
      const rule='Transport: '+pricing.km+' km ÷ '+pricing.kmPerLitre+' km/L × PKR '+pricing.fuel.pkrPerLitre
        +'/L ('+fuelSource+', '+fuelDate+') × '+(1+pricing.markupPct/100).toFixed(2)
        +' = '+decimalMoney(pricing.exact)+', rounded up to '+money(pricing.charge)+'.';
      const calculation=wrapped(rule,mono,8,240);
      const boxHeight=Math.max(59.5,29+calculation.length*10);
      const boxTop=totalsTop+totalOffset+plaqueHeight-boxHeight;
      rounded(margin,boxTop,262.4,boxHeight,9,red);
      rounded(margin+1,boxTop+1,260.4,boxHeight-2,8,white);
      text('Calculation',margin+11,boxTop+17,10,mediumBold,red);
      calculation.forEach((line,index)=>text(line,margin+11,boxTop+31+index*10,8,mono));
    }
  }
  const plaqueX=327.6;
  rounded(plaqueX,totalsTop+totalOffset,right-plaqueX,plaqueHeight,9,raven);
  // Use the same approved Raven artwork for the small total plaque, clipped to
  // its rounded silhouette so the texture runs continuously to each edge.
  {
    const x=plaqueX,y=height-(totalsTop+totalOffset+plaqueHeight),w=right-plaqueX,h=plaqueHeight,r=9,k=.55228475*r;
    page.pushOperators(pushGraphicsState(),moveTo(x+r,y),lineTo(x+w-r,y),
      appendBezierCurve(x+w-r+k,y,x+w,y+r-k,x+w,y+r),lineTo(x+w,y+h-r),
      appendBezierCurve(x+w,y+h-r+k,x+w-r+k,y+h,x+w-r,y+h),lineTo(x+r,y+h),
      appendBezierCurve(x+r-k,y+h,x,y+h-r+k,x,y+h-r),lineTo(x,y+r),
      appendBezierCurve(x,y+r-k,x+r-k,y,x+r,y),closePath(),clip(),endPath());
    page.drawPage(headerArt,{x,y,width:w,height:h});
    page.pushOperators(popGraphicsState());
  }
  rect(plaqueX+13.5,totalsTop+totalOffset+plaqueHeight-2.25,22.5,2.25,poppy);
  text(approval?'TOTAL DUE':'TOTAL',plaqueX+13.5,totalsTop+totalOffset+28,8,referenceFont,powder,1.15);
  const total=money(q.totalPkr);
  const totalTracking=-.85;
  const totalSize=[22.5,17,13,11,10,9,8].find(size=>textWidth(total,bold,size,totalTracking)<=117);
  if(!totalSize)throw new Error('Invoice total exceeds available width');
  const totalX=right-13.5-textWidth(total,bold,totalSize,totalTracking);
  text('PKR',totalX-24,totalsTop+totalOffset+31,9.75,mediumBold,powder);
  text(total,totalX,totalsTop+totalOffset+31,totalSize,bold,white,totalTracking);
  const pages=pdf.getPages();
  pages.forEach((target,index)=>{
    target.drawRectangle({x:0,y:0,width,height:69,color:mist});
    const label='PAGE '+String(index+1)+' OF '+String(pages.length);
    drawText(target,label,right-textWidth(label,mono,8,1.15),height-46,8,mono,raven,1.15);
    if(index===pages.length-1){
      const thanks='Thank you for trusting us with '+clean(b.petNames);
      const tracking=-.55, column=width-2*margin-100;
      const variants=[15.75,13,11,9,8].map(size=>({size,lines:wrapped(thanks,bold,size,column,tracking)}));
      const {size,lines}=variants.find(variant=>variant.lines.length<=2)??variants[variants.length-1];
      const lineStep=size+1.25;
      const baseline=Math.min(height-40,height-22-(lines.length-1)*lineStep);
      lines.forEach((line,i)=>drawText(target,line,margin,baseline+i*lineStep,size,bold,raven,tracking));
      const last=lines[lines.length-1];
      drawText(target,'.',margin+textWidth(last,bold,size,tracking)+tracking,
        baseline+(lines.length-1)*lineStep,size,bold,coral);
      drawText(target,'WhatsApp +92 336 0166683 · Instagram @apex.kennel',margin,
        baseline+16+(lines.length-1)*lineStep,8,regular,raven);
    }
  });
  pdf.setTitle(approval?'Apex Kennels | Invoice '+number:b.synthetic?'Apex Kennels | Synthetic preview':'Apex Kennels | Review copy');
  pdf.setSubject(approval?'Issued invoice':'Internal review, not an issued invoice');
  return pdf.save();
}
