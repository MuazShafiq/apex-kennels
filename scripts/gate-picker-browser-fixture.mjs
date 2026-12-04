/** Browser-only helpers. These never change the deployed picker or API. */
export async function waitForBrowser(page,predicate,timeout=10000){
  const deadline=Date.now()+timeout;
  while(Date.now()<deadline){
    if(await page.evaluate(predicate))return;
    await new Promise(resolve=>setTimeout(resolve,40));
  }
  throw Error('Browser state timed out: '+String(predicate));
}

export async function revealPinInput(page,prefix=''){
  const toggle=page.locator('[aria-controls="'+prefix+'maps-link-row"]');
  if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
}

export async function confirmExactPin(page,value,prefix=''){
  await revealPinInput(page,prefix);
  await pastePin(page.locator('#'+prefix+'maps-link'),value);
  const inlineConfirm=page.locator('#'+prefix+'confirm-gate:visible');
  const mapConfirm=page.locator('#map-confirm:enabled:visible');
  await inlineConfirm.or(mapConfirm).waitFor({state:'visible'});
  if(await inlineConfirm.isVisible())await inlineConfirm.click();
  else await mapConfirm.click();
  await page.locator('#'+prefix+'gate-card.ok').waitFor({state:'visible'});
}

export async function pastePin(input,value){
  await input.evaluate((field,text)=>{
    field.focus();
    field.value=text;
    field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertFromPaste',data:text}));
  },value);
}

// Replaces only the locally hosted map-library script. The app, selection
// lifecycle and DOM remain real. Separate checks exercise real MapLibre.
export async function stubMapLibrary(page){
  await page.route('**/*maplibre*.js',route=>{
    if(route.request().url().includes('worker'))return route.fulfill({contentType:'application/javascript',body:''});
    return route.fulfill({contentType:'application/javascript',body:`
      window.__syntheticMaps=[];
      class SyntheticMap {
        constructor(options){
          this.options=options;this.center={lng:options.center[0],lat:options.center[1]};this.zoom=options.zoom;this.events={};
          this.touchZoomRotate={disableRotation(){}};
          this.canvas=document.createElement('canvas');this.canvas.tabIndex=0;
          this.canvas.setAttribute('aria-label','Map');
          (typeof options.container==='string'?document.getElementById(options.container):options.container).append(this.canvas);
          this.canvas.addEventListener('keydown',event=>{
            if(event.key==='+'){event.preventDefault();this.zoom++;this.panTo([this.center.lng,this.center.lat]);return;}
            if(!event.key.startsWith('Arrow'))return;
            event.preventDefault();this.panTo([this.center.lng+(event.key==='ArrowRight'?.001:event.key==='ArrowLeft'?-.001:0),
              this.center.lat+(event.key==='ArrowUp'?.001:event.key==='ArrowDown'?-.001:0)]);
          });
          window.__syntheticMaps.push(this);setTimeout(()=>{this.emit('style.load');this.emit('render');},0);
        }
        on(name,fn){(this.events[name]??=[]).push(fn);return this;}
        once(name,fn){const once=(...args)=>{this.off(name,once);fn(...args);};return this.on(name,once);}
        off(name,fn){this.events[name]=(this.events[name]??[]).filter(x=>x!==fn);return this;}
        emit(name,data={}){for(const fn of this.events[name]??[])fn(data);}
        getCenter(){return {...this.center};}
        getZoom(){return this.zoom;}
        getCanvas(){return this.canvas;}
        getContainer(){return this.canvas.parentElement;}
        loaded(){return true;}
        isStyleLoaded(){return true;}
        resize(){return this;}
        stop(){return this;}
        getStyle(){return {sources:{}};}
        triggerRepaint(){setTimeout(()=>this.emit('idle'),0);return this;}
        addControl(){return this;}
        remove(){this.canvas.remove();}
        panTo(center,event={}){this.emit('movestart',event);this.center={lng:center[0],lat:center[1]};this.emit('move',event);this.emit('moveend',event);this.triggerRepaint();return this;}
        jumpTo(options,event){if(options.zoom!==undefined)this.zoom=options.zoom;return this.panTo(options.center,event);}
        easeTo(options){return this.panTo(options.center);}
        flyTo(options){return this.panTo(options.center);}
        setCenter(center){return this.panTo(center);}
        setMaxBounds(){return this;}
      }
      window.maplibregl={Map:SyntheticMap,NavigationControl:class{},AttributionControl:class{},supported:()=>true,
        setWorkerUrl(url){this.workerUrl=url;}};
    `});
  });
}

export async function moveSyntheticMap(page,latitude,longitude){
  await waitForBrowser(page,()=>window.__syntheticMaps?.length>0);
  await page.evaluate(({latitude,longitude})=>{
    const map=window.__syntheticMaps?.at(-1);
    if(!map)throw Error('Synthetic map was not constructed');
    map.jumpTo({center:[longitude,latitude],zoom:17});
  },{latitude,longitude});
}


export function futureBookingDate(daysFromToday){
  return new Date(Date.now()+daysFromToday*86400000).toISOString().slice(0,10);
}

export async function fillBookingThroughDog(page){
  await page.locator('[name="startDate"]').fill(futureBookingDate(10));
  await page.locator('[name="endDate"]').fill(futureBookingDate(12));
  await page.locator('label.card:has([name="cameraCageRequested"][value="no"])').click();
  await page.locator('[data-next="1"]').click();
  await page.locator('[name="petName"]').fill('APEX SYNTHETIC CANARY DOG');
  await page.locator('[name="breed"]').fill('Synthetic mixed breed');
  await page.locator('label:has([name="gender"][value="Female"])').click();
  await page.locator('[name="age"]').fill('2 years');
  await page.locator('label:has([name="vaccinationStatus"][value="Fully vaccinated and booster is up to date"])').click();
  await page.locator('label:has([name="distemperHistory"][value="No"])').click();
  await page.locator('[data-next="2"]').click();
  await page.locator('#booking-step-3').waitFor({state:'visible'});
}

export async function fillBookingCareAndContact(page,additionalDogPrefix){
  await page.locator('[data-next="3"]').click();
  for(const key of ['friendly','fears','climber','foodSensitivities','barksExcessively','allergies','biteHistory','medicalConditions']){
    await page.locator('label:has([name="trait_'+key+'"][value="No"])').click();
    if(additionalDogPrefix){
      const answer=key==='allergies'?'Yes':'No';
      await page.locator('label:has([name="'+additionalDogPrefix+'trait_'+key+'"][value="'+answer+'"])').click();
    }
  }
  await page.locator('[data-next="4"]').click();
  await page.locator('[name="customerName"]').fill('APEX CANARY BROWSER TEST');
  await page.locator('[name="phone"]').fill('03000000000');
  await page.locator('[name="ownerAddress"]').fill('Synthetic gate, not a customer address');
  await page.locator('[name="emergencyContactPhone"]').fill('03000000001');
  await page.locator('[name="termsAccepted"]').check();
}
