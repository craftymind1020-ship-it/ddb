const DEF={upi:'',shop_lat:'30.2869',shop_lon:'78.0070',default_fee:'60',free_above:'1999',pin_rules:'',km_rules:'5=40\n15=70\n50=120'};
const J=(d,s=200,h={})=>Response.json(d,{status:s,headers:h});
const bad=(m,s=400)=>{throw Object.assign(new Error(m),{s})};
const enc=new TextEncoder(),hex=b=>[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');
const str=(v,n=200)=>String(v??'').trim().slice(0,n);
async function sign(env,s){if(!env.SESSION_SECRET)bad('Server secret not set',500);
 const k=await crypto.subtle.importKey('raw',enc.encode(env.SESSION_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);return hex(await crypto.subtle.sign('HMAC',k,enc.encode(s)))}
async function cookie(env,name,data,age){const p=btoa(JSON.stringify({...data,c:name,exp:Date.now()+age*1000}));
 return{'Set-Cookie':`${name}=${p}.${await sign(env,p)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`}}
async function session(req,env,name){const m=(req.headers.get('Cookie')||'').match(new RegExp('(?:^|; )'+name+'=([^;]+)'));if(!m)return;
 const[p,s]=m[1].split('.');if(s!==await sign(env,p))return;const d=JSON.parse(atob(p));if(d.c===name&&d.exp>Date.now())return d}
async function hash(pw,salt){const k=await crypto.subtle.importKey('raw',enc.encode(pw),'PBKDF2',false,['deriveBits']);
 return hex(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:enc.encode(salt),iterations:20000},k,256))}
async function limit(env,k,max){const now=Math.floor(Date.now()/1000);
 const r=await env.DB.prepare('INSERT INTO hits VALUES(?1,1,?2) ON CONFLICT(k) DO UPDATE SET n=CASE WHEN ?2-t>900 THEN 1 ELSE n+1 END,t=CASE WHEN ?2-t>900 THEN ?2 ELSE t END RETURNING n').bind(k,now).first();
 if(r.n>max)bad('Too many attempts. Try again in 15 minutes.',429)}
async function settings(env){const{results}=await env.DB.prepare('SELECT * FROM settings').all();return{...DEF,...Object.fromEntries(results.map(r=>[r.k,r.v]))}}
const rules=t=>t.split('\n').map(l=>l.split('=').map(x=>x.trim())).filter(r=>r[0]&&r[1]!==undefined);
async function fee(env,s,sub,address,pin){
 if(+s.free_above&&sub>=+s.free_above)return 0;
 const p=rules(s.pin_rules).filter(r=>pin.startsWith(r[0])).sort((a,b)=>b[0].length-a[0].length)[0];if(p)return+p[1];
 if(env.GEOAPIFY_KEY)try{const g=await(await fetch(`https://api.geoapify.com/v1/geocode/search?text=${encodeURIComponent(address+', '+pin+', India')}&filter=countrycode:in&limit=1&format=json&apiKey=${env.GEOAPIFY_KEY}`)).json();
  const a=g.results?.[0];if(a){const r=Math.PI/180,x=(a.lat-s.shop_lat)*r,y=(a.lon-s.shop_lon)*r*Math.cos(a.lat*r),km=6371*Math.hypot(x,y);
  const m=rules(s.km_rules).sort((a,b)=>a[0]-b[0]).find(r=>km<=+r[0]);if(m)return+m[1]}}catch{}
 return+s.default_fee}
async function cart(env,items){if(!Array.isArray(items)||!items.length||items.length>30)bad('Cart is empty');const out=[];
 for(const i of items){const p=await env.DB.prepare('SELECT * FROM products WHERE id=? AND active=1').bind(+i.id).first();
  const q=Math.floor(+i.qty);if(!p||!(q>0&&q<=20))bad('A cart item is unavailable. Remove it and try again.');
  if(!JSON.parse(p.sizes).includes(i.size)||!JSON.parse(p.colors).includes(i.color))bad('Choose size and colour again for '+p.name);
  out.push({id:p.id,name:p.name,size:i.size,color:i.color,qty:q,price:p.price})}
 return{items:out,sub:out.reduce((a,i)=>a+i.price*i.qty,0)}}
