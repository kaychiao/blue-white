// Capability links stay in the URL fragment, never in a query, referrer or public config.
(() => {
 window.PrivateLinks={save(storageKey,token){if(!/^[A-Za-z0-9_-]{32,128}$/.test(token))return false;try{sessionStorage.setItem(storageKey,token)}catch{}return true},read(key,storageKey){
  let token='';try{token=sessionStorage.getItem(storageKey)||''}catch{}
  const params=new URLSearchParams(location.hash.slice(1)),incoming=params.get(key);
  if(incoming&&/^[A-Za-z0-9_-]{32,128}$/.test(incoming)){
   token=incoming;try{sessionStorage.setItem(storageKey,token)}catch{}
   params.delete(key);try{history.replaceState(history.state,'',location.pathname+location.search+(params.size?'#'+params.toString():''))}catch{}
  }
  return /^[A-Za-z0-9_-]{32,128}$/.test(token)?token:'';
 }};
})();
