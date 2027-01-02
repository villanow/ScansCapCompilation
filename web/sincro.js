// Sincronización de la biblioteca con la cuenta (fase 1: guardadas, favoritas, estados y progreso).
// Sin sesión no hace nada: la web usa la clave local "biblioteca" como siempre.
// Con sesión, cada cuenta tiene su propio almacén "cuenta:<id>" y los cambios pasan
// por las tablas y funciones de Supabase, comparando revisiones. El historial no se envía.
(()=>{
const TOKEN="sb-lohajnioslixmvvnyzgy-auth-token",MARCA="cuenta_activa";
const COLUMNAS="work_id,scan,title,cover_url,page_url,adult,in_library,status,is_favorite,last_chapter,seen_chapter,added_at,library_rev,progress_rev,favorite_rev,updated_at";
// Cada grupo tiene sus campos y las revisiones que exige la base de datos.
const GRUPOS={lib:{campos:["in_library","status"],revs:["library_rev","progress_rev"]},
prog:{campos:["last_chapter"],revs:["progress_rev"]},fav:{campos:["is_favorite"],revs:["favorite_rev"]}};
const VACIO={in_library:false,status:null,is_favorite:false,last_chapter:null,seen_chapter:0};

let yo=null,cliente=null,foto={obras:{},favs:{}},memoria=null,turno=0;
// vistos: las filas y revisiones que había cuando se dibujó la pantalla. Un cambio se compara
// contra lo que la persona vio, no contra lo que haya llegado después.
let vistos={},escribiendo=false,aplazado=false,comprobado=false;
let fase="al día",enCurso=null,otraVez=false,reloj=null,ultimaBajada=0,sinGuardar=false;

const leeLocal=k=>{try{return localStorage.getItem(k)}catch{return null}};
const ponLocal=(k,v)=>{try{v===null?localStorage.removeItem(k):localStorage.setItem(k,v);return true}catch{return false}};
const nuevo=()=>({v:1,base:{},pend:{},historial:[],cargado:false,migrado:false});
function leer(){
if(memoria)return memoria;
try{const d=JSON.parse(leeLocal("cuenta:"+yo));if(d&&d.v===1&&d.base&&d.pend)return d}catch{}
return nuevo()}
function escribir(d){
if(ponLocal("cuenta:"+yo,JSON.stringify(d))){memoria=null;sinGuardar=false}else{memoria=d;sinGuardar=true}}
const cambiar=f=>{const d=leer(),r=f(d);escribir(d);return r};

const igual=(a,b,campos)=>campos.every(c=>(a[c]??null)===(b[c]??null));
const toma=(o,campos)=>Object.fromEntries(campos.map(c=>[c,o[c]??null]));
const cap=n=>Number.isFinite(n)&&n>=0&&n<=100000?n:null;

// Estado que debe verse: lo confirmado por el servidor más lo que falta por enviar.
function efectivo(d,id){
const r={...VACIO,...d.base[id]},p=d.pend[id];
if(p){for(const g in GRUPOS)if(p[g])Object.assign(r,p[g].v);
if(p.seen>r.seen_chapter)r.seen_chapter=p.seen;Object.assign(r,p.meta||{})}
return r}
const segundos=t=>{const n=Date.parse(t);return Number.isFinite(n)?Math.floor(n/1000):undefined};
function vista(d){
const obras={},favs={};
for(const id of new Set([...Object.keys(d.base),...Object.keys(d.pend)])){
const r=efectivo(d,id);if(!r.scan||!r.title)continue;
const o=T.find(x=>x.id===id);
const meta={scan:r.scan,t:o?o.t:r.title,i:o?o.i:r.cover_url||"",h:o?o.h:r.page_url||"",a:o?o.a:!!r.adult};
if(r.in_library){const e={...meta,estado:ESTADOS.includes(r.status)?r.status:"Por comenzar",visto:Number(r.seen_chapter)||0};
const c=r.last_chapter===null?null:Number(r.last_chapter);if(c!==null)e.cap=c;
const alta=segundos(r.added_at);if(alta!==undefined)e.agregada=alta;
const mod=d.pend[id]?.cuando??segundos(r.updated_at);if(mod!==undefined)e.modificada=mod;
obras[id]=e}
if(r.is_favorite)favs[id]={...meta,visto:Number(r.seen_chapter)||0}}
return{obras,favs}}

// Reconstruye la biblioteca que usa la web a partir del almacén de la cuenta.
function mostrar(){
const d=leer(),v=vista(d);
LIB={v:1,migrada:true,pendientes:[],obras:v.obras,favs:v.favs,historial:d.historial};
vistos=JSON.parse(JSON.stringify(d.base));
foto=JSON.parse(JSON.stringify(v))}

// Estado deseado de una obra según una biblioteca {obras, favs}.
function deseado(lib,id){
const e=lib.obras[id],f=lib.favs[id];
return{in_library:!!e,status:e?e.estado:null,is_favorite:!!f,last_chapter:e?cap(e.cap):null,seen:Math.max(cap(e?.visto)??0,cap(f?.visto)??0)}}
const iso=s=>Number.isFinite(s)&&s>946684800?new Date(s*1000).toISOString():null;
const recorta=(t,n)=>Array.from(String(t??"")).slice(0,n).join("");
function metaDe(id,e){
const o=T.find(x=>x.id===id);
const url=u=>{const s=urlSegura(u);return s&&s.length<=2000?s:null};
return{title:recorta(o?o.t:e.t,500),cover_url:url(o?o.i:e.i),page_url:url(o?o.h:e.h),adult:!!(o?o.a:e.a)}}

// La web cambió LIB: se anota solo lo que cambió respecto a lo que se estaba mostrando.
function registrar(){
if(!yo)return;
let hubo=false;
cambiar(d=>{
d.historial=LIB.historial;
const ids=new Set([...Object.keys(LIB.obras),...Object.keys(LIB.favs),...Object.keys(foto.obras),...Object.keys(foto.favs)]);
for(const id of ids){
const antes=deseado(foto,id),ahoraE=deseado(LIB,id);
const grupos=Object.keys(GRUPOS).filter(g=>!igual(antes,ahoraE,GRUPOS[g].campos));
const visto=(ahoraE.in_library||ahoraE.is_favorite)&&ahoraE.seen>antes.seen;
if(!grupos.length&&!visto)continue;
const e=LIB.obras[id]||LIB.favs[id]||foto.obras[id]||foto.favs[id];
if(!e||!e.scan)continue;
const fila=vistos[id],ref={...VACIO,...fila},p=d.pend[id]||(d.pend[id]={});
for(const g of grupos){const G=GRUPOS[g];
if(!p[g])p[g]={b:toma(ref,G.campos),r:fila?toma(fila,G.revs):null};
p[g].v=toma(ahoraE,G.campos);delete p[g].err}
if(visto)p.seen=ahoraE.seen;
p.meta={scan:e.scan,...metaDe(id,e)};
if(!fila){const alta=iso(e.agregada);if(alta)p.meta.added_at=alta}
p.cuando=ahora();delete p.error;hubo=true}});
foto=JSON.parse(JSON.stringify({obras:LIB.obras,favs:LIB.favs}));
if(hubo){avisar();programar(700)}}

const cuantos=d=>Object.values(d.pend).filter(p=>p.error||Object.keys(GRUPOS).some(g=>p[g])||p.seen!==undefined).length;
const chocan=d=>Object.entries(d.pend).filter(([,p])=>Object.keys(GRUPOS).some(g=>p[g]?.choque));

// ---------- Red ----------
class Parada extends Error{constructor(tipo){super(tipo);this.tipo=tipo}}
async function token(mio,uid,c){
const {data}=await c.auth.getSession();
if(mio!==turno)throw new Parada("cambio");
if(!data.session||data.session.user.id!==uid)throw new Parada("sesión");
return data.session.access_token}
// Cada petición lleva el token de esta cuenta: nunca se envían datos de A con la sesión de B.
async function pedir(consulta){
const mio=turno,t=await token(mio,yo,cliente);
const r=await consulta().setHeader("Authorization","Bearer "+t);
if(mio!==turno)throw new Parada("cambio");
if(r.error){
if(!r.status||r.status>=500||r.status===429||r.status===408)throw new Parada("red");
if(r.status===401||r.status===403&&/JWT/i.test(r.error.message||""))throw new Parada("sesión");
const e=new Error(r.error.message);e.dato=true;throw e}
return r.data}

async function traerFila(id){
const f=await pedir(()=>cliente.from("user_library").select(COLUMNAS).eq("work_id",id));
return f[0]||null}
// Da por enviados los grupos; si se volvieron a tocar mientras viajaban, quedan pendientes sobre la nueva revisión.
function anotarVisto(id,fila,enviado){
const v=vistos[id];if(!v){vistos[id]={...fila};return}
for(const g in enviado)Object.assign(v,enviado[g]);
for(const g in GRUPOS){const G=GRUPOS[g],rev=G.revs[0];if(igual(v,fila,G.campos))v[rev]=fila[rev]}}
// Se recuerda qué se mandó, por si la respuesta se pierde.
function marcarEnviado(id,enviado,capitulo){cambiar(x=>{const q=x.pend[id];if(!q)return;
for(const g in enviado)if(q[g])q[g].s=g==="lib"?{...enviado[g],last_chapter:capitulo??null}:{...enviado[g]}})}
function confirmar(d,id,fila,enviado,visto){
d.base[id]=fila;anotarVisto(id,fila,enviado);
const p=d.pend[id];if(!p)return;
for(const g in enviado){if(!p[g])continue;const G=GRUPOS[g];
if(igual(p[g].v,enviado[g],G.campos))delete p[g];else{p[g].b=enviado[g];p[g].r=toma(fila,G.revs);delete p[g].choque}}
if(p.seen!==undefined&&p.seen<=visto)delete p.seen;
if(!Object.keys(GRUPOS).some(g=>p[g])&&p.seen===undefined)delete d.pend[id]}

async function enviarObra(id){
for(let intento=0;intento<4;intento++){
const d=leer(),p=d.pend[id],fila=d.base[id];
if(!p||p.error)return;
const libres=Object.keys(GRUPOS).filter(g=>p[g]&&!p[g].choque);
if(!libres.length&&p.seen===undefined)return;
if(!fila){
// Obra que la cuenta todavía no tiene: alta sin pisar nada.
const r=efectivo(d,id),enviado=Object.fromEntries(libres.map(g=>[g,p[g].v]));
if(!r.in_library&&!r.is_favorite){
// Puede que un alta anterior sí llegara aunque no hubo respuesta: se comprueba antes de olvidar.
const quizas=await traerFila(id);
if(quizas){cambiar(x=>{x.base[id]=quizas});continue}
cambiar(x=>{delete x.pend[id]});return}
const alta={work_id:id,scan:p.meta.scan,title:p.meta.title,cover_url:p.meta.cover_url,page_url:p.meta.page_url,adult:p.meta.adult,
in_library:r.in_library,status:r.in_library?r.status:null,is_favorite:r.is_favorite,last_chapter:r.in_library?r.last_chapter:null,
seen_chapter:r.seen_chapter||0,added_at:p.meta.added_at??(r.in_library?new Date().toISOString():null)};
marcarEnviado(id,enviado,alta.last_chapter);
const hecho=await pedir(()=>cliente.from("user_library").upsert(alta,{onConflict:"user_id,work_id",ignoreDuplicates:true}).select(COLUMNAS));
if(hecho.length){cambiar(x=>confirmar(x,id,hecho[0],enviado,alta.seen_chapter));return}
// Ya existía (por otro dispositivo): se lee y se compara; cero filas no es éxito.
const actual=await traerFila(id);if(!actual)throw new Parada("red");
cambiar(x=>{x.base[id]=actual});continue}
const cambios={},revs={},enviado={},quitar=[],choques=[];
for(const g of libres){const G=GRUPOS[g],c=p[g];
if(igual(fila,c.v,G.campos)){quitar.push(g);continue}
let r=c.r;
if(!r&&igual(fila,c.b,G.campos))r=toma(fila,G.revs);
// Si la cuenta tiene justo lo que este teléfono mandó, el cambio anterior era suyo.
if((!r||!igual(r,fila,G.revs))&&c.s&&igual(fila,c.s,Object.keys(c.s)))r=toma(fila,G.revs);
if(!r||!igual(r,fila,G.revs)){choques.push(g);continue}
Object.assign(cambios,c.v);enviado[g]=c.v;
for(const k of G.revs)revs[k]=r[k]}
// No se puede poner capítulo a una obra que ya no está guardada en la cuenta.
const guardadaDespues="in_library" in cambios?cambios.in_library:fila.in_library;
if(enviado.lib&&!guardadaDespues&&fila.last_chapter!=null&&!("last_chapter" in cambios))cambios.last_chapter=null;
if(!guardadaDespues&&cambios.last_chapter!=null){choques.push("prog");delete enviado.prog;delete cambios.last_chapter}
const visto=p.seen!==undefined&&p.seen>(fila.seen_chapter||0)?p.seen:undefined;
if(visto!==undefined)cambios.seen_chapter=visto;
cambiar(x=>{const q=x.pend[id];if(!q)return;
for(const g of quitar)if(q[g]&&igual(q[g].v,fila,GRUPOS[g].campos))delete q[g];
for(const g of choques)if(q[g])q[g].choque=true;
if(visto===undefined)delete q.seen;
if(!Object.keys(GRUPOS).some(g=>q[g])&&q.seen===undefined)delete x.pend[id]});
if(!Object.keys(cambios).length)return;
for(const k of ["title","cover_url","page_url","adult"])if(p.meta?.[k]!=null&&p.meta[k]!==fila[k])cambios[k]=p.meta[k];
marcarEnviado(id,enviado,"last_chapter" in cambios?cambios.last_chapter:fila.last_chapter);
const res=await pedir(()=>cliente.rpc("update_library_item",{p_work_id:id,p_changes:cambios,
p_library_rev:revs.library_rev??null,p_progress_rev:revs.progress_rev??null,p_favorite_rev:revs.favorite_rev??null}));
if(res.result==="applied"||res.result==="already"&&Object.entries(enviado).every(([g,v])=>igual(res.row,v,GRUPOS[g].campos))){
cambiar(x=>confirmar(x,id,res.row,enviado,visto??0));return}
if(res.result==="not_found")cambiar(x=>{delete x.base[id]});
else cambiar(x=>{x.base[id]=res.row})}}

async function enviar(){
const mio=turno;
for(const id of Object.keys(leer().pend)){
if(mio!==turno)return;
try{await enviarObra(id)}
catch(e){if(!e.dato)throw e;
// La base rechazó este dato: se anota y no se reintenta hasta que la persona lo cambie.
cambiar(d=>{if(d.pend[id])d.pend[id].error=/Límite/.test(e.message)?e.message:"La cuenta no aceptó este cambio."})}}}

async function bajar(){
const filas=[];
for(let desde=0;;desde+=1000){
const parte=await pedir(()=>cliente.from("user_library").select(COLUMNAS).order("work_id").range(desde,desde+999));
filas.push(...parte);if(parte.length<1000)break}
cambiar(d=>{d.base=Object.fromEntries(filas.map(f=>[f.work_id,f]));d.cargado=true});
ultimaBajada=Date.now()}

// Una sola sincronización a la vez (también entre pestañas). bajarTambien: releer la cuenta.
let pideBajar=false;
function sincronizar(bajarTambien){
if(!yo||!cliente)return Promise.resolve();
pideBajar=pideBajar||!!bajarTambien;
if(enCurso){otraVez=true;return enCurso}
clearTimeout(reloj);const mio=turno;
const trabajo=async()=>{
if(mio!==turno)return;
const conBajada=pideBajar||!leer().cargado;pideBajar=false;
fase="sincronizando";avisar();
try{
if(conBajada){await bajar();refrescar()}
await enviar();
fase="al día";if(mio===turno)comprobado=true}
catch(e){if(mio!==turno)return;
if(conBajada)pideBajar=true;
fase=e.tipo==="sesión"?"sesión":"sin conexión";
if(fase==="sin conexión")programar(30000)}
if(mio!==turno)return;
refrescar()};
const conCandado=()=>navigator.locks?navigator.locks.request("scanscap-sync",trabajo):trabajo();
enCurso=conCandado().catch(()=>{fase="sin conexión"}).finally(()=>{
if(mio!==turno)return;
enCurso=null;
if(otraVez){otraVez=false;if(fase==="al día")programar(100)}});
return enCurso}
function programar(ms){clearTimeout(reloj);reloj=setTimeout(()=>sincronizar(false),ms)}

// ---------- Interfaz ----------
let pintado="";
function refrescar(){if(!yo)return;
if(escribiendo||document.activeElement?.id==="est"){aplazado=true;avisar();return}
aplazado=false;mostrar();
const ahoraP=JSON.stringify(foto)+textoEstado();
if(ahoraP!==pintado){pintado=ahoraP;if(estadoCarga==="ok")pintar();
const y=$("ficha").scrollTop;ruta();$("ficha").scrollTop=y}
avisar()}
const retomar=ms=>setTimeout(()=>{if(aplazado)refrescar()},ms);
const soltarEdicion=()=>{escribiendo=false;retomar(0)};
document.addEventListener("input",e=>{if(e.target.id==="cap")escribiendo=true});
document.addEventListener("click",e=>{if(e.target.closest("#gcap"))soltarEdicion()});
document.addEventListener("change",e=>{if(e.target.id==="est"){e.target.blur();soltarEdicion()}});
document.addEventListener("focusout",e=>{if(e.target.id==="est")retomar(300)});
addEventListener("hashchange",soltarEdicion);
function textoEstado(){
const d=leer(),n=cuantos(d);
if(fase==="sesión")return"vuelve a iniciar sesión para sincronizar";
if(fase==="sin conexión"||!navigator.onLine)return n?`sin conexión, ${n} pendiente${n>1?"s":""}`:"sin conexión";
if(chocan(d).length)return"hay cambios distintos por revisar";
if(!d.cargado)return"cargando tu cuenta…";
if(!comprobado&&!n)return"comprobando tu cuenta…";
return n||fase==="sincronizando"?"sincronizando…":"sincronizada con tu cuenta"}
const describe=(g,v)=>g==="lib"?(v.in_library?`guardada como ${v.status}`:"sin guardar"):g==="prog"?(v.last_chapter===null?"sin capítulo":`capítulo ${v.last_chapter}`):(v.is_favorite?"favorita":"no favorita");
function hayLocales(){
try{const d=JSON.parse(leeLocal("biblioteca"));return Object.keys(d?.obras||{}).length+Object.keys(d?.favs||{}).filter(k=>!d.obras?.[k]).length}catch{return 0}}
function avisar(){
const caja=$("sinc"),franja=$("sinc-franja");if(!caja)return;
caja.hidden=!yo;
if(!yo){franja.hidden=true;$("sinc-lista").textContent="";$("sinc-subir").hidden=true;return}
const d=leer(),locales=hayLocales(),choques=chocan(d),errores=Object.entries(d.pend).filter(([,p])=>p.error);
$("sinc-estado").textContent="Biblioteca: "+textoEstado()+(sinGuardar?". Este navegador no deja guardar: no cierres la página.":".");
const ofrecer=d.cargado&&!d.migrado&&locales>0;
$("sinc-subir").hidden=!(d.cargado&&locales>0);
$("sinc-subir-txt").textContent=`Este teléfono tiene ${locales} obra${locales>1?"s":""} guardada${locales>1?"s":""} o favorita${locales>1?"s":""} sin sesión. ${d.migrado?"Puedes volver a combinarlas con tu cuenta.":"¿Quieres agregarlas a tu cuenta? Nada se borra del teléfono."}`;
const nombre=(id,p)=>esc(p.meta?.title||d.base[id]?.title||id)+" · "+esc(p.meta?.scan||d.base[id]?.scan||"");
$("sinc-lista").innerHTML=choques.map(([id,p])=>{const fila={...VACIO,...d.base[id]},gs=Object.keys(GRUPOS).filter(g=>p[g]?.choque);
return`<div class="choque"><b>${nombre(id,p)}</b><span>En tu cuenta: ${esc(gs.map(g=>describe(g,fila)).join(", "))}</span><span>En este teléfono: ${esc(gs.map(g=>describe(g,p[g].v)).join(", "))}</span><div class="acc2"><button type="button" data-cuenta="${esc(id)}">Usar lo de la cuenta</button><button type="button" data-mio="${esc(id)}">Usar lo de este teléfono</button></div></div>`}).join("")
+errores.map(([id,p])=>`<div class="choque"><b>${nombre(id,p)}</b><span>${esc(p.error)}</span><div class="acc2"><button type="button" data-cuenta="${esc(id)}">Descartar este cambio</button></div></div>`).join("");
franja.hidden=!(ofrecer||choques.length||errores.length);
$("sinc-franja-txt").textContent=choques.length||errores.length?"Hay cambios que necesitan que decidas.":"Tienes obras en este teléfono que no están en tu cuenta."}

function decidir(id,mio){
cambiar(d=>{const p=d.pend[id];if(!p)return;
if(!mio&&p.error){delete d.pend[id];return}
const fila={...VACIO,...d.base[id]};
for(const g in GRUPOS){if(!p[g]?.choque)continue;
if(!mio){delete p[g];continue}
const G=GRUPOS[g];p[g].b=toma(fila,G.campos);p[g].r=d.base[id]?toma(fila,G.revs):null;delete p[g].choque}
// Conservar lo del teléfono en una obra que ya no está guardada implica volver a guardarla.
if(mio&&p.prog?.v.last_chapter!=null&&!efectivo(d,id).in_library){
const est={in_library:true,status:"Leyendo"};
p.lib={v:est,b:toma(fila,GRUPOS.lib.campos),r:d.base[id]?toma(fila,GRUPOS.lib.revs):null}}
if(!Object.keys(GRUPOS).some(g=>p[g])&&p.seen===undefined)delete d.pend[id]});
refrescar();sincronizar(true)}

// ---------- Sesión ----------
function entrar(id){
if(yo===id)return;
turno++;yo=id;memoria=null;comprobado=false;escribiendo=false;aplazado=false;pintado="";enCurso=null;otraVez=false;fase="al día";ponLocal(MARCA,id);
mostrar();cerrarResumen();if(estadoCarga==="ok"){ponerAlDia();pintar()}ruta();avisar()}
function salir(){
if(!yo){ponLocal(MARCA,null);return}
// Se guarda lo que falta por enviar; la copia de los datos de la cuenta se borra de este navegador.
cambiar(d=>{d.base={};d.cargado=false});
turno++;clearTimeout(reloj);yo=null;cliente=null;memoria=null;enCurso=null;vistos={};escribiendo=false;aplazado=false;ponLocal(MARCA,null);
$("sinc-resultado").hidden=true;$("sinc-preferir").hidden=true;
cerrarResumen();recargarDatos();ruta();avisar()}

addEventListener("cuenta",e=>{
const {id,cliente:c}=e.detail;
if(id){if(yo&&yo!==id)salir();cliente=c;entrar(id);sincronizar(true)}
// Sin conexión puede no confirmarse la sesión: mientras siga guardada, no se cambia de modo.
else if(!leeLocal(TOKEN))salir()});
addEventListener("online",()=>sincronizar(true));
addEventListener("offline",()=>{if(yo)avisar()});
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&Date.now()-ultimaBajada>60000)sincronizar(true)});
addEventListener("storage",e=>{
if(yo&&e.key===TOKEN&&e.newValue===null)salir();
else if(yo&&e.key==="cuenta:"+yo)refrescar()});

document.addEventListener("click",e=>{
const m=e.target.closest("[data-mio]"),c=e.target.closest("[data-cuenta]");
if(m)decidir(m.dataset.mio,true);else if(c)decidir(c.dataset.cuenta,false)});

window.SINCRO={
activo:()=>!!yo,registrar,textoEstado,mostrar,
cargado:()=>!!yo&&leer().cargado,
marcarMigrado:()=>{if(yo){cambiar(d=>{d.migrado=true});avisar()}},
ahora:()=>sincronizar(true)};

// Al abrir la web con una sesión guardada se muestra enseguida el almacén de esa cuenta.
const previa=leeLocal(MARCA);
if(previa&&leeLocal(TOKEN))entrar(previa);
})();