const LIST='SELECT p.*,(SELECT ROUND(AVG(stars),1) FROM reviews WHERE product_id=p.id) rating,(SELECT COUNT(*) FROM reviews WHERE product_id=p.id) count FROM products p';
const parse=r=>({...r,sizes:JSON.parse(r.sizes),colors:JSON.parse(r.colors),images:JSON.parse(r.images)});
async function api(req,env,url){
 const path=url.pathname,M=req.method,DB=env.DB,ip=req.headers.get('CF-Connecting-IP')||'x';
 if(M!=='GET'){const o=req.headers.get('Origin');if(o&&o!==url.origin)bad('Forbidden',403)}
 const b=M==='GET'?{}:await req.json().catch(()=>({}));
 if(path.startsWith('/img/')){const r=await DB.prepare('SELECT data FROM images WHERE id=?').bind(path.slice(5)).first();if(!r)bad('Not found',404);
  return new Response(Uint8Array.from(atob(r.data),c=>c.charCodeAt(0)),{headers:{'Content-Type':'image/jpeg','Cache-Control':'public,max-age=31536000'}})}
 if(path==='/api/products')return J((await DB.prepare(LIST+' WHERE active=1 ORDER BY id DESC').all()).results.map(parse));
 if(path==='/api/reviews'&&M==='GET')return J((await DB.prepare('SELECT name,stars,body,created FROM reviews WHERE product_id=? ORDER BY created DESC').bind(url.searchParams.get('p')).all()).results);
 if(path==='/api/config'){const s=await settings(env);return J({upi:s.upi})}
 if(path==='/api/register'||path==='/api/login'){
  await limit(env,'u'+ip,15);const phone=str(b.phone,10),pw=String(b.password||'').slice(0,100);
  if(!/^\d{10}$/.test(phone)||pw.length<8)bad('Enter a 10 digit mobile number and a password of 8+ characters');
  let u=await DB.prepare('SELECT * FROM users WHERE phone=?').bind(phone).first();
  if(path==='/api/register'){if(u)bad('This number already has an account. Sign in.');if(!str(b.name))bad('Enter your name');
   const salt=crypto.randomUUID();u=await DB.prepare('INSERT INTO users(phone,name,salt,hash) VALUES(?,?,?,?) RETURNING *').bind(phone,str(b.name,60),salt,await hash(pw,salt)).first()}
  else if(!u||u.hash!==await hash(pw,u.salt))bad('Wrong mobile number or password');
  return J({name:u.name,phone},200,await cookie(env,'u',{id:u.id,name:u.name,phone},2592000))}
 if(path==='/api/logout')return J({},200,{'Set-Cookie':'u=; Path=/; Max-Age=0'});
 if(path==='/api/admin/login'){await limit(env,'a'+ip,5);
  if(!env.ADMIN_PASSWORD||env.ADMIN_PASSWORD.length<12)bad('Set an ADMIN_PASSWORD secret of 12+ characters',500);
  if(await sign(env,String(b.password))!==await sign(env,env.ADMIN_PASSWORD))bad('Wrong password',401);
  return J({},200,await cookie(env,'a',{},28800))}
 if(path.startsWith('/api/admin/')){
  if(!await session(req,env,'a'))bad('Sign in',401);
  if(path==='/api/admin/products'){
   if(M==='GET')return J((await DB.prepare(LIST+' ORDER BY id DESC').all()).results.map(parse));
   if(M==='DELETE'){await DB.prepare('DELETE FROM products WHERE id=?').bind(b.id).run();return J({})}
   const images=(b.images||[]).slice(0,5);
   for(const d of b.newImages||[]){const id=crypto.randomUUID();if(d.length>900000)bad('Photo too large');await DB.prepare('INSERT INTO images VALUES(?,?)').bind(id,d).run();images.push('/img/'+id)}
   const list=v=>JSON.stringify(str(v,500).split(',').map(x=>x.trim()).filter(Boolean));
   if(!str(b.name)||!(+b.price>0)||list(b.sizes)==='[]'||list(b.colors)==='[]')bad('Name, price, sizes and colours are required');
   const v=[str(b.name),str(b.category,60),str(b.description,2000),Math.round(Math.max(+b.mrp||0,+b.price)),Math.round(+b.price),list(b.sizes),list(b.colors),JSON.stringify(images),b.active?1:0];
   await DB.prepare(b.id?'UPDATE products SET name=?,category=?,description=?,mrp=?,price=?,sizes=?,colors=?,images=?,active=? WHERE id=?':'INSERT INTO products(name,category,description,mrp,price,sizes,colors,images,active) VALUES(?,?,?,?,?,?,?,?,?)').bind(...v,...(b.id?[b.id]:[])).run();return J({})}
  if(path==='/api/admin/orders'){
   if(M==='GET')return J((await DB.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 500').all()).results);
   await DB.prepare('UPDATE orders SET status=?,paid=? WHERE id=?').bind(str(b.status,20),b.paid?1:0,b.id).run();return J({})}
  if(path==='/api/admin/settings'){
   if(M==='GET')return J(await settings(env));
   for(const k in DEF)await DB.prepare('INSERT OR REPLACE INTO settings VALUES(?,?)').bind(k,str(b[k],3000)).run();return J({})}}
 const u=await session(req,env,'u');
 if(path==='/api/me')return J(u?{name:u.name,phone:u.phone}:null);
 if(!u)bad('Please sign in first',401);
 if(path==='/api/reviews'){const n=Math.round(+b.stars);if(!(n>=1&&n<=5))bad('Pick 1 to 5 stars');
  await DB.prepare('INSERT OR REPLACE INTO reviews(product_id,user_id,name,stars,body) VALUES(?,?,?,?,?)').bind(+b.id,u.id,u.name,n,str(b.body,1000)).run();return J({})}
 if(path==='/api/orders')return J((await DB.prepare('SELECT * FROM orders WHERE user_id=? ORDER BY id DESC').bind(u.id).all()).results);
 if(path==='/api/quote'||path==='/api/order'){
  await limit(env,'q'+u.id,40);
  const address=str(b.address,400),pin=str(b.pin,6);if(address.length<10||!/^\d{6}$/.test(pin))bad('Enter your full address and 6 digit PIN code');
  const c=await cart(env,b.items),s=await settings(env),d=await fee(env,s,c.sub,address,pin),total=c.sub+d;
  if(path==='/api/quote')return J({sub:c.sub,delivery:d,total});
  if(!['COD','UPI','WHATSAPP'].includes(b.method)||!str(b.name)||!/^\d{10}$/.test(b.phone))bad('Check your name, mobile number and payment option');
  const utr=str(b.utr,12);if(b.method==='UPI'&&!/^\d{12}$/.test(utr))bad('Enter the 12 digit UTR number from your payment app');
  const o=await DB.prepare('INSERT INTO orders(user_id,name,phone,address,pin,items,delivery,total,method,utr) VALUES(?,?,?,?,?,?,?,?,?,?) RETURNING id').bind(u.id,str(b.name,60),b.phone,address,pin,JSON.stringify(c.items),d,total,b.method,utr).first();
  return J({id:o.id,total,items:c.items})}
 bad('Not found',404)}
export default{async fetch(req,env){try{return await api(req,env,new URL(req.url))}catch(e){if(!e.s)console.error(e);return J({error:e.s?e.message:'Something went wrong'},e.s||500)}}};
