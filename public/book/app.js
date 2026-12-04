import { validPublicCard } from '/site/v106/current-rates.js';
import { mountPlaqueLighting } from '/site/v106/plaque.js';

(function(){
  'use strict';
  const $=(selector,parent=document)=>parent.querySelector(selector);
  const $$=(selector,parent=document)=>[...parent.querySelectorAll(selector)];
  const form=document.getElementById('booking');
  const pickupRequested=document.getElementById('transport-pickup');
  const dropoffRequested=document.getElementById('transport-dropoff');
  const noTransport=document.getElementById('transport-none');
  const pickupPanel=document.getElementById('pickup-location');
  const dropoffReuse=document.getElementById('dropoff-reuse');
  const sameDropoff=document.getElementById('same-dropoff');
  const message=document.getElementById('message');
  const submit=document.getElementById('submit');
  const preview=document.getElementById('preview');

  const dropoffPanel=document.getElementById('dropoff-location');
  const SERVICE_BOUNDS=[[72.81,33.43],[73.30,33.84]];
  const locationErrors={
    OUT_OF_SERVICE_AREA:'That spot is outside Islamabad and Rawalpindi. We can’t offer transport there.',
    NOT_EXACT_PIN:'That link has no exact pin. Choose on the map instead.',
    LINK_UNAVAILABLE:'We couldn’t open that link. Choose on the map instead.',
    UNSUPPORTED_LINK:'Paste a Google Maps link or coordinates, or choose on the map.'
  };
  const locationMessages={
    network:'We couldn’t check that link. Try again, or choose on the map.',
    gpsDenied:'Location is off. Choose on the map instead.',
    gpsNone:'We couldn’t find your location. Choose on the map instead.',
    mapDown:'The map didn’t load. Use your location or paste a Maps link.',
    mapDownPin:'The map didn’t load. Check this pin, then confirm it.'
  };
  const mapPinSource='Placed on our map';
  const coordinatesOf=({latitude,longitude})=>latitude.toFixed(5)+', '+longitude.toFixed(5);
  let requestId=crypto.randomUUID();
  const traitNames=['friendly','fears','climber','foodSensitivities','barksExcessively','allergies','biteHistory','medicalConditions'];
  let challenge=null,turnstileId=null,sending=false;

  function showMessage(text){
    message.textContent=text;
    message.hidden=false;
  }
  // Map the two independent controls onto the existing validated API contract.
  function transportChoice(){
    if(pickupRequested.checked&&dropoffRequested.checked)return 'both';
    if(pickupRequested.checked)return 'pickup';
    if(dropoffRequested.checked)return 'dropoff';
    return 'none';
  }
  function inServiceArea(latitude,longitude){
    return Number.isFinite(latitude)&&Number.isFinite(longitude)&&
      latitude>=SERVICE_BOUNDS[0][1]&&latitude<=SERVICE_BOUNDS[1][1]&&
      longitude>=SERVICE_BOUNDS[0][0]&&longitude<=SERVICE_BOUNDS[1][0];
  }
  function explicitCoordinates(value){
    const pair=value.match(/^(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/);
    return pair?{latitude:Number(pair[1]),longitude:Number(pair[2])}:null;
  }
  function locationControl(prefix){
    const title=prefix?'Drop-off':'Pickup';
    const byId=name=>document.getElementById(prefix+name);
    const panel=prefix?dropoffPanel:pickupPanel;
    const input=byId('maps-link');
    const linkRow=byId('maps-link-row');
    const paste=$('[data-paste]',panel);
    const status=byId('coordinate-status');
    const locate=byId('locate');
    const choose=byId('choose-map');
    const adjust=byId('adjust-pin');
    const confirm=byId('confirm-gate');
    const change=byId('change-gate');
    const card=byId('gate-card');
    const state=byId('gate-state');
    const coordinates=byId('gate-coordinates');
    const source=byId('gate-source');
    const methods=$('[data-g-pick]',panel);
    const current=$('[data-keep]',panel);
    const keep=$('[data-keep-btn]',current);
    // Updates use a separate draft. The saved pin stays in use until confirmation.
    let point=null, waiting=null, replacing=false, mapUnavailable=false;
    let requestVersion=0, uncommitted=false, pastePending=false;
    function setStatus(text='',tone,fromLink=false){
      if(status.textContent!==text)status.textContent=text;
      if(text&&tone)status.dataset.tone=tone;else delete status.dataset.tone;
      if(tone==='err'&&fromLink)input.setAttribute('aria-invalid','true');
      else if(!panel.classList.contains('bad'))input.removeAttribute('aria-invalid');
    }
    function render(){
      const shown=waiting||(replacing?null:point);
      methods.hidden=!!shown;
      current.hidden=!replacing;
      if(replacing)$('[data-keep-co]',current).textContent=coordinatesOf(point);
      card.hidden=!shown;
      card.classList.toggle('ok',!!shown&&!waiting);
      if(shown){
        source.textContent=shown.source;
        coordinates.textContent=coordinatesOf(shown);
      }
      confirm.hidden=!waiting;
      adjust.hidden=!shown||!!waiting||mapUnavailable;
      state.textContent=point?'Confirmed':waiting?'To confirm':'Not set';
      state.classList.toggle('ok',!!point);
      state.classList.toggle('warn',!point&&!!waiting);
      updateSummary();
    }
    function showLink(open){
      linkRow.hidden=!open;
      paste.setAttribute('aria-expanded',String(open));
    }
    function resetLink(){
      input.value='';
      uncommitted=false;
      showLink(false);
    }
    function clearWaiting(){
      waiting=null;
      setStatus();
      render();
    }
    function commit(pin){
      point={...pin,latitude:Math.round(pin.latitude*1e7)/1e7,longitude:Math.round(pin.longitude*1e7)/1e7};
      waiting=null;
      replacing=false;
      resetLink();
      if(panel.classList.contains('bad'))setError(panel,'');
      setStatus(title+' location confirmed.','ok');
      render();
    }
    function focusCard(){
      card.focus({preventScroll:true});
    }
    const control={
      name:title.toLowerCase(),title,panel,point:()=>point&&{latitude:point.latitude,longitude:point.longitude},candidate:()=>waiting,
      focus:()=> (waiting?confirm:point&&!replacing?card:choose).focus(),
      cancelPending(){
        requestVersion++;
        if(status.dataset.tone==='busy')setStatus();
      },
      reset(){
        requestVersion++;
        point=null;
        replacing=false;
        resetLink();
        clearWaiting();
      },
      mapAvailable(){
        if(!mapUnavailable)return;
        mapUnavailable=false;
        render();
      },
      mapFailed(initial,opener){
        mapUnavailable=true;
        const canConfirm=initial&&opener!==adjust;
        if(canConfirm)waiting=initial;
        render();
        setStatus(canConfirm?locationMessages.mapDownPin:locationMessages.mapDown,'err');
        (canConfirm?confirm:opener===adjust?card:opener).focus({preventScroll:true});
      },
      commit,
      focusCard
    };
    function begin(){
      gateMap.closeFor(control);
      return {version:++requestVersion,intent:gateMap.userIntent(control)};
    }
    function isCurrent({version,intent}){
      return version===requestVersion&&gateMap.hasIntent(intent)&&!panel.closest('[hidden]');
    }
    function pinToMap(latitude,longitude,source,opener,intent,accuracy){
      if(!inServiceArea(latitude,longitude)){
        setStatus(locationErrors.OUT_OF_SERVICE_AREA,'err',opener===input);
        return;
      }
      setStatus();
      gateMap.open(control,opener,{latitude,longitude,source,accuracy},intent);
    }
    choose.addEventListener('click',()=>{
      begin();uncommitted=false;clearWaiting();
      gateMap.open(control,choose);
    });
    adjust.addEventListener('click',()=>{
      begin();setStatus();
      gateMap.open(control,adjust,point);
    });
    change.addEventListener('click',()=>{
      begin();resetLink();replacing=!!point;clearWaiting();
      choose.focus();
    });
    keep.addEventListener('click',()=>{
      begin();resetLink();replacing=false;clearWaiting();
      focusCard();
    });
    confirm.addEventListener('click',()=>{
      if(!waiting)return;
      commit(waiting);focusCard();
    });
    paste.addEventListener('click',()=>{
      const open=linkRow.hidden;
      if(!open){
        begin();uncommitted=false;setStatus();
      }
      showLink(open);
      if(open)input.focus();
    });
    async function resolve(value,request){
      try{
        const response=await fetch('/api/book/location',{method:'POST',credentials:'omit',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({link:value})});
        const data=await response.json();
        if(!isCurrent(request))return;
        if(!response.ok||!Number.isFinite(data.latitude)||!Number.isFinite(data.longitude)){
          const code=data?.code;
          const error=Object.hasOwn(locationErrors,code)?locationErrors[code]:response.ok?locationErrors.NOT_EXACT_PIN:locationErrors.UNSUPPORTED_LINK;
          setStatus(error,'err',true);
          return;
        }
        pinToMap(data.latitude,data.longitude,'From your Maps link',input,request.intent);
      }catch{
        if(isCurrent(request))setStatus(locationMessages.network,'err',true);
      }
    }
    function readInput(){
      if(!uncommitted)return;
      uncommitted=false;
      const request=begin(),value=input.value.trim();
      if(!value){setStatus();return;}
      const pair=explicitCoordinates(value);
      if(pair){
        pinToMap(pair.latitude,pair.longitude,'From your coordinates',input,request.intent);
        return;
      }
      setStatus('Checking your link…','busy');
      void resolve(value,request);
    }
    input.addEventListener('paste',()=>{
      pastePending=true;
      setTimeout(()=>{pastePending=false;},0);
    });
    input.addEventListener('input',event=>{
      const pasted=pastePending||event.inputType==='insertFromPaste';
      pastePending=false;
      begin();
      uncommitted=true;
      setStatus();
      if(pasted)readInput();
    });
    input.addEventListener('keydown',event=>{
      if(event.key!=='Enter'||event.isComposing)return;
      event.preventDefault();
      readInput();
    });
    input.addEventListener('change',readInput);
    locate.addEventListener('click',()=>{
      const request=begin();
      uncommitted=false;input.value='';
      if(!navigator.geolocation){setStatus(locationMessages.gpsNone,'err');return;}
      setStatus('Finding your location…','busy');
      navigator.geolocation.getCurrentPosition(result=>{
        if(!isCurrent(request))return;
        const {latitude,longitude,accuracy}=result.coords;
        pinToMap(latitude,longitude,'Your location',locate,request.intent,accuracy);
      },error=>{
        if(isCurrent(request))setStatus(error?.code===1?locationMessages.gpsDenied:locationMessages.gpsNone,'err');
      },{enableHighAccuracy:true,timeout:12000,maximumAge:0});
    });
    return control;
  }
  const pickup=locationControl('');
  const dropoff=locationControl('dropoff-');
  // One local, pinned CSP build and one hosted basemap, loaded only on demand.
  const gateMap=(function(){
    const panel=document.getElementById('gate-picker');
    const title=document.getElementById('gate-picker-title');
    const status=document.getElementById('map-status');
    const loading=document.getElementById('map-loading');
    const coordinate=document.getElementById('map-coordinate');
    const zoomLevel=document.getElementById('map-zoom-level');
    const confirm=document.getElementById('map-confirm');
    const confirmLabel=document.getElementById('map-confirm-label');
    const closeButton=document.getElementById('map-close');
    const mapStyle='https://tiles.openfreemap.org/styles/liberty';
    let active=null,map=null,library=null,ready=false,positioning=false,loadTimer=null,openVersion=0,intentVersion=0;
    function loadLibrary(){
      if(window.maplibregl)return Promise.resolve();
      if(library)return library;
      if(!document.getElementById('gate-map-css')){
        const css=document.createElement('link');css.id='gate-map-css';css.rel='stylesheet';css.href='/book/vendor/maplibre-gl-5.6.1.css';document.head.append(css);
      }
      library=new Promise((resolve,reject)=>{
        const script=document.createElement('script');script.src='/book/vendor/maplibre-gl-5.6.1.js';
        const timeout=setTimeout(()=>{script.remove();reject(new Error('map timeout'));},12000);
        script.onload=()=>{clearTimeout(timeout);window.maplibregl?resolve():reject(new Error('map unavailable'));};
        script.onerror=()=>{clearTimeout(timeout);script.remove();reject(new Error('map unavailable'));};
        document.head.append(script);
      }).catch(error=>{library=null;throw error;});
      return library;
    }
    function mapPoint(){
      if(!map)return null;
      const {lat:latitude,lng:longitude}=map.getCenter();
      return {latitude,longitude};
    }
    function updateText(element,value){
      if(element.textContent!==value)element.textContent=value;
    }
    function update(){
      if(!active)return;
      const point=mapPoint();
      const zoom=map?.getZoom()??0;
      const inBounds=!!point&&inServiceArea(point.latitude,point.longitude);
      const closeEnough=zoom>=16;
      confirm.disabled=!ready||active.moving||!inBounds||!closeEnough;
      loading.hidden=ready;
      coordinate.hidden=zoomLevel.hidden=!ready;
      if(ready){
        updateText(coordinate,coordinatesOf(point));
        updateText(zoomLevel,closeEnough?'Street level':zoom>=13?'Neighbourhood: zoom in':'Area view: zoom in');
      }
      status.classList.toggle('warn',ready&&(!closeEnough||!inBounds));
      if(!ready){updateText(status,'Loading map…');return;}
      if(!inBounds){updateText(status,'Outside Islamabad and Rawalpindi.');return;}
      if(!closeEnough){updateText(status,'Zoom in closer.');return;}
      if(active.moved){updateText(status,'Check the pin, then confirm.');return;}
      const initial=active.initial;
      const source=initial?.source;
      const accuracy=Number.isFinite(initial?.accuracy)?' · within about '+Math.max(1,Math.round(initial.accuracy))+' m':'';
      updateText(status,source?source+accuracy+'. Check the pin, then confirm.':'Move the map under the pin, or tap the spot.');
    }
    function close(restoreFocus=true){
      const closing=active;
      active=null;
      openVersion++;
      if(panel.open)panel.close();
      document.body.classList.remove('gate-map-open');
      if(restoreFocus)closing?.opener.focus({preventScroll:true});
    }
    function fail(){
      clearTimeout(loadTimer);
      map?.remove();
      map=null;ready=false;
      if(!active)return;
      const {control,initial,opener}=active;
      close(false);
      control.mapFailed(initial,opener);
    }
    function position(){
      positioning=true;
      map.stop();
      const pin=active.initial;
      map.resize();
      map.jumpTo({center:pin?[pin.longitude,pin.latitude]:[73.06,33.65],zoom:pin?17:11.5});
      active.center=mapPoint();
      positioning=false;
      map.triggerRepaint();update();
    }
    async function open(control,opener,initial=null,intent){
      if(control.panel.closest('[hidden]')||(intent!==undefined&&intent!==intentVersion))return;
      close(false);
      active={control,opener,initial,moved:false,moving:false,center:null};
      title.textContent=control.title+' location';
      confirmLabel.textContent='Confirm '+control.name+' location';
      panel.showModal();
      document.body.classList.add('gate-map-open');
      closeButton.focus();
      const thisOpen=++openVersion;update();
      try{
        await loadLibrary();
        if(thisOpen!==openVersion||control.panel.closest('[hidden]'))return;
        if(!map){
          window.maplibregl.setWorkerUrl('/book/vendor/maplibre-gl-csp-worker-5.6.1.js');
          // Check the pin against the service area, not the viewport. MapLibre
          // viewport bounds would shift an exact pin close to the area's edge.
          map=new window.maplibregl.Map({
            container:'map-canvas',style:mapStyle,center:[73.06,33.65],zoom:11.5,
            minZoom:9,maxZoom:20,attributionControl:false,dragRotate:false,pitchWithRotate:false
          });
          map.touchZoomRotate.disableRotation();
          map.addControl(new window.maplibregl.NavigationControl({showCompass:false}),'top-right');
          map.getCanvas().setAttribute('aria-label','Location map. Use arrow keys to move and plus or minus to zoom.');
          // A rendered style makes the controls usable while remaining tiles load.
          map.once('style.load',()=>map.once('render',()=>{
            ready=true;clearTimeout(loadTimer);pickup.mapAvailable();dropoff.mapAvailable();update();
          }));
          map.on('webglcontextlost',fail);
          loadTimer=setTimeout(fail,12000);
          map.on('movestart',event=>{
            if(positioning||!active||(!event.originalEvent&&!event.locationSelection))return;
            active.moving=true;
            update();
          });
          map.on('moveend',()=>{
            if(positioning||!active)return;
            const point=mapPoint();
            if(!active.center||Math.abs(point.latitude-active.center.latitude)>1e-8||Math.abs(point.longitude-active.center.longitude)>1e-8)active.moved=true;
            active.center=point;
            active.moving=false;
            update();
          });
          map.on('click',event=>map.jumpTo({center:[event.lngLat.lng,event.lngLat.lat]},{locationSelection:true}));
        }
        position();
        if(document.activeElement===closeButton)map.getCanvas().focus({preventScroll:true});
      }catch{if(thisOpen===openVersion)fail();}
    }
    // MapLibre can retain an errored tile for the current view. Retry visible
    // sources on reconnection while preserving the view and location selection.
    window.addEventListener('online',()=>{
      if(!ready||!map)return;
      for(const source of Object.keys(map.getStyle().sources))map.refreshTiles(source);
    });
    closeButton.addEventListener('click',()=>close());
    panel.addEventListener('click',event=>{
      if(event.target!==panel)return;
      const bounds=panel.getBoundingClientRect();
      if(event.clientX<bounds.left||event.clientX>bounds.right||event.clientY<bounds.top||event.clientY>bounds.bottom)close();
    });
    panel.addEventListener('cancel',event=>{event.preventDefault();close();});
    panel.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();close();}});
    confirm.addEventListener('click',()=>{
      if(confirm.disabled||!active)return;
      const {control,initial,moved}=active;
      const point=mapPoint();
      if(!point||!inServiceArea(point.latitude,point.longitude))return;
      control.commit({...point,source:moved||!initial?mapPinSource:initial.source});
      close(false);
      control.focusCard();
    });
    return {
      open,
      userIntent(control){
        (control===pickup?dropoff:pickup).cancelPending();
        return ++intentVersion;
      },
      hasIntent:intent=>intent===intentVersion,
      closeFor:control=>{if(active?.control===control)close(false);},
      closeHidden:()=>{if(active?.control.panel.closest('[hidden]'))close(false);}
    };
  })();
  function displayTransport(){
    const pickupOn=pickupRequested.checked,dropoffOn=dropoffRequested.checked;
    pickupPanel.hidden=!pickupOn;
    dropoffReuse.hidden=!(pickupOn&&dropoffOn);
    dropoffPanel.hidden=!dropoffOn||(pickupOn&&sameDropoff.checked);
    if(pickupPanel.hidden)pickup.cancelPending();
    if(dropoffPanel.hidden)dropoff.cancelPending();
    gateMap.closeHidden();
    updateSummary();
  }
  pickupRequested.addEventListener('change',()=>{
    if(pickupRequested.checked){
      noTransport.checked=false;
      // If a drop-off-only customer already chose a pin, retain it when
      // they add pickup instead of silently overwriting that choice.
      if(dropoffRequested.checked&&dropoff.point())sameDropoff.checked=false;
    }
    displayTransport();
  });
  dropoffRequested.addEventListener('change',()=>{
    if(dropoffRequested.checked){
      noTransport.checked=false;
      if(pickupRequested.checked)sameDropoff.checked=!dropoff.point();
    }
    displayTransport();
  });
  noTransport.addEventListener('change',()=>{
    if(noTransport.checked){
      pickupRequested.checked=false;
      dropoffRequested.checked=false;
    }
    displayTransport();
  });
  sameDropoff.addEventListener('change',displayTransport);

  function field(data,name){return String(data.get(name)||'').trim();}
  function optional(data,name){return field(data,name)||undefined;}
  const extraDogs=[];
  let dogSequence=0,removedDog=null;
  const dogBody=$('#booking-step-2');
  const careBody=$('#booking-step-4');
  const dogGrid=$('.grid',dogBody);
  const primaryCare=$('.dog-care',careBody);
  const primaryCareHeading=$('h3',primaryCare);
  const cageField=$('[data-f="cameraCageRequested"]');
  const addDog=document.createElement('button');
  addDog.type='button';
  addDog.className='back add-dog';
  addDog.textContent='Add another dog';
  dogBody.insertBefore(addDog,$('.nav-row',dogBody));

  function cloneDogFields(template,prefix){
    const clone=template.cloneNode(true);
    for(const node of [clone,...$$('[id], [for], [name], [data-f], [aria-describedby], [aria-labelledby]',clone)]){
      for(const attr of ['id','for','name','data-f','aria-describedby','aria-labelledby']){
        if(node.hasAttribute(attr))node.setAttribute(attr,node.getAttribute(attr).split(/\s+/).map(value=>prefix+value).join(' '));
      }
    }
    for(const node of $$('.f-err',clone)){node.removeAttribute('id');node.hidden=true;node.textContent='';}
    for(const node of $$('.bad',clone))node.classList.remove('bad');
    for(const input of $$('input,textarea',clone)){
      if(input.type==='radio')input.checked=false;
      else input.value='';
      input.removeAttribute('aria-invalid');
      const descriptions=(input.getAttribute('aria-describedby')||'').split(' ').filter(value=>value&&!value.includes('booking-error-'));
      if(descriptions.length) input.setAttribute('aria-describedby',descriptions.join(' '));
      else input.removeAttribute('aria-describedby');
    }
    return clone;
  }

  function refreshDogs(data=new FormData(form)){
    primaryCareHeading.textContent=field(data,'petName')||'Dog 1';
    extraDogs.forEach(({prefix,heading,careHeading},index)=>{
      heading.textContent='Dog '+(index+2);
      careHeading.textContent=field(data,prefix+'petName')||heading.textContent;
    });
    addDog.disabled=extraDogs.length>=3;
  }

  function clearDogUndo(){
    if(!removedDog)return;
    clearTimeout(removedDog.timer);
    removedDog.row.remove();
    removedDog=null;
  }

  function removeDog(dog,remove){
    clearDogUndo();
    const {prefix,identity,care}=dog;
    const index=extraDogs.indexOf(dog);
    const name=field(new FormData(form),prefix+'petName')||'Dog '+(index+2);
    const careAfter=care.nextSibling;
    const row=document.createElement('div');
    row.className='dog-undo';
    row.innerHTML='<span class="dog-undo-text" role="status"><span class="dog-undo-tag" aria-hidden="true"></span><span><b></b> removed from this request.</span></span>'
      +'<button type="button" class="dog-undo-button"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>Undo</button>'
      +'<i class="dog-undo-progress" aria-hidden="true"></i>';
    $('.dog-undo-tag',row).textContent='DOG '+(index+2);
    $('b',row).textContent=name;
    const button=$('button',row);
    button.setAttribute('aria-label','Undo removal of '+name);
    extraDogs.splice(index,1);
    identity.replaceWith(row);
    care.remove();
    refreshDogs();
    updateSummary();
    showErrors(1,{});
    const removal={row,remaining:12000,started:0,timer:null};
    removedDog=removal;
    function pause(){
      if(removal.timer===null)return;
      clearTimeout(removal.timer);
      removal.timer=null;
      removal.remaining-=performance.now()-removal.started;
    }
    function resume(){
      if(removedDog!==removal||removal.timer!==null||row.matches(':hover,:focus-within'))return;
      removal.started=performance.now();
      removal.timer=setTimeout(clearDogUndo,Math.max(0,removal.remaining));
    }
    row.addEventListener('mouseenter',pause);
    row.addEventListener('focusin',pause);
    row.addEventListener('mouseleave',resume);
    row.addEventListener('focusout',()=>queueMicrotask(resume));
    button.addEventListener('click',()=>{
      row.before(identity);
      careBody.insertBefore(care,careAfter);
      extraDogs.splice(index,0,dog);
      clearDogUndo();
      updateSummary();
      remove.focus();
    });
    resume();
    button.focus();
  }

  addDog.addEventListener('click',()=>{
    if(extraDogs.length>=3)return;
    clearDogUndo();
    const prefix='dog'+(++dogSequence)+'-';
    const identity=document.createElement('section');
    const care=cloneDogFields(primaryCare,prefix);
    identity.className='extra-dog';
    const heading=document.createElement('h3');
    const careHeading=$('h3',care);
    const remove=document.createElement('button');
    remove.type='button';
    remove.className='back';
    remove.textContent='Remove dog';
    const grid=cloneDogFields(dogGrid,prefix);
    grid.append(cloneDogFields(cageField,prefix));
    identity.append(heading,grid,remove);
    dogBody.insertBefore(identity,addDog);
    careBody.insertBefore(care,$('.nav-row',careBody));
    const dog={prefix,identity,care,heading,careHeading};
    extraDogs.push(dog);
    remove.addEventListener('click',()=>removeDog(dog,remove));
    refreshDogs();
    updateSummary();
    $('input',grid).focus();
  });

  function dogCare(data,prefix=''){
    const answer=name=>field(data,prefix+name);
    const personalityTraits=Object.fromEntries(traitNames.map(name=>{
      const value=answer('trait_'+name);
      if(value!=='Yes'&&value!=='No')throw new Error('Complete the care questions for each dog.');
      return [name,value==='Yes'];
    }));
    return {
      breed:answer('breed'),gender:answer('gender'),age:answer('age'),
      vaccinationStatus:answer('vaccinationStatus'),distemperHistory:answer('distemperHistory'),
      veterinarianPhone:optional(data,prefix+'veterinarianPhone'),personalityTraits,
      specialInstructions:optional(data,prefix+'specialInstructions'),
      medicationFeedingInstructions:optional(data,prefix+'medicationFeedingInstructions'),
      cameraCageRequested:answer('cameraCageRequested')==='yes'
    };
  }

  function payload(data){
    const choice=transportChoice();
    const needsTransport=choice!=='none';
    if(!needsTransport&&!noTransport.checked){
      pickupRequested.focus();
      throw new Error('Choose pickup, drop-off, both, or no transport.');
    }
    const primary=choice==='dropoff'?dropoff:pickup;
    if(needsTransport&&!primary.point()){
      primary.focus();
      throw new Error('Set and confirm the '+(choice==='dropoff'?'drop-off':'pickup')+' location.');
    }
    if(choice==='both'&&!sameDropoff.checked&&!dropoff.point()){
      dropoff.focus();
      throw new Error('Set and confirm the drop-off location.');
    }
    const details={
      ownerAddress:field(data,'ownerAddress'),
      emergencyContactPhone:field(data,'emergencyContactPhone'),
      ...dogCare(data),
      pickupDropoffRequested:needsTransport,
      termsAccepted:data.get('termsAccepted')==='on',
      ...(data.get('whatsappServiceOptIn')==='on'?{whatsappServiceOptIn:true}:{})
    };
    const booking={
      source:'website',externalResponseId:requestId,
      customerName:field(data,'customerName'),phone:field(data,'phone'),
      email:optional(data,'email'),petName:field(data,'petName'),
      startDate:field(data,'startDate'),endDate:field(data,'endDate'),
      details
    };
    if(extraDogs.length)booking.additionalDogs=extraDogs.map(({prefix})=>({
      petName:field(data,prefix+'petName'),details:dogCare(data,prefix)
    }));
    if(needsTransport){
      booking.transportLocation={
        ...(choice==='dropoff'?dropoff.point():pickup.point()),
        service:choice,customerConfirmed:true
      };
      if(choice==='both'&&!sameDropoff.checked)
        booking.transportDropoffLocation={...dropoff.point(),customerConfirmed:true};
    }
    return booking;
  }

  const steps=$$('[data-step]',form);
  const stepLinks=$$('[data-pl]');
  const ticket=$('#stay-ticket');
  const mobileSummary=$('#mobile-summary');
  const summaryOpener=$('[data-sum-open]');
  const desktopSummary=$('[data-side]');
  const summaryViewport=matchMedia('(max-width: 1079px)');
  const mobileTicket=$('[data-mobile-ticket]');
  const formView=$('[data-form-view]');
  const complete=$('#complete');
  let receiptStage=$('.plq-stage',complete);
  const expandedStage=receiptStage;
  const expandedFigure=$('figure',expandedStage);
  const approvedStage=$('#approved-receipt-plaque').content.firstElementChild.cloneNode(true);
  for(const stage of [expandedStage,approvedStage])mountPlaqueLighting($('[data-plaque]',stage));
  const sendLabel=$('[data-send-l]',submit);
  const dateFormat=new Intl.DateTimeFormat('en-GB',{
    weekday:'short',day:'numeric',month:'short',timeZone:'UTC'
  });
  const plaqueDateFormat=new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
  const pakistanDate=new Intl.DateTimeFormat('en-CA',{
    year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Karachi'
  });
  const moneyFormat=new Intl.NumberFormat('en-PK');
  // A price outage must not prevent a booking request. Staff confirms pricing.
  let rates=null;
  const stepNames=['Dates & space','Your dog','Transport','Care','Your details'];
  const stepDefaults=steps.map(step=>$('[data-step-sum]',step).textContent);
  const completed=new Set();
  let current=0;

  function dateMilliseconds(value){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return NaN;
    const ms=Date.parse(value+'T00:00:00Z');
    return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===value?ms:NaN;
  }
  function stay(data){
    const start=dateMilliseconds(field(data,'startDate'));
    const end=dateMilliseconds(field(data,'endDate'));
    const days=end>=start?(end-start)/86400000+1:0;
    const space=field(data,'cameraCageRequested');
    const rate=rates?.[space];
    const selections=[space,...extraDogs.map(({prefix})=>field(data,prefix+'cameraCageRequested'))];
    const selectedRates=selections.map(selection=>rates?.[selection]);
    const priced=selectedRates.every(Boolean);
    const dailyRate=selectedRates.reduce((sum,selected)=>sum+(selected?.daily??0),0);
    const hasPackageRate=days===30&&selectedRates.every(Boolean);
    const daily=days*dailyRate;
    const packageTotal=hasPackageRate?selectedRates.reduce((sum,selected)=>sum+selected.package,0):0;
    const spaceSummary=extraDogs.length
      ? ['no','yes'].map((category,index)=>{
          const count=selections.filter(selected=>selected===category).length;
          return count?count+' '+(index?'camera':'standard'):'';
        }).filter(Boolean).join(' + ')
      :spaceLabel(space);
    return {
      start,end,days,rate,hasPackageRate,dailyRate,space,spaceSummary,packageTotal,
      total:priced?daily:null,
      dates:days?dateFormat.format(start)+' → '+dateFormat.format(end):''
    };
  }
  function rupees(value){return value===null?'To be confirmed':'Rs '+moneyFormat.format(value);}
  function billedDays(days){return days+(days===1?' billed day':' billed days');}
  function spaceLabel(space){
    return space==='yes'?'Camera cage':space==='no'?'Standard boarding':'';
  }
  function transportLabel(){
    const choice=transportChoice();
    if(choice==='none')return noTransport.checked?'None':'';
    const gate=control=>control.point()?'location confirmed':control.candidate()?'location to confirm':'location not set';
    if(choice==='both'){
      return sameDropoff.checked?'Pickup and drop-off, same place · '+gate(pickup)
        :'Pickup · '+gate(pickup)+', drop-off · '+gate(dropoff);
    }
    return choice==='pickup'?'Pickup · '+gate(pickup):'Drop-off · '+gate(dropoff);
  }
  function summaryValue(selector,value,fallback){
    const node=$(selector);
    node.textContent=value||fallback;
    node.classList.toggle('muted',!value);
  }

  function updateSummary(){
    const data=new FormData(form);
    const s=stay(data);
    const names=bookingDogNames(data);
    refreshDogs(data);
    for(const node of $$('[data-booking-rate]')){
      const rate=rates?.[node.dataset.bookingRate];
      node.textContent=rate?rupees(rate.daily)+' a day':'Rate to be confirmed';
    }
    $('[data-rate-note]').hidden=!!rates;
    const ticketName=$('[data-tk-name]');
    const nameLines=(names.length?names:['Your dog']).flatMap((name,index)=>{
      const lastCharacter=name.match(/\P{M}\p{M}*$/u)?.[0]||name;
      const ending=document.createElement('span');
      ending.className='tk-name-ending';
      const dot=document.createElement('span');
      dot.className='pt';
      dot.textContent='.';
      ending.append(lastCharacter,dot);
      const line=[name.slice(0,-lastCharacter.length),ending];
      return index?[document.createElement('br'),...line]:line;
    });
    ticketName.classList.toggle('empty',!names.length);
    ticketName.replaceChildren(...nameLines);
    $('[data-tk-dates]').textContent=s.dates?s.dates.replaceAll(',',''):'Dates not set';
    summaryValue('[data-tk-days]',s.days&&String(s.days),'—');
    summaryValue('[data-tk-space]',s.spaceSummary,'Not chosen');
    summaryValue('[data-tk-board]',s.dailyRate?rupees(s.dailyRate)+(extraDogs.length?' per billed day':' a day'):'','—');
    summaryValue('[data-tk-trans]',transportChoice()==='none'?(noTransport.checked?'None':''):'To be quoted','Not chosen');
    $('[data-tk-tot]').textContent=rupees(s.total);
    $('[data-tk-tot]').classList.toggle('price-pending',s.total===null);
    $('[data-mb-v]').textContent=rupees(s.total);
    $('[data-mb-t]').textContent=s.days?billedDays(s.days)+' · boarding subtotal':'Boarding subtotal';
    $('[data-pkg]').hidden=!s.hasPackageRate;
    $('[data-tk-pkg]').hidden=!s.hasPackageRate;
    for(const node of $$('[data-package-copy]')){
      node.textContent=s.hasPackageRate?'30-day package: '+rupees(s.packageTotal)+' if confirmed by staff.':'';
    }
    $('[data-days]').hidden=!s.days;
    if(s.days){
      $('[data-days-n]').textContent=billedDays(s.days);
      $('[data-days-r]').textContent=dateFormat.format(s.start)+' to '+dateFormat.format(s.end)+', both days included';
    }
    for(const {prefix,identity} of [{prefix:'',identity:dogGrid},...extraDogs]){
      const vaccination=field(data,prefix+'vaccinationStatus');
      $('[data-vacc-note]',identity).hidden=!(vaccination==='Partially vaccinated'||vaccination==='None'||field(data,prefix+'distemperHistory')==='Yes');
    }
    for(const care of $$('.dog-care',careBody)){
      const careNotes=$$('.trait[data-detail]',care).filter(trait=>{
        const yes=$('input:checked',trait)?.value==='Yes';
        trait.classList.toggle('yes',yes);
        return yes;
      }).map(trait=>trait.dataset.detail);
      $('[data-yes-note]',care).hidden=!careNotes.length;
      $('[data-yes-list]',care).textContent=careNotes.join(', ');
    }
  }

  // Keep all five sections in the real form so edits are retained between steps.
  function bookingDogNames(data){
    return [field(data,'petName'),...extraDogs.map(({prefix})=>field(data,prefix+'petName'))].filter(Boolean);
  }

  function dogAnswers(data,required,additional={}){
    const errors=requiredAnswers(data,required);
    for(const {prefix} of extraDogs){
      const fields=Object.entries({...required,...additional}).map(([name,message])=>[prefix+name,message]);
      Object.assign(errors,requiredAnswers(data,Object.fromEntries(fields)));
    }
    return errors;
  }

  const checks=[
    data=>{
      const errors={};
      const s=stay(data);
      if(!Number.isFinite(s.start))errors.startDate='Choose an arrival date.';
      else if(field(data,'startDate')<pakistanDate.format(new Date()))errors.startDate='Arrival can’t be in the past.';
      if(!Number.isFinite(s.end))errors.endDate='Choose a collection date.';
      else if(s.end<s.start)errors.endDate='Collection must be on or after arrival.';
      if(!['yes','no'].includes(s.space))errors.cameraCageRequested='Choose standard boarding or a camera cage.';
      return errors;
    },
    data=>dogAnswers(data,{
      petName:'Tell us your dog’s name.',
      breed:'Add the breed, or “mixed”.',
      gender:'Choose male or female.',
      age:'Add an age, even roughly.',
      vaccinationStatus:'Choose a vaccination status.',
      distemperHistory:'Choose yes, no or not sure.'
    },{cameraCageRequested:'Choose standard boarding or a camera cage.'}),
    ()=>{
      const errors={};
      if(!pickupRequested.checked&&!dropoffRequested.checked&&!noTransport.checked)
        errors.transport='Choose pickup, drop-off, both, or no transport.';
      if(pickupRequested.checked&&!pickup.point())errors.pickupLink='Set and confirm the pickup location.';
      if(dropoffRequested.checked&&!(pickupRequested.checked&&sameDropoff.checked)&&!dropoff.point())
        errors.dropoffLink='Set and confirm the drop-off location.';
      return errors;
    },
    data=>dogAnswers(data,Object.fromEntries(traitNames.map(name=>['trait_'+name,'Choose yes or no.']))),
    data=>{
      const errors=requiredAnswers(data,{
        customerName:'Add your full name.',
        phone:'Add your phone number.',
        emergencyContactPhone:'Add an emergency contact number.',
        ownerAddress:'Add your home address.',
        termsAccepted:'Please read and accept the boarding terms.',
        whatsappServiceOptIn:'Agree to receive booking updates and your approved invoice on WhatsApp.'
      });
      if(!errors.phone&&field(data,'phone').replace(/\D/g,'').length<10)errors.phone='That number looks too short.';
      if(form.elements.email.validity.typeMismatch)errors.email='Check the email address, or leave it blank.';
      return errors;
    }
  ];
  function requiredAnswers(data,required){
    return Object.fromEntries(Object.entries(required).filter(([name])=>!field(data,name)));
  }
  function setError(fieldset,text){
    let note=$('.f-err',fieldset);
    if(!note){
      note=document.createElement('p');
      note.className='f-err';
      fieldset.append(note);
    }
    if(!note.id)note.id='booking-error-'+fieldset.dataset.f;
    note.hidden=!text;
    note.textContent=text||'';
    fieldset.classList.toggle('bad',!!text);
    for(const element of $$('input, textarea',fieldset)){
      const descriptions=new Set((element.getAttribute('aria-describedby')||'').split(' ').filter(Boolean));
      if(text){
        descriptions.add(note.id);
        element.setAttribute('aria-invalid','true');
      }else{
        descriptions.delete(note.id);
        element.removeAttribute('aria-invalid');
      }
      if(descriptions.size)element.setAttribute('aria-describedby',[...descriptions].join(' '));
      else element.removeAttribute('aria-describedby');
    }
  }
  function showErrors(index,errors,focus=false){
    const step=steps[index];
    const fields=Object.keys(errors);
    for(const group of $$('[data-f]',step))setError(group,errors[group.dataset.f]);
    const alert=$('[data-sum-err]',step);
    alert.hidden=!fields.length;
    alert.textContent=fields.length===1?'One answer needs attention.':fields.length+' answers need attention.';
    if(focus&&fields.length){
      if(fields[0]==='pickupLink')pickup.focus();
      else if(fields[0]==='dropoffLink')dropoff.focus();
      else $('.bad input, .bad textarea',step)?.focus();
    }
    return fields.length===0;
  }
  function stepSummary(index,data){
    if(index===0){
      const s=stay(data);
      return billedDays(s.days)+' · '+spaceLabel(s.space);
    }
    if(index===1)return bookingDogNames(data).join(', ');
    if(index===2)return transportLabel();
    if(index===3)return 'All answered';
    return 'Contact information and boarding terms';
  }
  function renderSteps(){
    const data=new FormData(form);
    steps.forEach((step,index)=>{
      const active=index===current;
      const editable=index===0||completed.has(index-1)||completed.has(index);
      const stepButton=$('[data-step-h]',step);
      step.classList.toggle('cur',active);
      step.classList.toggle('done',completed.has(index));
      step.classList.toggle('locked',!editable);
      stepButton.disabled=!editable;
      stepButton.setAttribute('aria-expanded',String(active));
      if(active)stepButton.setAttribute('aria-current','step');
      else stepButton.removeAttribute('aria-current');
      $('[data-step-sum]',step).textContent=completed.has(index)&&!active?stepSummary(index,data):stepDefaults[index];
      $('.st-b',step).hidden=!active;
      stepLinks[index].disabled=!editable;
      stepLinks[index].classList.toggle('cur',active);
      stepLinks[index].classList.toggle('done',completed.has(index));
      if(active)stepLinks[index].setAttribute('aria-current','step');
      else stepLinks[index].removeAttribute('aria-current');
    });
    $('[data-prog-t]').textContent=stepNames[current];
    $('[data-prog-n]').textContent='STEP '+(current+1)+' OF '+steps.length;
    $('[data-prog-l]').style.setProperty('--p',((current+1)*100/steps.length)+'%');
  }
  function go(index,{focus=true}={}){
    if(sending||index===current)return;
    showErrors(current,{});
    message.hidden=true;
    current=index;
    renderSteps();
    if(current!==2){
      pickup.cancelPending();
      dropoff.cancelPending();
      gateMap.closeHidden();
    }
    if(focus){
      const heading=$('[data-step-h]',steps[current]);
      heading.focus({preventScroll:true});
      heading.scrollIntoView({block:'start'});
    }
  }
  function advance(){
    const errors=checks[current](new FormData(form));
    if(!showErrors(current,errors,true))return;
    completed.add(current);
    go(current+1);
  }

  for(const button of $$('[data-next]',form))button.addEventListener('click',advance);
  for(const button of $$('[data-prev]',form))button.addEventListener('click',()=>go(current-1));
  for(const button of [...$$('[data-step-h]',form),...stepLinks]){
    button.addEventListener('click',()=>go(Number(button.dataset.stepH||button.dataset.pl)-1));
  }
  form.addEventListener('input',()=>{
    updateSummary();
    if($('.bad',steps[current]))showErrors(current,checks[current](new FormData(form)));
  });
  form.addEventListener('change',updateSummary);
  form.addEventListener('keydown',event=>{
    if(event.key!=='Enter'||event.isComposing||current===4||event.target.matches('textarea, button, [type="date"]')||event.target.closest('.gate'))return;
    if(event.target.matches('input')){
      event.preventDefault();
      advance();
    }
  });

  summaryOpener.addEventListener('click',()=>{
    mobileTicket.append(ticket);
    mobileSummary.showModal();
    $('[data-sum-close]').focus();
  });
  let summaryExit;
  function closeSummary(){
    if(!mobileSummary.open||summaryExit)return;
    if(matchMedia('(prefers-reduced-motion: reduce)').matches||!mobileSummary.animate){
      mobileSummary.close();
      return;
    }
    summaryExit=mobileSummary.animate([{transform:getComputedStyle(mobileSummary).transform},{transform:'translateY(100%)'}],
      {duration:380,easing:'cubic-bezier(.2,.8,.2,1)',fill:'forwards'});
    summaryExit.finished.then(()=>mobileSummary.close(),()=>{});
  }
  $('[data-sum-close]').addEventListener('click',closeSummary);
  mobileSummary.addEventListener('cancel',event=>{
    event.preventDefault();
    closeSummary();
  });
  mobileSummary.addEventListener('close',()=>{
    summaryExit?.cancel();
    summaryExit=null;
    desktopSummary.prepend(ticket);
    if(summaryViewport.matches)summaryOpener.focus();
  });
  summaryViewport.addEventListener('change',()=>{if(mobileSummary.open)mobileSummary.close();});

  function showConfirmation(booking,s,transport){
    const dogs=[booking,...(booking.additionalDogs||[])];
    const names=dogs.map(dog=>dog.petName);
    const multi=dogs.length>1;
    const useApproved=names.length===1&&Array.from(names[0]).length<=10;
    const nextStage=useApproved?approvedStage:expandedStage;
    if(receiptStage!==nextStage){receiptStage.replaceWith(nextStage);receiptStage=nextStage;}
    complete.classList.toggle('receipt-approved',useApproved);
    $$('.extra-receipt-plaque',expandedStage).forEach(figure=>figure.remove());
    receiptStage.classList.toggle('receipt-plaques',multi);
    const space=!extraDogs.length&&s.space==='no'?'Standard':s.spaceSummary;
    const receipt={
      '[data-d-r1]':dateFormat.format(s.start).replaceAll(',','')+' – '+dateFormat.format(s.end).replaceAll(',','')
        +' · '+billedDays(s.days),
      '[data-d-r2]':space,
      '[data-d-r3]':transport,
      '[data-d-r4]':rupees(s.total)
    };
    for(const [selector,value] of Object.entries(receipt))$(selector,complete).textContent=value;
    const roster=$('[data-d-roster]',complete);
    $('[data-d-roster-row]',complete).hidden=!multi;
    roster.replaceChildren();
    const date=(plaqueDateFormat.format(s.start)+' – '+plaqueDateFormat.format(s.end)).toUpperCase();
    const figures=dogs.map((dog,index)=>{
      const camera=dog.details.cameraCageRequested===true;
      if(multi){
        const row=document.createElement('li');
        const name=document.createElement('span');
        name.textContent=dog.petName;
        const spaceTag=document.createElement('small');
        spaceTag.classList.toggle('camera',camera);
        spaceTag.textContent=camera?'Camera':'Standard';
        row.append(name,spaceTag);
        roster.append(row);
      }
      const figure=index?expandedFigure.cloneNode(true):$('figure',receiptStage);
      if(index){
        figure.classList.add('extra-receipt-plaque');
        receiptStage.append(figure);
      }
      const plaque=$('[data-plaque]',figure);
      if(index)mountPlaqueLighting(plaque);
      plaque.classList.toggle('pq-compact',!useApproved&&Array.from(dog.petName).length<=30);
      $('[data-d-space]',figure).textContent=camera?'Camera cage':'Standard';
      $('[data-d-sub]',figure).textContent=camera?'24/7 CCTV':'Boarding';
      $('[data-np-date]',figure).textContent=date;
      $('[data-d-days]',figure).textContent=billedDays(s.days);
      const engravingSlot=$('[data-np-name]',figure);
      if(useApproved)engravingSlot.textContent=dog.petName.toLocaleUpperCase();
      else {
        const name=document.createElement('span');
        name.className='np-n';
        name.textContent=dog.petName.toLocaleUpperCase();
        engravingSlot.replaceChildren(name);
      }
      return engravingSlot;
    });
    formView.hidden=true;
    complete.hidden=false;
    document.body.classList.add('sent');
    complete.focus({preventScroll:true});
    complete.scrollIntoView({block:'start'});
    if(useApproved){
      const engravingSlot=figures[0];
      const plate=engravingSlot.parentElement;
      const fit=()=>{
        let size=6.1;
        const setSize=()=>engravingSlot.style.setProperty('--nf',size.toFixed(2)+'em');
        setSize();
        while(plate.scrollWidth>plate.clientWidth+1&&size>3){size-=.1;setSize();}
      };
      fit();
      document.fonts.ready.then(fit);
    }
  }

  $('[data-restart]',complete).addEventListener('click',()=>{
    clearDogUndo();
    form.reset();
    for(const dog of extraDogs.splice(0)){dog.identity.remove();dog.care.remove();}
    refreshDogs();
    pickup.reset();
    dropoff.reset();
    completed.clear();
    challenge=null;
    submit.disabled=true;
    if(window.turnstile&&turnstileId!==null)window.turnstile.reset(turnstileId);
    requestId=crypto.randomUUID();
    complete.hidden=true;
    formView.hidden=false;
    document.body.classList.remove('sent');
    displayTransport();
    go(0);
  });

  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(sending||formView.hidden)return;
    if(current!==4){advance();return;}
    if(!challenge)return;
    const data=new FormData(form);
    for(let index=0;index<steps.length;index++){
      const errors=checks[index](data);
      if(Object.keys(errors).length){
        go(index,{focus:false});
        showErrors(index,errors,true);
        return;
      }
    }
    message.hidden=true;
    const booking=payload(data);
    // A rate refresh can finish while the booking POST is in flight.
    const submittedStay=stay(data);
    const submittedTransport=({
      none:'None',
      pickup:'Pickup · To be quoted',
      dropoff:'Drop-off · To be quoted',
      both:'Pickup and drop-off · To be quoted'
    })[transportChoice()];
    sending=true;
    submit.disabled=true;
    submit.setAttribute('aria-busy','true');
    sendLabel.textContent='Sending request';
    try{
      const response=await fetch('/api/book',{
        method:'POST',credentials:'omit',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({booking,turnstileToken:challenge})
      });
      const body=await response.json();
      if(!response.ok)throw new Error(body?.error||'The request could not be sent.');
      showConfirmation(booking,submittedStay,submittedTransport);
    }catch(error){
      const outcomeUnknown=error instanceof TypeError||error instanceof SyntaxError;
      showMessage(outcomeUnknown
        ? 'We could not confirm whether your booking request was received. It may already be saved. Please contact Apex Kennels before submitting again.'
        : (error.message||'The request could not be completed. Please contact Apex Kennels before trying again.'));
      challenge=null;
      if(window.turnstile&&turnstileId!==null)window.turnstile.reset(turnstileId);
    }finally{
      sending=false;
      submit.removeAttribute('aria-busy');
      sendLabel.textContent='Send booking request';
      submit.disabled=challenge===null||formView.hidden;
    }
  });

  const turnstile=document.getElementById('turnstile');
  const availability=$('[data-booking-availability]',preview);
  const retrySecurity=$('[data-security-retry]');

  function loadTurnstile(){
    if(typeof window.turnstile?.render==='function')return Promise.resolve(window.turnstile);
    return new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      function unavailable(){
        clearTimeout(timer);
        script.remove();
        reject(new Error('Security script unavailable'));
      }
      const timer=setTimeout(unavailable,12000);
      script.onerror=unavailable;
      script.onload=()=>{
        if(typeof window.turnstile?.render!=='function'){unavailable();return;}
        clearTimeout(timer);
        resolve(window.turnstile);
      };
      document.head.append(script);
    });
  }

  function bookingCheckFailed(text){
    challenge=null;
    submit.disabled=true;
    submit.setAttribute('aria-describedby','preview');
    turnstile.hidden=true;
    availability.textContent=text;
    preview.hidden=false;
    retrySecurity.hidden=false;
    retrySecurity.disabled=false;
  }

  async function checkBookingAvailability(){
    retrySecurity.disabled=true;
    availability.textContent='Checking online booking availability…';
    let config;
    try{
      const response=await fetch('/api/book/config',{credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(8000)});
      if(!response.ok)throw new Error('Booking config unavailable');
      config=await response.json();
    }catch{
      bookingCheckFailed('Could not check booking availability. Try again.');
      return;
    }
    if(config?.enabled===false){
      challenge=null;
      submit.disabled=true;
      submit.setAttribute('aria-describedby','preview');
      turnstile.hidden=true;
      preview.hidden=false;
      availability.textContent='Online requests are currently unavailable.';
      retrySecurity.hidden=true;
      return;
    }
    if(config?.enabled!==true||typeof config.siteKey!=='string'||!config.siteKey.trim()){
      bookingCheckFailed('Could not check booking availability. Try again.');
      return;
    }
    try{
      const widget=await loadTurnstile();
      if(turnstileId!==null)widget.remove(turnstileId);
      turnstile.hidden=false;
      preview.hidden=true;
      retrySecurity.hidden=true;
      turnstileId=widget.render(turnstile,{
        sitekey:config.siteKey.trim(),
        action:'apex-booking',
        callback(token){challenge=token;submit.disabled=sending||formView.hidden;},
        'expired-callback'(){challenge=null;submit.disabled=true;},
        'error-callback'(){bookingCheckFailed('The security check could not load. Try again.');}
      });
      if(retrySecurity.hidden)submit.removeAttribute('aria-describedby');
    }catch{
      bookingCheckFailed('The security check could not load. Try again.');
    }
  }

  retrySecurity.addEventListener('click',checkBookingAvailability);
  displayTransport();
  renderSteps();
  let rateRead;
  function refreshRates(){
    if(rateRead)return rateRead;
    rateRead=(async()=>{
      try{
        const response=await fetch('/api/rate-card/current',{
          credentials:'omit',cache:'no-cache',signal:globalThis.AbortSignal?.timeout?.(8000)
        });
        if(!response.ok)throw new Error('Rates unavailable');
        const card=await response.json();
        if(!validPublicCard(card))throw new Error('Invalid rates');
        rates={
          no:{daily:card.stdDaily,package:card.stdDaily*card.packageDays-card.packageDiscount},
          yes:{daily:card.cameraDaily,package:card.cameraDaily*card.packageDays-card.packageDiscount}
        };
      }catch{rates=null;}
      finally{rateRead=null;updateSummary();}
    })();
    return rateRead;
  }
  refreshRates();
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshRates();});
  setInterval(()=>{if(!document.hidden&&!formView.hidden)refreshRates();},60_000);
  checkBookingAvailability();
})();
