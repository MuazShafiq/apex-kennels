/* Owner-only data arrives in the protected HTML; this static script contains no private values. */
(()=>{
  'use strict';
  const byId=id=>document.getElementById(id);
  const correction=byId('correction-dialog');
  if(correction)wireCorrection(correction);
  const root=byId('owner-editor');
  if(root)wireEditor(root);

  function wireCorrection(dialog){
    const trigger=byId('open-correction');
    const form=dialog.querySelector('form');
    const checkStatus=byId('check-correction-status');
    if(typeof dialog.showModal!=='function')return;
    trigger.hidden=false;
    const blocked=byId('correction-blocked');
    const stopQueued=byId('stop-queued-invoice');
    let opener=trigger;
    trigger.onclick=()=>{
      opener=trigger;
      if(stopQueued){
        blocked.hidden=false;
        form.hidden=true;
      }
      dialog.showModal();
    };
    if(stopQueued){
      stopQueued.hidden=false;
      stopQueued.onclick=()=>{
        opener=stopQueued;
        blocked.hidden=true;
        form.hidden=false;
        dialog.showModal();
      };
    }
    dialog.querySelectorAll('[data-close-correction]').forEach(button=>{button.onclick=()=>dialog.close();});
    dialog.addEventListener('close',()=>{
      opener.focus();
      if(form)edit();
    });
    if(checkStatus?.hash)checkStatus.onclick=event=>{
      event.preventDefault();
      dialog.close();
      requestAnimationFrame(()=>document.querySelector(checkStatus.hash)?.focus());
    };
    if(!form)return;
    const entry=byId('correction-entry');
    const review=byId('correction-review');
    const replacement=byId('correction-replacement');
    const replacementFields=[...replacement.querySelectorAll('input')];
    const confirmation=form.elements.confirmed;
    const button=review.querySelector('button[type=submit]');
    function update(){
      const replace=form.elements.kind.value==='replace';
      replacement.hidden=!replace;
      for(const field of replacementFields){
        field.disabled=!replace;
        field.required=replace;
      }
      return replace;
    }
    function edit(){
      review.hidden=true;
      confirmation.checked=false;
      button.disabled=true;
      entry.hidden=false;
      update();
    }
    function focusEntry(){
      edit();
      form.querySelector('input[type=radio]:checked').focus();
    }
    form.querySelectorAll('input[name=kind]').forEach(option=>option.addEventListener('change',update));
    const textFields=[form.elements.reason,form.elements.replacementReference].filter(Boolean);
    for(const field of textFields)field.addEventListener('input',()=>field.setCustomValidity(''));
    byId('review-correction').onclick=()=>{
      const replace=update();
      for(const field of textFields){
        field.setCustomValidity(!field.disabled&&!field.value.trim()?'Enter a value.':'');
      }
      if(!validEntry())return;
      byId('correction-summary').textContent=replace
        ?'Manual Canva replacement '+form.elements.replacementNumber.value
        :'Stop future issuance and delivery.';
      review.querySelector('.correction-reason').textContent=form.elements.reason.value;
      byId('correction-numbering').hidden=!replace;
      review.hidden=false;
      entry.hidden=true;
      review.querySelector('h3').focus();
    };
    // Only the entry stage is being verified; the final acknowledgment lives on the review stage.
    function validEntry(){
      confirmation.disabled=true;
      const valid=form.reportValidity();
      confirmation.disabled=false;
      return valid;
    }
    byId('edit-correction').onclick=focusEntry;
    confirmation.onchange=()=>{button.disabled=!confirmation.checked;};
    form.addEventListener('submit',event=>{
      if(form.hidden||review.hidden||!confirmation.checked)event.preventDefault();
      else button.disabled=true;
    });
  }

  function wireEditor(root){
    const saved=JSON.parse(byId('editor-current').value);
    const defaults=JSON.parse(byId('editor-defaults').value);
    let quote=structuredClone(saved),undo=[],dirty=false,busy=false,pendingAction='edit';
    const approvalForm=document.querySelector('form[action="/staff/invoices/approve"]');
    const approvalButton=approvalForm.querySelector('button[type="submit"]');
    const approvalReason=byId('approve-reason');
    const approvalReady=byId('approve-ready');
    const approvalUnsaved=byId('approve-unsaved');
    const consentFields=['phone','consentedAt','evidence'].map(name=>approvalForm.elements.namedItem(name)).filter(Boolean);
    const canIssue=approvalButton.value==='issue_only';
    const money=n=>n.toLocaleString('en-PK');
    const pkr=n=>'PKR '+money(n);
    const usable=n=>Number.isSafeInteger(n)&&n>=0;
    const rowViews=[];
    const rowList=byId('invoice-rows');
    const discountList=byId('invoice-discounts');
    const editorState=byId('editor-state');
    const pristineState=editorState.className;
    const addLine=byId('add-invoice-row');
    const addDiscount=byId('add-invoice-discount');
    const undoSaved=byId('undo-saved-invoice-edit');
    const undoLocal=byId('undo-invoice-edit');
    const reset=byId('reset-invoice-edit');
    const saveButton=byId('save-invoice-edit');

    function updateApproval(){
      const wantsDelivery=consentFields.some(field=>field.value.trim());
      const hasConsent=consentFields.length>0&&consentFields.every(field=>field.value.trim());
      if(canIssue&&consentFields.length){
        approvalButton.value=hasConsent?'issue_and_send':'issue_only';
        approvalButton.textContent=hasConsent?'Approve & send invoice':'Approve & issue';
        approvalReason.textContent=hasConsent?'WhatsApp agreement recorded for this invoice.':wantsDelivery
          ?'Complete all WhatsApp agreement fields or leave them blank.':'No WhatsApp agreement recorded for this invoice.';
      }
      approvalButton.disabled=dirty||busy||(wantsDelivery&&!hasConsent);
      approvalForm.hidden=dirty;
      approvalUnsaved.hidden=!dirty;
      approvalReady.hidden=dirty||busy||(wantsDelivery&&!hasConsent)||!approvalForm.matches(':valid');
    }
    approvalForm.addEventListener('input',updateApproval);

    const status=message=>{byId('edit-status').textContent=message;};
    function error(message){
      const alert=byId('edit-error');
      alert.textContent=message;
      alert.hidden=false;
      alert.focus();
    }
    function remember(){
      pendingAction='edit';
      undo.push(structuredClone(quote));
      if(undo.length>40)undo.shift();
      byId('edit-error').hidden=true;
      status('Unsaved invoice changes. Save before approval.');
    }
    function action(label,run,icon){
      const button=document.createElement('button');
      button.type='button';
      button.setAttribute('aria-label',label);
      button.title=label;
      const ns='http://www.w3.org/2000/svg';
      const drawing=document.createElementNS(ns,'svg');
      for(const [name,value] of Object.entries({width:'16',height:'16',viewBox:'0 0 24 24',fill:'none',
        stroke:'currentColor','stroke-width':'2.2','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))
        drawing.setAttribute(name,value);
      const path=document.createElementNS(ns,'path');
      path.setAttribute('d',icon);
      drawing.append(path);
      button.append(drawing);
      button.addEventListener('click',run);
      return button;
    }
    function input(row,key,label,type='text'){
      const wrap=document.createElement('label');
      const caption=document.createElement('span');
      caption.textContent=label;
      if(key==='quantity')wrap.dataset.caption='Qty';
      if(key==='unitPricePkr')wrap.dataset.caption='Price';
      const field=document.createElement('input');
      field.type=type;
      field.value=Number.isNaN(row[key])?'':row[key];
      field.required=true;
      if(type==='number'){
        field.min=key==='quantity'?'1':'0';
        field.step='1';
        field.inputMode='numeric';
      }else field.maxLength=160;
      field.addEventListener('input',()=>{
        remember();
        row[key]=type==='number'?(field.value===''?NaN:Number(field.value)):field.value;
        preview();
      });
      wrap.append(caption,field);
      return wrap;
    }
    function focusRow(box,index,action){
      const row=box.children[index];
      const control=action&&row?.querySelector('[data-row-action='+action+']:not(:disabled)');
      (control||row?.querySelector('input')||(box===rowList?addLine:addDiscount)).focus();
    }
    function move(rows,box,index,step){
      const next=index+step;
      if(next<0||next>=rows.length)return;
      remember();
      [rows[index],rows[next]]=[rows[next],rows[index]];
      render();
      focusRow(box,next,step<0?'up':'down');
    }
    function renderRows(rows,box,discount){
      box.replaceChildren();
      const kind=discount?'discount':'line';
      rows.forEach((row,index)=>{
        const item=document.createElement('fieldset');
        item.className='edit-row'+(discount?' discount':'');
        const legend=document.createElement('legend');
        legend.textContent=(discount?'Discount ':'Line ')+(index+1);
        const label=document.createElement('div');
        label.className='edit-label';
        const tag=document.createElement('span');
        label.append(input(row,'label','Description'),tag);
        const number=document.createElement('span');
        number.className='edit-number';
        number.setAttribute('aria-hidden','true');
        number.textContent=String(index+1).padStart(2,'0');
        item.append(legend,number,label);
        if(discount)item.append(input(row,'amountPkr','Discount amount (PKR)','number'));
        else item.append(input(row,'quantity','Quantity','number'),input(row,'unitPricePkr','Unit price (PKR)','number'));
        const total=document.createElement('span');
        total.className='edit-amount';
        const actions=document.createElement('div');
        actions.className='edit-row-actions';
        const up=action('Move '+kind+' '+(index+1)+' up',()=>move(rows,box,index,-1),'m6 15 6-6 6 6');
        const down=action('Move '+kind+' '+(index+1)+' down',()=>move(rows,box,index,1),'m6 9 6 6 6-6');
        const remove=action('Remove '+kind+' '+(index+1),()=>{
          remember();
          rows.splice(index,1);
          render();
          focusRow(box,Math.min(index,rows.length-1));
        },'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13');
        for(const [button,value] of [[up,'up'],[down,'down'],[remove,'remove']])button.dataset.rowAction=value;
        remove.className='delete';
        actions.append(up,down,remove);
        item.append(total,actions);
        box.append(item);
        rowViews.push({row,index,rows,discount,item,tag,total,up,down,remove});
      });
    }
    function sameRow(a,b,discount){
      return a.label===b.label&&(discount?a.amountPkr===b.amountPkr:a.quantity===b.quantity&&a.unitPricePkr===b.unitPricePkr);
    }
    function sameRows(a,b,discount){
      return a.length===b.length&&a.every((row,index)=>sameRow(row,b[index],discount));
    }
    function baselineRows(rows,baseline,discount){
      // Saved overrides contain no line IDs. Match exact rows first, then unique unchanged labels.
      const available=[...baseline];
      const matches=rows.map(row=>{
        const index=available.findIndex(candidate=>sameRow(row,candidate,discount));
        return index===-1?null:available.splice(index,1)[0];
      });
      return matches.map((match,index)=>{
        if(match)return match;
        const label=rows[index].label;
        if(rows.filter(row=>row.label===label).length!==1||available.filter(row=>row.label===label).length!==1)return null;
        return available.splice(available.findIndex(row=>row.label===label),1)[0];
      });
    }
    function totals(subtotal,discount,valid){
      const box=byId('invoice-live-preview');
      if(!valid){
        box.textContent='Enter valid whole amounts. Discounts must not exceed the subtotal.';
        return;
      }
      const total=subtotal-discount;
      const diff=total-defaults.totalPkr;
      const terms=[
        ['Lines',pkr(subtotal),''],['Discounts',(discount?'−':'')+pkr(discount),''],['Final total',pkr(total),'final'],
        ['Calculated estimate',pkr(defaults.totalPkr),''],['Difference',(diff>0?'+':diff<0?'−':'')+pkr(Math.abs(diff)),'variance'+(diff?' changed':'')],
      ];
      const list=document.createElement('dl');
      for(const [label,value,className] of terms){
        const term=document.createElement('dt'),definition=document.createElement('dd');
        term.textContent=label;
        definition.textContent=value;
        if(className==='final')term.className=className;
        definition.className=className;
        list.append(term,definition);
      }
      box.replaceChildren(list);
    }
    function preview(){
      let subtotal=0,discount=0,valid=true;
      const sourceLines=baselineRows(quote.lines,defaults.lines,false);
      const sourceDiscounts=baselineRows(quote.discounts,defaults.discounts,true);
      for(const view of rowViews){
        const row=view.row;
        const source=(view.discount?sourceDiscounts:sourceLines)[view.index];
        const rowTotal=view.discount?row.amountPkr:row.quantity*row.unitPricePkr;
        const rowValid=usable(rowTotal)&&(view.discount||usable(row.unitPricePkr)&&Number.isSafeInteger(row.quantity)&&row.quantity>=1);
        if(!rowValid||!row.label.trim()||row.label.length>160)valid=false;
        if(view.discount)discount+=rowTotal;
        else subtotal+=rowTotal;
        view.total.textContent=rowValid?(view.discount?'−':'')+money(rowTotal):'—';
        const calculated=source&&sameRow(row,source,view.discount);
        view.tag.className='edit-tag '+(!source?'owner':calculated?'info':'warn');
        view.tag.textContent=source
          ?(calculated?'Calculated · ':'Edited · was ')+(view.discount?money(source.amountPkr):money(source.quantity)+' × '+money(source.unitPricePkr))
          :view.discount?'Owner discount':'Owner line';
        view.up.disabled=busy||view.index===0;
        view.down.disabled=busy||view.index===view.rows.length-1;
        view.remove.disabled=busy;
        view.item.querySelectorAll('input').forEach(field=>{field.readOnly=busy;});
      }
      const total=subtotal-discount;
      valid=valid&&usable(subtotal)&&usable(discount)&&usable(total);
      dirty=pendingAction==='reset'||!sameRows(quote.lines,saved.lines,false)||!sameRows(quote.discounts,saved.discounts,true);
      totals(subtotal,discount,valid);
      editorState.textContent=dirty?'Unsaved changes':editorState.dataset.savedLabel;
      editorState.className=dirty?'invoice-chip warn':pristineState;
      byId('editor-actions').hidden=!dirty;
      reset.hidden=!dirty;
      byId('edit-total').textContent=valid?pkr(total):'';
      updateApproval();
      for(const button of [addLine,addDiscount,reset,undoSaved].filter(Boolean))button.disabled=busy;
      saveButton.disabled=busy||!valid||!dirty;
      undoLocal.disabled=busy||!undo.length;
    }
    function render(){
      rowViews.length=0;
      renderRows(quote.lines,rowList,false);
      renderRows(quote.discounts,discountList,true);
      preview();
    }
    async function save(action=pendingAction){
      if(busy)return;
      busy=true;
      preview();
      byId('edit-error').hidden=true;
      status('Saving invoice changes…');
      try{
        const result=await fetch('/staff/invoices/edit',{
          method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
          body:new URLSearchParams({id:root.dataset.booking,revision:root.dataset.revision,
            rows:JSON.stringify({lines:quote.lines,discounts:quote.discounts}),editAction:action,confirmed:'true'}),
        });
        const data=await result.json();
        if(!result.ok)throw new Error(data.error||'Could not save invoice changes');
        location.reload();
      }catch(e){
        busy=false;
        preview();
        error(e.message||'Could not save. Your unsaved edits are still here.');
        status('Not saved. Your edits are preserved.');
      }
    }
    addLine.onclick=()=>{
      if(quote.lines.length>=60)return error('Use at most 60 invoice lines.');
      remember();
      quote.lines.push({label:'Custom charge',quantity:1,unitPricePkr:0});
      render();
      focusRow(rowList,quote.lines.length-1);
    };
    addDiscount.onclick=()=>{
      if(quote.discounts.length>=20)return error('Use at most 20 discounts.');
      remember();
      quote.discounts.push({label:'Owner discount',amountPkr:0});
      render();
      focusRow(discountList,quote.discounts.length-1);
    };
    undoLocal.onclick=()=>{
      if(!undo.length)return;
      quote=undo.pop();
      pendingAction='edit';
      render();
      status(dirty?'Edit undone. Save before approval.':'Edits undone. The saved invoice is ready for approval.');
      if(!dirty)addLine.focus();
    };
    reset.onclick=()=>{
      remember();
      quote=structuredClone(defaults);
      pendingAction='reset';
      render();
      status(dirty?'Calculated defaults restored locally. Save to keep them.':'Calculated defaults already match this saved revision.');
      (dirty?saveButton:addLine).focus();
    };
    saveButton.onclick=()=>save();
    if(undoSaved)undoSaved.onclick=()=>{
      if(!dirty||confirm('Discard unsaved changes and undo the last saved edit?'))save('undo');
    };
    addEventListener('beforeunload',event=>{
      if(dirty&&!busy){
        event.preventDefault();
        event.returnValue='';
      }
    });
    render();
  }
})();
