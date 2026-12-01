for (const menu of document.querySelectorAll('.ak-st-menu')) {
  const button = menu.querySelector('summary');
  const links = [...menu.querySelectorAll('nav a')];
  const current = links.find(link => link.hasAttribute('aria-current')) ?? links[0];
  const open = () => {
    menu.open = true;
    current?.focus();
  };
  const close = () => {
    menu.open = false;
    button.focus();
  };
  menu.addEventListener('toggle', () => button.setAttribute('aria-expanded', String(menu.open)));
  button.addEventListener('click', event => {
    event.preventDefault();
    if (menu.open) close();
    else open();
  });
  menu.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown' && event.target === button && !menu.open) {
      event.preventDefault();
      open();
      return;
    }
    if (!menu.open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    const index = links.indexOf(document.activeElement);
    const last = links.length - 1;
    const next = {ArrowDown:(index + 1) % links.length, ArrowUp:(index <= 0 ? last : index - 1), Home:0, End:last};
    if (event.key in next) {
      event.preventDefault();
      links[next[event.key]]?.focus();
    }
    if (event.key === 'Tab' && (event.shiftKey ? index === 0 : index === last)) {
      event.preventDefault();
      close();
    }
  });
  document.addEventListener('pointerdown', event => {
    if (menu.open && !menu.contains(event.target)) close();
  });
}

function enhanceRunSheet() {
  const form = document.querySelector('form.tools');
  const main = document.querySelector('main');
  if (!form || !main || location.pathname !== '/staff') return;

  let timer = 0;
  let request = 0;
  async function update(url, {push = true, focusCard = false} = {}) {
    const target = new URL(url, location.href);
    if (target.origin !== location.origin || target.pathname !== location.pathname) return false;
    const current = ++request;
    try {
      const response = await fetch(target, {credentials:'same-origin',headers:{Accept:'text/html'},cache:'no-store'});
      if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) return false;
      const parsed = new DOMParser().parseFromString(await response.text(),'text/html');
      const next = parsed.querySelector('main');
      if (!next?.querySelector('.run') || current !== request) return false;
      main.replaceChildren(...next.childNodes);
      if (push) history.pushState({},'',target);
      const nextForm = main.querySelector('form.tools');
      if (nextForm) bindForm(nextForm);
      if (focusCard) main.querySelector('[data-staff-select][aria-current="true"]')?.focus();
      else if (document.activeElement === document.body) main.querySelector('.search input')?.focus();
      bindCards();
      return true;
    } catch {
      return false;
    }
  }
  function bindForm(currentForm) {
    const input = currentForm.querySelector('input[name="q"]');
    currentForm.addEventListener('submit', async event => {
      event.preventDefault();
      const data = new FormData(currentForm);
      const button = event.submitter;
      if (button?.name) data.set(button.name,button.value);
      if (!data.has('status')) data.set('status',currentForm.querySelector('.filter[aria-pressed="true"]')?.value??'all');
      const target = new URL(currentForm.action,location.href);
      target.search = new URLSearchParams(data).toString();
      if (!await update(target,{focusCard:false})) HTMLFormElement.prototype.submit.call(currentForm);
    });
    currentForm.querySelectorAll('button.filter').forEach(button => button.addEventListener('click', event => {
      event.preventDefault();
      const data = new FormData(currentForm);
      data.set(button.name,button.value);
      const target = new URL(currentForm.action,location.href);
      target.search = new URLSearchParams(data).toString();
      void update(target,{focusCard:false}).then(ok=>{if(!ok)location.assign(target.href);});
    }));
    input?.addEventListener('input',() => {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        const data = new FormData(currentForm);
        data.set('status',currentForm.querySelector('.filter[aria-pressed="true"]')?.value??'all');
        const target = new URL(currentForm.action,location.href);
        target.search = new URLSearchParams(data).toString();
        void update(target,{focusCard:false});
      },220);
    });
  }
  function bindCards() {
    for (const link of main.querySelectorAll('[data-staff-select]')) {
      link.addEventListener('click',event => {
        if (!matchMedia('(min-width:1240px)').matches || event.button || event.ctrlKey
          || event.metaKey || event.altKey || event.shiftKey) return;
        event.preventDefault();
        const target = new URL(link.dataset.staffSelect,location.href);
        if (target.origin === location.origin && target.pathname === location.pathname)
          void update(target,{focusCard:true}).then(ok=>{if(!ok)location.assign(target.href);});
      });
      link.addEventListener('dblclick',event => {
        if (event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
        event.preventDefault();
        location.assign(link.href);
      });
    }
  }
  bindForm(form);
  bindCards();
  window.addEventListener('popstate',() => void update(location.href,{push:false}));
}
enhanceRunSheet();

