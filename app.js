/*
 * SiteCheck application logic.
 *
 * Application architecture
 * ------------------------
 * - `sites` is the source of truth and is persisted in localStorage.
 * - `results` holds the latest check per site; `tokens` invalidates checks
 *   that were still in flight when a site was removed or re-checked.
 * - `renderList()` rebuilds rows only on structural changes (add/remove/edit);
 *   `applyVisibility()` handles search and filter by hiding rows in place.
 * - All user-facing copy comes from i18n.js through T(), so the same script
 *   serves every language HTML file.
 */

(function(){
  'use strict';
  var T=window.SC_T||function(k,v){return k;};
  if(window.SC_applyStaticI18n) window.SC_applyStaticI18n();
  var KEY_SITES='sitecheck.sites.v1', KEY_THEME='sitecheck.theme', KEY_AUTO='sitecheck.auto.v1';
  var OLD_SITES='pulseboard.sites.v1', OLD_THEME='pulseboard.theme', OLD_AUTO='pulseboard.auto.v1';
  var TIMEOUT_MS=6000;
  var LABELS={checking:T('status.checking'),up:T('status.up'),down:T('status.down'),timeout:T('status.timeout')};

  var ICON={
    more:'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.5" fill="currentColor" stroke="none"/></svg>',
    link:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    edit:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg>',
    trash:'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13h10l1-13"/><path d="M9 7V4h6v3"/></svg>'
  };
  var $=function(id){return document.getElementById(id);};
  var listEl=$('siteList'), emptyEl=$('emptyState'), noMatchEl=$('noMatches');
  var input=$('urlInput'), titleInput=$('titleInput'), errorEl=$('urlError'), searchInput=$('siteSearch');
  var themeBtn=$('themeToggle'), autoEl=$('autoRefresh');
  var addDialog=$('addDialog'), infoDialog=$('infoDialog'), deleteDialog=$('deleteDialog'), contactDialog=$('contactDialog'), lastFocus=null;
  var editingId=null, pendingDeleteId=null, searchTerm='';
  var results=new Map(), tokens=new Map(), sites=[], filter='all', refreshTimer=null, toastTimer=null, animTimer=null, lastCheckAt=0;

  /**
   * Escape a string for safe interpolation into HTML.
   */
  function esc(s){return String(s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
  /**
   * Deterministic hash used to derive an avatar hue from a hostname.
   */
  function hash(s){var h=0;for(var i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))|0;return Math.abs(h);}
  /**
   * Find a watched site by id.
   * @param {string} id Site id.
   */
  function findSite(id){
    for(var i=0;i<sites.length;i++) if(sites[i].id===id) return sites[i];
    return null;
  }
  /**
   * Return the custom title, or the hostname when no title is set.
   * @param {Object} site Site record.
   */
  function displayTitle(site){return site.title||parts(site.url).host;}

  /**
   * Load the watchlist, migrating the legacy pulseboard key on first run.
   */
  function loadSites(){
    try{
      var stored=localStorage.getItem(KEY_SITES);
      if(stored===null){
        stored=localStorage.getItem(OLD_SITES);
        if(stored!==null){try{localStorage.setItem(KEY_SITES,stored);}catch(e){}}
      }
      var raw=JSON.parse(stored||'[]');
      if(!Array.isArray(raw)) return [];
      return raw.filter(function(x){return x&&typeof x.url==='string';}).map(function(x,i){
        return {id:String(x.id||('s'+i+'_'+Date.now())),url:x.url,title:typeof x.title==='string'?x.title:'',addedAt:Number(x.addedAt)||Date.now()};
      });
    }catch(e){return [];}
  }
  /**
   * Persist the watchlist and warn if storage is unavailable.
   */
  function saveSites(){
    try{localStorage.setItem(KEY_SITES,JSON.stringify(sites));}
    catch(e){toast(T('toast.saveFail'));}
  }
  /**
   * Validate and canonicalise a user-entered URL.
   * @param {string} raw User input.
   * @returns {string} Absolute http(s) URL without a trailing slash.
   * @throws {Error} When the input is empty or invalid.
   */
  function normalize(raw){
    var s=String(raw||'').trim();
    if(!s) throw new Error(T('error.emptyUrl'));
    if(!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s='https://'+s;
    var u;
    try{u=new URL(s);}catch(e){throw new Error(T('error.badUrl'));}
    if(u.protocol!=='http:'&&u.protocol!=='https:') throw new Error(T('error.protocol'));
    if(!u.hostname) throw new Error(T('error.host'));
    u.hash='';u.username='';u.password='';
    return u.href.replace(/\/$/,'')||u.href;
  }
  /**
   * Split a URL into display pieces (host, path and full address).
   * @param {string} url Absolute URL.
   */
  function parts(url){
    var u=new URL(url);
    var host=u.hostname.replace(/^www\./,'');
    var path=u.pathname&&u.pathname!=='/'?u.pathname.replace(/\/$/,''):'';
    return {host:host,path:path,full:url.replace(/^https?:\/\//,'')};
  }
  /**
   * Human-readable relative time, localised through the dictionary.
   * @param {number} ts Timestamp in milliseconds.
   */
  function ago(ts){
    var s=Math.max(0,Math.floor((Date.now()-ts)/1000));
    if(s<5) return T('ago.justnow');
    if(s<60) return T('ago.seconds',{n:s});
    var m=Math.floor(s/60);if(m<60) return T('ago.minutes',{n:m});
    var h=Math.floor(m/60);if(h<24) return T('ago.hours',{n:h});
    return T('ago.days',{n:Math.floor(h/24)});
  }
  /**
   * Show the transient status toast, optionally with an action button.
   * @param {string} msg Message text.
   * @param {?Object} action Optional {label, run} action.
   */
  function toast(msg,action){
    var el=$('toast');
    el.innerHTML='<span>'+esc(msg)+'</span>'+(action?'<button type="button">'+esc(action.label)+'</button>':'');
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer=setTimeout(function(){el.classList.remove('show');},4800);
    if(action){el.querySelector('button').addEventListener('click',function(){action.run();el.classList.remove('show');});}
  }

  /**
   * Perform one no-cors reachability check with a timeout.
   * @param {Object} site Site to check.
   * @returns {Promise<Object>} {state, ms, checkedAt}.
   */
  function checkSite(site){
    var controller=new AbortController();
    var timer=setTimeout(function(){controller.abort();},TIMEOUT_MS);
    var start=performance.now();
    // no-cors hides HTTP status codes: a 404/500 still resolves as reachable.
    return fetch(site.url,{mode:'no-cors',cache:'no-store',redirect:'follow',signal:controller.signal})
      .then(function(){return {state:'up',ms:Math.round(performance.now()-start),checkedAt:Date.now()};})
      .catch(function(err){
        return {state:err&&err.name==='AbortError'?'timeout':'down',ms:Math.round(performance.now()-start),checkedAt:Date.now()};
      })
      .then(function(r){clearTimeout(timer);return r;});
  }
  /**
   * Start a check and ignore stale results using a per-site token.
   * @param {Object} site Site to check.
   */
  function runCheck(site){
    // A newer check for this site invalidates this one; stale results are dropped.
    var token=(tokens.get(site.id)||0)+1;
    tokens.set(site.id,token);
    results.set(site.id,{state:'checking',checkedAt:Date.now()});
    if(listEl.querySelector('[data-id="'+site.id+'"]')) {syncRows();updateSummary();}
    checkSite(site).then(function(r){
      if(tokens.get(site.id)!==token) return;
      results.set(site.id,r);
      syncRows();updateSummary();
    });
  }
  /**
   * Re-check every watched site.
   */
  function checkAll(){
    if(!sites.length) return;
    lastCheckAt=Date.now();
    sites.forEach(runCheck);
  }

  function rowHTML(site,idx){
    var p=parts(site.url), href=esc(site.url), title=esc(displayTitle(site));
    var letter=esc((p.host.charAt(0)||'?').toUpperCase());
    var path=p.path?'<span class="path">'+esc(p.path)+'</span>':'';
    return '<article class="site-row state-checking" data-id="'+esc(site.id)+'" style="--hue:'+(hash(p.host)%360)+';--delay:'+Math.min(idx*45,360)+'ms">'+
      '<div class="avatar" aria-hidden="true">'+letter+'</div>'+
      '<div class="site-info"><div class="site-name"><a href="'+href+'" target="_blank" rel="noopener noreferrer">'+title+'</a>'+path+'</div>'+
      '<div class="site-url" title="'+href+'">'+esc(p.full)+'</div></div>'+
      '<div class="site-status"><span class="pill"><span class="dot"></span><span class="pill-text">'+esc(T('status.checking'))+'</span></span><span class="checked">'+esc(T('status.checkingNow'))+'</span></div>'+
      '<div class="site-metric"><strong class="metric-value">···</strong><span>ms</span></div>'+
      '<div class="row-actions">'+
      '<button class="icon-btn small more-btn" type="button" data-menu-btn="'+esc(site.id)+'" aria-label="'+esc(T('actions.aria',{title:title}))+'" aria-haspopup="menu" aria-expanded="false" title="'+esc(T('actions.aria',{title:title}))+'">'+ICON.more+'</button>'+
      '<div class="action-menu" role="menu" hidden>'+
      '<a class="action-item" role="menuitem" href="'+href+'" target="_blank" rel="noopener noreferrer">'+ICON.link+'<span>'+esc(T('menu.open'))+'</span></a>'+
      '<button class="action-item" role="menuitem" type="button" data-edit="'+esc(site.id)+'">'+ICON.edit+'<span>'+esc(T('menu.edit'))+'</span></button>'+
      '<div class="action-sep" role="separator"></div>'+
      '<button class="action-item danger" role="menuitem" type="button" data-remove="'+esc(site.id)+'">'+ICON.trash+'<span>'+esc(T('menu.remove'))+'</span></button>'+
      '</div></div></article>';
  }
  /**
   * Whether a site passes the active Online/Offline chip.
   * @param {Object} site Site record.
   */
  function matchesFilter(site){
    if(filter==='all') return true;
    var st=(results.get(site.id)||{}).state;
    return filter==='up'?st==='up':(st==='down'||st==='timeout');
  }
  /**
   * Whether a site matches the search term across title, host and URL.
   * @param {Object} site Site record.
   */
  function matchesSearch(site){
    if(!searchTerm) return true;
    var p=parts(site.url);
    var hay=(site.title||'')+' '+p.host+' '+site.url+' '+p.full;
    return hay.toLowerCase().indexOf(searchTerm)!==-1;
  }
  /**
   * Toggle the list and the two empty states based on visible count.
   * @param {number} visibleCount Rows currently shown.
   */
  function updateEmptyState(visibleCount){
    listEl.hidden=visibleCount===0;
    noMatchEl.hidden=sites.length===0||visibleCount!==0;
    emptyEl.hidden=sites.length!==0;
  }
  /**
   * Rebuild the visible rows. The only path that replays the entrance animation.
   */
  function renderList(){
    closeMenus();
    // Entrance animation is opt-in and removed after 800ms, so later
    // show/hide operations cannot accidentally replay it.
    clearTimeout(animTimer);
    listEl.classList.add('animate');
    var visible=sites.filter(function(s){return matchesFilter(s)&&matchesSearch(s);});
    listEl.innerHTML=visible.map(rowHTML).join('');
    updateEmptyState(visible.length);
    syncRows();
    animTimer=setTimeout(function(){listEl.classList.remove('animate');},800);
  }
  /**
   * Filter by hiding rows in place so search/filter typing does not rebuild the DOM.
   */
  function applyVisibility(){
    closeMenus();
    var rows=listEl.querySelectorAll('.site-row'), shown=0;
    for(var i=0;i<rows.length;i++){
      var site=findSite(rows[i].getAttribute('data-id'));
      var show=!!site&&matchesFilter(site)&&matchesSearch(site);
      // Hidden, not removed: keeps the DOM node and avoids re-animation.
      rows[i].hidden=!show;
      if(show) shown++;
    }
    updateEmptyState(shown);
    if(!shown && sites.length){
      $('noMatchText').removeAttribute('data-i18n');
      $('noMatchText').textContent=searchTerm
        ? T('nomatch.search',{q:searchInput.value.trim()})
        : T('nomatch.status');
    }else{
      $('noMatchText').textContent=T('nomatch.p');
    }
  }
  /**
   * Update status, timing and metric text without replacing rows.
   */
  function syncRows(){
    var rows=listEl.querySelectorAll('.site-row');
    for(var i=0;i<rows.length;i++){
      var row=rows[i], r=results.get(row.getAttribute('data-id'))||{state:'checking',checkedAt:Date.now()};
      row.className='site-row state-'+r.state;
      row.querySelector('.pill-text').textContent=LABELS[r.state]||T('status.checking');
      row.querySelector('.checked').textContent=r.state==='checking'?T('status.checkingNow'):T('checked',{time:ago(r.checkedAt)});
      row.querySelector('.metric-value').textContent=r.state==='checking'?'···':(typeof r.ms==='number'?String(r.ms):'—');
    }
  }
  /**
   * Refresh the counts shown inside the filter chips.
   */
  function updateSummary(){
    var states=sites.map(function(s){return (results.get(s.id)||{}).state;});
    $('cntAll').textContent=sites.length;
    $('cntUp').textContent=states.filter(function(s){return s==='up';}).length;
    $('cntDown').textContent=states.filter(function(s){return s==='down'||s==='timeout';}).length;
  }

  /**
   * Display a validation error next to the URL field.
   * @param {string} msg Error text.
   */
  function showError(msg){
    errorEl.textContent=msg;errorEl.hidden=false;input.setAttribute('aria-invalid','true');
  }
  /**
   * Clear the URL validation error.
   */
  function clearError(){errorEl.hidden=true;errorEl.textContent='';input.removeAttribute('aria-invalid');}

  /**
   * Open a native modal, make the background inert and focus a target.
   * @param {HTMLDialogElement} dlg Dialog to open.
   * @param {?Element} focusEl Element to focus on the next frame.
   */
  function openDialog(dlg,focusEl){
    closeMenus();
    lastFocus=document.activeElement;
    // inert blocks pointer, focus and assistive-tech access to the background.
    var bg=document.querySelector('.wrap');
    if(bg) bg.inert=true;
    if(typeof dlg.showModal==='function'){
      if(!dlg.open) dlg.showModal();
    }else{
      dlg.setAttribute('open','');
    }
    document.body.classList.add('modal-open');
    if(focusEl) requestAnimationFrame(function(){focusEl.focus();});
  }
  /**
   * Shared cleanup for all dialogs: inert, scroll lock, focus and mode reset.
   * @param {HTMLDialogElement} dlg Dialog that closed.
   */
  function onDialogClosed(dlg){
    document.body.classList.remove('modal-open');
    var bg=document.querySelector('.wrap');
    if(bg) bg.inert=false;
    if(dlg===addDialog){clearError();resetAddMode();}
    if(dlg===deleteDialog) pendingDeleteId=null;
    if(lastFocus && lastFocus.focus && lastFocus.isConnected) lastFocus.focus();
  }
  /**
   * Close a native dialog (or remove open for older browsers).
   * @param {HTMLDialogElement} dlg Dialog to close.
   */
  function closeDialog(dlg){
    if(typeof dlg.close==='function' && dlg.open){
      dlg.close();
    }else{
      dlg.removeAttribute('open');
      onDialogClosed(dlg);
    }
  }
  /**
   * Return the shared dialog to Add mode.
   */
  function resetAddMode(){
    editingId=null;
    $('dialogTitle').textContent=T('add.title');
    $('dialogDesc').textContent=T('add.desc');
    $('addSubmit').textContent=T('btn.add');
    $('titleField').hidden=true;
    titleInput.value='';
  }
  /**
   * Open the dialog in Add mode with an empty URL field.
   */
  function openAddDialog(){resetAddMode();clearError();input.value='';openDialog(addDialog,input);}
  /**
   * Close the Add/Edit dialog.
   */
  function closeAddDialog(){closeDialog(addDialog);}
  /**
   * Open the shared dialog in Edit mode, prefilled with title and URL.
   * @param {string} id Site id.
   */
  function openEditDialog(id){
    var site=findSite(id);
    if(!site) return;
    editingId=id;
    $('dialogTitle').textContent=T('edit.title');
    $('dialogDesc').textContent=T('edit.desc');
    $('addSubmit').textContent=T('btn.save');
    $('titleField').hidden=false;
    clearError();titleInput.value=displayTitle(site);input.value=site.url;
    openDialog(addDialog,titleInput);
    requestAnimationFrame(function(){titleInput.focus();titleInput.select();});
  }
  /**
   * Open the explanatory dialog.
   */
  function openInfoDialog(){openDialog(infoDialog,$('closeInfo'));}
  /**
   * Close the explanatory dialog.
   */
  function closeInfoDialog(){closeDialog(infoDialog);}
  /**
   * Open the contact dialog, resetting any previous draft or status message
   * so a reopened form never shows a stale "message sent" pill.
   */
  function openContactDialog(){
    var form=$('contactForm'), statusEl=$('contactStatus');
    if(form) form.reset();
    if(statusEl){statusEl.hidden=true;statusEl.textContent='';statusEl.className='c-status';}
    openDialog(contactDialog,$('cfName'));
  }
  /**
   * Close the contact dialog.
   */
  function closeContactDialog(){closeDialog(contactDialog);}
  /**
   * Open the confirmation dialog naming the target site.
   * @param {string} id Site id.
   */
  function openDeleteDialog(id){
    var site=findSite(id);
    if(!site) return;
    pendingDeleteId=id;
    $('deleteCopy').innerHTML=T('delete.copy',{name:esc(displayTitle(site))});
    openDialog(deleteDialog,$('cancelDelete'));
  }
  /**
   * Close the delete confirmation dialog.
   */
  function closeDeleteDialog(){closeDialog(deleteDialog);}
  /**
   * Add backdrop-click, close and Tab-trap handlers to a dialog.
   * @param {HTMLDialogElement} dlg Dialog to wire.
   */
  function wireDialog(dlg){
    dlg.addEventListener('click',function(e){if(e.target===dlg) closeDialog(dlg);});
    dlg.addEventListener('close',function(){onDialogClosed(dlg);});
    dlg.addEventListener('keydown',function(e){
      if(e.key!=='Tab') return;
      var nodes=dlg.querySelectorAll('button,input,select,textarea,a[href],[tabindex]:not([tabindex="-1"])');
      var list=[];
      for(var i=0;i<nodes.length;i++){
        if(!nodes[i].disabled && nodes[i].getClientRects().length) list.push(nodes[i]);
      }
      if(!list.length) return;
      var first=list[0], last=list[list.length-1], active=document.activeElement;
      if(e.shiftKey && (active===first || active===dlg || active===document.body)){
        e.preventDefault(); last.focus();
      }else if(!e.shiftKey && (active===last || active===document.body)){
        e.preventDefault(); first.focus();
      }
    });
  }
  wireDialog(addDialog);wireDialog(infoDialog);wireDialog(deleteDialog);wireDialog(contactDialog);
  var addOpeners=document.querySelectorAll('[data-open-add]');
  for(var i=0;i<addOpeners.length;i++) addOpeners[i].addEventListener('click',openAddDialog);
  var infoOpeners=document.querySelectorAll('[data-open-info]');
  for(var j=0;j<infoOpeners.length;j++) infoOpeners[j].addEventListener('click',openInfoDialog);
  var contactOpeners=document.querySelectorAll('[data-contact-open]');
  for(var k=0;k<contactOpeners.length;k++) contactOpeners[k].addEventListener('click',openContactDialog);
  $('closeAdd').addEventListener('click',closeAddDialog);
  $('cancelAdd').addEventListener('click',closeAddDialog);
  $('closeInfo').addEventListener('click',closeInfoDialog);
  $('closeContact').addEventListener('click',closeContactDialog);
  $('closeDelete').addEventListener('click',closeDeleteDialog);
  $('cancelDelete').addEventListener('click',closeDeleteDialog);
  $('confirmDelete').addEventListener('click',function(){
    var id=pendingDeleteId;
    if(!id) return;
    closeDeleteDialog();
    removeSite(id);
  });

  /* ---------------------------------------------------------------------
   * Contact form (footer envelope icon).
   * Client-side validation first, then a POST to the same endpoint the other
   * tools use. The dialog is only reachable from the footer, so a network
   * failure reports inline and never blocks the watchlist itself.
   * ------------------------------------------------------------------- */
  var contactForm=$('contactForm'), contactStatus=$('contactStatus'), contactSend=$('cfSend');
  /**
   * Show a status line inside the contact dialog.
   * @param {string} msg Status text.
   * @param {boolean} ok True for success styling, false for error styling.
   */
  function contactMsg(msg,ok){
    contactStatus.hidden=false;
    contactStatus.textContent=msg;
    contactStatus.className='c-status '+(ok?'ok':'err');
  }
  if(contactForm) contactForm.addEventListener('submit',function(e){
    e.preventDefault();
    if(contactSend.disabled) return;
    var name=$('cfName').value.trim();
    var email=$('cfEmail').value.trim();
    var message=$('cfMessage').value.trim();
    if(!name){contactMsg(T('contact.errName'),false);$('cfName').focus();return;}
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){contactMsg(T('contact.errEmail'),false);$('cfEmail').focus();return;}
    if(message.length<10){contactMsg(T('contact.errMessage'),false);$('cfMessage').focus();return;}
    var label=contactSend.querySelector('span');
    var oldLabel=label?label.textContent:'';
    contactSend.disabled=true;
    if(label) label.textContent=T('contact.sending');
    var body=new URLSearchParams({
      name:name,email:email,message:message,
      // Honeypot: real users leave this empty; bots fill it in and get dropped.
      website:(document.querySelector('#contactForm [name="website"]')||{}).value||''
    });
    fetch('https://jctansg.alwaysdata.net/contact/',{
      method:'POST',
      headers:{'Content-Type':'application/x-www-form-urlencoded;charset=UTF-8'},
      body:body
    }).then(function(res){
      return res.json().catch(function(){return {};}).then(function(data){
        if(res.ok && data.ok){
          contactForm.reset();
          contactMsg(T('contact.success'),true);
          setTimeout(closeContactDialog,2200);
        }else{
          contactMsg(T('contact.error'),false);
        }
      });
    }).catch(function(){
      contactMsg(T('contact.error'),false);
    }).then(function(){
      contactSend.disabled=false;
      if(label) label.textContent=oldLabel;
    });
  });

  $('addForm').addEventListener('submit',function(e){
    e.preventDefault();
    var url;
    try{url=normalize(input.value);}
    catch(err){showError(err.message);input.focus();return;}
    if(sites.some(function(s){return s.id!==editingId && s.url.toLowerCase()===url.toLowerCase();})){
      showError(T('error.duplicate'));input.focus();return;
    }
    clearError();
    var id=editingId, site;
    var title=titleInput.value.trim()||parts(url).host;
    if(id){
      site=findSite(id);
      if(!site){closeAddDialog();return;}
      site.url=url;
      site.title=title;
      results.set(id,{state:'checking',checkedAt:Date.now()});
      saveSites();renderList();updateSummary();
      closeAddDialog();
      toast(T('toast.updated',{name:title}));
      runCheck(site);
    }else{
      site={id:'s_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,7),url:url,title:'',addedAt:Date.now()};
      sites.push(site);saveSites();input.value='';
      if(filter!=='all'||searchTerm){filter='all';searchTerm='';searchInput.value='';updateChips();}
      renderList();updateSummary();
      closeAddDialog();
      toast(T('toast.added',{name:parts(url).host}));
      runCheck(site);
    }
  });
  input.addEventListener('input',function(){if(!errorEl.hidden)clearError();});
  searchInput.addEventListener('input',function(){
    searchTerm=searchInput.value.trim().toLowerCase();
    applyVisibility();
  });
  $('clearFilters').addEventListener('click',function(){
    searchInput.value='';searchTerm='';filter='all';updateChips();applyVisibility();searchInput.focus();
  });

  /**
   * Sync active styling on the filter chips.
   */
  function updateChips(){
    var chips=document.querySelectorAll('.chip');
    for(var i=0;i<chips.length;i++)chips[i].classList.toggle('active',chips[i].getAttribute('data-filter')===filter);
  }
  document.querySelector('.filters').addEventListener('click',function(e){
    var btn=e.target.closest('.chip');if(!btn)return;
    filter=btn.getAttribute('data-filter');updateChips();applyVisibility();
  });

  /**
   * Close every open row-action menu.
   */
  function closeMenus(){
    var boxes=listEl.querySelectorAll('.row-actions.open');
    for(var i=0;i<boxes.length;i++){
      boxes[i].classList.remove('open');
      var btn=boxes[i].querySelector('.more-btn');
      if(btn) btn.setAttribute('aria-expanded','false');
      var menu=boxes[i].querySelector('.action-menu');
      if(menu) menu.hidden=true;
    }
  }
  /**
   * Open or close one row-action menu.
   * @param {Element} btn Ellipsis button.
   * @param {boolean} focusFirst Move focus to the first item (keyboard activation).
   */
  function toggleMenu(btn,focusFirst){
    var box=btn.closest('.row-actions'), wasOpen=box.classList.contains('open');
    closeMenus();
    if(wasOpen) return;
    box.classList.add('open');
    btn.setAttribute('aria-expanded','true');
    var menu=box.querySelector('.action-menu');
    if(menu) menu.hidden=false;
    if(focusFirst){
      var first=menu&&menu.querySelector('.action-item');
      if(first) first.focus();
    }
  }
  /**
   * Remove a site, invalidate its pending check and offer Undo.
   * @param {string} id Site id.
   */
  function removeSite(id){
    var idx=-1;
    sites.forEach(function(s,i){if(s.id===id)idx=i;});
    if(idx<0) return;
    var gone=sites.splice(idx,1)[0];
    tokens.set(id,(tokens.get(id)||0)+1);
    results.delete(id);saveSites();renderList();updateSummary();
    toast(T('toast.removed',{name:displayTitle(gone)}),{label:T('toast.undo'),run:function(){
      sites.splice(Math.min(idx,sites.length),0,gone);saveSites();
      results.set(gone.id,{state:'checking',checkedAt:Date.now()});
      if(filter!=='all'||searchTerm){filter='all';searchTerm='';searchInput.value='';updateChips();}
      renderList();updateSummary();runCheck(gone);
    }});
  }
  listEl.addEventListener('click',function(e){
    var menuBtn=e.target.closest('[data-menu-btn]');
    if(menuBtn){toggleMenu(menuBtn,e.detail===0);return;}
    var editBtn=e.target.closest('[data-edit]');
    if(editBtn){openEditDialog(editBtn.getAttribute('data-edit'));return;}
    var deleteBtn=e.target.closest('[data-remove]');
    if(deleteBtn){openDeleteDialog(deleteBtn.getAttribute('data-remove'));return;}
  });
  document.addEventListener('click',function(e){
    if(e.target.closest && e.target.closest('.row-actions')) return;
    closeMenus();
  });
  document.addEventListener('keydown',function(e){
    if(e.key==='Escape'){
      var openBtn=listEl.querySelector('.row-actions.open .more-btn');
      if(openBtn){closeMenus();openBtn.focus();}
      return;
    }
    var item=e.target.closest?e.target.closest('.action-item'):null;
    if(!item) return;
    if(e.key==='Tab'){
      var trigger=item.closest('.row-actions').querySelector('.more-btn');
      closeMenus();
      if(trigger) trigger.focus();
      return;
    }
    if(e.key!=='ArrowDown'&&e.key!=='ArrowUp') return;
    var menu=item.closest('.action-menu'), nodes=menu.querySelectorAll('.action-item'), items=[];
    for(var i=0;i<nodes.length;i++) items.push(nodes[i]);
    var at=items.indexOf(item), step=e.key==='ArrowDown'?1:-1;
    e.preventDefault();
    items[(at+step+items.length)%items.length].focus();
  });

  /**
   * Update the theme button label for the active theme.
   */
  function syncThemeLabel(){
    var dark=document.documentElement.getAttribute('data-theme')==='dark';
    var label=T(dark?'theme.toLight':'theme.toDark');
    themeBtn.setAttribute('aria-label',label);themeBtn.title=label;
  }
  themeBtn.addEventListener('click',function(){
    var next=document.documentElement.getAttribute('data-theme')==='dark'?'light':'dark';
    document.documentElement.setAttribute('data-theme',next);
    try{localStorage.setItem(KEY_THEME,next);}catch(e){}
    syncThemeLabel();
  });
  try{
    if(localStorage.getItem(KEY_THEME)===null && localStorage.getItem(OLD_THEME)!==null){
      localStorage.setItem(KEY_THEME,localStorage.getItem(OLD_THEME));
    }
  }catch(e){}
  syncThemeLabel();

  autoEl.addEventListener('change',function(){
    try{localStorage.setItem(KEY_AUTO,autoEl.checked?'1':'0');}catch(e){}
    setupTimer();
  });
  /**
   * Restart or stop the 60-second auto-refresh interval.
   */
  function setupTimer(){
    clearInterval(refreshTimer);
    if(autoEl.checked)refreshTimer=setInterval(checkAll,60000);
  }
  document.addEventListener('visibilitychange',function(){
    if(document.visibilityState!=='visible') return;
    if(!sites.length) return;
    if(Date.now()-lastCheckAt<60000) return;
    checkAll();
  });
  try{
    if(localStorage.getItem(KEY_AUTO)===null && localStorage.getItem(OLD_AUTO)!==null){
      localStorage.setItem(KEY_AUTO,localStorage.getItem(OLD_AUTO));
    }
    // Auto-refresh is on by default: only an explicit "0" (the user switched it
    // off) turns it off, so a first visit or a cleared storage starts polling.
    autoEl.checked=localStorage.getItem(KEY_AUTO)!=='0';
  }catch(e){}

  /* Language selector — one HTML file per language, like pdfmeta. */
  var langSelect=$('langSelect');
  if(langSelect){
    var langBtn=langSelect.querySelector('.lang-btn');
    var langMenu=langSelect.querySelector('.lang-menu');
    var langFull=langBtn.querySelector('.lang-full');
    var langCode=langBtn.querySelector('.lang-code');
    var langItems=langMenu.querySelectorAll('li');
    var curFile=location.pathname.split('/').pop()||'index.html';
    for(var li=0;li<langItems.length;li++){
      var item=langItems[li];
      var active=item.getAttribute('data-value')===curFile;
      item.setAttribute('aria-selected',active?'true':'false');
      if(active){
        if(langFull) langFull.textContent=item.getAttribute('data-full');
        if(langCode) langCode.textContent=item.getAttribute('data-code');
      }
      item.addEventListener('click',function(){location.href=this.getAttribute('data-value');});
    }
    langBtn.addEventListener('click',function(e){
      e.stopPropagation();
      var open=langMenu.hidden;
      langMenu.hidden=!open;
      langBtn.setAttribute('aria-expanded',open?'true':'false');
      var first=langMenu.querySelector('li[aria-selected="true"]')||langMenu.querySelector('li');
      if(open&&first) first.focus();
    });
    document.addEventListener('click',function(e){if(!langSelect.contains(e.target)){langMenu.hidden=true;langBtn.setAttribute('aria-expanded','false');}});
    document.addEventListener('keydown',function(e){
      if(e.key==='Escape'&&!langMenu.hidden){langMenu.hidden=true;langBtn.setAttribute('aria-expanded','false');langBtn.focus();}
      if(!langMenu.hidden&&(e.key==='ArrowDown'||e.key==='ArrowUp')){
        var opts=Array.prototype.slice.call(langMenu.querySelectorAll('li'));
        var at=opts.indexOf(document.activeElement);
        if(at>=0){e.preventDefault();opts[(at+(e.key==='ArrowDown'?1:-1)+opts.length)%opts.length].focus();}
      }
    });
  }

  /* Share — Web Share API with clipboard fallback. */
  var shareBtn=$('shareBtn');
  function doShare(){
    var data={title:document.title,url:location.href};
    if(navigator.share){navigator.share(data).catch(function(){});}
    else if(navigator.clipboard&&navigator.clipboard.writeText){
      navigator.clipboard.writeText(location.href).then(function(){toast(T('lang.copied'));}).catch(function(){});
    }
  }
  if(shareBtn) shareBtn.addEventListener('click',doShare);
  var footShare=$('footShare');
  if(footShare) footShare.addEventListener('click',doShare);

  sites=loadSites();
  sites.forEach(function(s){results.set(s.id,{state:'checking',checkedAt:Date.now()});});
  renderList();updateSummary();
  if(sites.length)checkAll();
  setupTimer();
  setInterval(function(){syncRows();},30000);
})();