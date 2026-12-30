const $=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
async function api(u,body,method){const r=await fetch(u,body?{method:method||'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});const d=await r.json();if(!r.ok){const e=new Error(d.error);e.s=r.status;throw e}return d}
onunhandledrejection=e=>alert(e.reason.message);
const form=f=>Object.fromEntries(new FormData(f));