if (location.pathname === '/staff' && new URLSearchParams(location.search).get('focus') === 'stay') {
  document.querySelector('[data-staff-select][aria-current=true]')?.focus();
}

const detailTabs = document.querySelector('[data-detail-tabs]');
if (detailTabs) {
  const tabs = [...detailTabs.querySelectorAll('a')];
  const panels = tabs.map(tab => document.getElementById(tab.hash.slice(1)));
  if (panels.every(Boolean)) {
    detailTabs.setAttribute('role','tablist');
    function showTab(index, focus = false) {
      for (const [position, tab] of tabs.entries()) {
        const panel = panels[position];
        const active = position === index;
        tab.id = 'detail-tab-' + panel.id;
        tab.setAttribute('role','tab');
        tab.setAttribute('aria-controls',panel.id);
        tab.setAttribute('aria-selected',String(active));
        tab.tabIndex = active ? 0 : -1;
        panel.setAttribute('role','tabpanel');
        panel.setAttribute('aria-labelledby',tab.id);
        panel.tabIndex = 0;
        panel.hidden = !active;
      }
      if (focus) tabs[index].focus();
    }
    const locationIndex = () => {
      const hashIndex = tabs.findIndex(tab => tab.hash === location.hash);
      if (hashIndex >= 0) return hashIndex;
      const requested = new URLSearchParams(location.search).get('tab');
      return Math.max(0,panels.findIndex(panel => panel.id === requested));
    };
    const tabUrl = (index, hash) => {
      const url = new URL(location.href);
      if (index >= 0) url.searchParams.set('tab',panels[index].id);
      url.hash = hash;
      return url;
    };
    const navigate = index => {
      history.replaceState(history.state,'',tabUrl(index,tabs[index].hash));
      showTab(index,true);
    };
    showTab(locationIndex());
    document.querySelector('.physical-nameplate h1')?.focus({preventScroll:true});
    window.addEventListener('hashchange',()=>showTab(locationIndex()));
    window.addEventListener('popstate',()=>showTab(locationIndex()));
    for (const link of document.querySelectorAll('[data-detail-jump]')) {
      link.addEventListener('click', event => {
        if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        const target = document.getElementById(link.hash.slice(1));
        if (!target) return;
        event.preventDefault();
        const index = panels.indexOf(target);
        if (index >= 0) showTab(index);
        const next = tabUrl(index,link.hash);
        if (location.href !== next.href) history.pushState(history.state,'',next);
        target.focus({preventScroll:true});
        target.scrollIntoView({block:'start'});
      });
    }
    for (const [index, tab] of tabs.entries()) {
      tab.addEventListener('click',event=>{
        if (event.ctrlKey||event.metaKey||event.shiftKey||event.altKey) return;
        event.preventDefault();
        navigate(index);
      });
      tab.addEventListener('keydown',event=>{
        const next = {ArrowLeft:(index+tabs.length-1)%tabs.length,ArrowRight:(index+1)%tabs.length,Home:0,End:tabs.length-1};
        if (!Object.hasOwn(next,event.key)) return;
        event.preventDefault();
        navigate(next[event.key]);
      });
    }
  }
}

const stayDecisions = document.getElementById('stay-decisions');
if (stayDecisions && typeof HTMLDialogElement.prototype.showModal === 'function') {
  for (const form of stayDecisions.querySelectorAll('form[data-stay-confirm]')) {
    const decline = form.dataset.stayConfirm === 'decline';
    const submit = form.querySelector('button[type=submit]');
    const dialog = document.createElement('dialog');
    dialog.className = 'stay-confirm';
    const title = document.createElement('h2');
    title.id = 'stay-confirm-' + form.dataset.stayConfirm;
    title.textContent = decline ? 'Decline this stay?' : 'Approve this stay?';
    dialog.setAttribute('aria-labelledby', title.id);

    const note = document.createElement('p');
    note.textContent = decline
      ? 'Record why the stay is being declined.'
      : 'This approves the stay only. The invoice is approved separately, and the owner isn’t messaged.';
    const trigger = document.createElement('button');
    trigger.className = submit.className;
    trigger.type = 'button';
    trigger.textContent = decline ? 'Decline' : submit.textContent;
    trigger.setAttribute('aria-haspopup', 'dialog');
    trigger.addEventListener('click', () => dialog.showModal());

    const cancel = document.createElement('button');
    cancel.className = 'action stay-confirm-cancel';
    cancel.type = 'button';
    cancel.textContent = 'Cancel';
    cancel.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => trigger.focus());
    const buttons = document.createElement('div');
    buttons.className = 'stay-confirm-buttons';
    buttons.append(cancel, submit);
    form.append(buttons);
    form.replaceWith(trigger);
    dialog.append(title, note, form);
    stayDecisions.append(dialog);
  }
  stayDecisions.classList.add('enhanced');
}

for (const form of document.querySelectorAll('[data-transport-review]')) {
  const fields = form.elements;
  const submit = form.querySelector('button[type=submit]');
  const hint = form.querySelector('[data-transport-hint]');
  const dropoffFields = form.querySelector('[data-dropoff-fields]');
  const dropoffCard = form.querySelector('[data-dropoff-card]');
  const dropoffCheck = form.querySelector('[data-dropoff-check]');
  const primaryCheck = form.querySelector('[data-primary-gate-check]');
  const coordinateOptions = form.querySelector('.gate-options');

  function updateTransport() {
    const service = fields.visit.value;
    const both = service === 'both';
    const separate = both && Boolean(fields.dropoffLatitude.value || fields.dropoffLongitude.value);
    dropoffFields.hidden = fields.dropoffLatitude.disabled = fields.dropoffLongitude.disabled = !both;
    if (dropoffCard) dropoffCard.hidden = !separate;
    dropoffCheck.hidden = fields.dropoffConfirmed.disabled = !separate;
    primaryCheck.textContent = 'I verified the ' + (service === 'dropoff' ? 'drop-off' : service ? 'pickup' : 'customer') + ' gate and vehicle access';
    const missing = [...form.querySelectorAll('input[type=checkbox]:enabled')].filter(box => !box.checked).length;
    submit.disabled = !service || missing > 0;
    hint.textContent = !service ? 'Choose the requested service.'
      : missing ? 'Tick all checks first (' + missing + ' left).' : 'Gates and road access checked.';
  }

  form.addEventListener('input', event => {
    if (event.target.name === 'latitude' || event.target.name === 'longitude' || event.target.name === 'visit')
      fields.customerConfirmed.checked = false;
    if (['dropoffLatitude', 'dropoffLongitude', 'visit'].includes(event.target.name))
      fields.dropoffConfirmed.checked = false;
    updateTransport();
  });
  form.addEventListener('invalid', event => {
    if (!coordinateOptions.contains(event.target)) return;
    coordinateOptions.open = true;
    if (dropoffFields.contains(event.target)) dropoffFields.open = true;
  }, true);
  form.classList.add('transport-ready');
  updateTransport();
}
