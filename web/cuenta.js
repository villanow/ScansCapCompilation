// Inicio de sesión exclusivamente con Discord, mediante Supabase Auth (PKCE).
// Los dos valores de abajo son públicos. NUNCA pongas aquí la clave Secret de Supabase
// ni el Client Secret de Discord. El perfil lo crea un trigger en la base de datos:
// desde el navegador solo se lee.
(()=>{
const URL_PROYECTO="https://lohajnioslixmvvnyzgy.supabase.co";
const CLAVE_PUBLICA="sb_publishable_d0gzis2N3uS0EMV1pMIsTQ_83bTmiCi";
const REGRESO="https://villanow.github.io/ScansCapCompilation/";
const LIBRERIA="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/dist/umd/supabase.js";
const INTEGRIDAD="sha384-8iyj9fdzaHyaEbnrpV+/XO7DfQDpyCLUCXjvf8ZUSCdo2V6Tl2aFEkgp+PKsaN+p";
const el=id=>document.getElementById(id);
const marca=(k,v)=>{try{if(v===undefined)return sessionStorage.getItem(k);v===null?sessionStorage.removeItem(k):sessionStorage.setItem(k,v)}catch{return null}};
let cliente=null,usuario=null,perfil=null,estado="cargando",aviso="",turno=0,ocupado=false;

// Qué trae la dirección al volver de Discord.
const consulta=new URLSearchParams(location.search),fragmento=new URLSearchParams(location.hash.startsWith("#error")?location.hash.slice(1):"");
const vuelta=consulta.has("code")||consulta.has("error")||fragmento.has("error");
const fallo=consulta.get("error")||fragmento.get("error");
if(fallo)aviso=fallo==="access_denied"?"Cancelaste el inicio de sesión en Discord.":"Discord no pudo completar el inicio de sesión. Inténtalo de nuevo.";

// Quita de la dirección los datos del regreso, sin tocar las rutas con #.
function limpiarDireccion(){const u=new URL(location.href);
["code","error","error_code","error_description"].forEach(k=>u.searchParams.delete(k));
if(u.hash.startsWith("#error"))u.hash="";
if(vuelta&&marca("volver_cuenta"))u.hash="cuenta";
marca("volver_cuenta",null);
if(u.href!==location.href){history.replaceState(null,"",u.href);ruta()}}

const texto=v=>typeof v==="string"&&v.trim()?v.trim():"";
function datosVisibles(){const m=usuario?.user_metadata||{};
const nombre=texto(perfil?.display_name)||texto(m.custom_claims?.global_name)||texto(m.full_name)||texto(m.name)||texto(m.user_name)||"Usuario de Discord";
const foto=[perfil?.avatar_url,m.avatar_url,m.picture].map(texto).find(x=>x.startsWith("https://"))||"";
return{nombre,foto}}
function retrato(caja,{nombre,foto}){caja.textContent=Array.from(nombre)[0].toUpperCase();
if(foto){const i=new Image();i.alt="";i.referrerPolicy="no-referrer";i.onerror=()=>i.remove();i.src=foto;caja.append(i)}}

function pintarCuenta(){
const dentro=estado==="dentro",boton=el("sesion");
el("cta-cargando").hidden=estado!=="cargando";el("cta-fuera").hidden=estado!=="fuera";el("cta-dentro").hidden=!dentro;
el("cta-aviso").textContent=aviso;el("cta-aviso").hidden=!aviso;
el("entrar-discord").disabled=ocupado;el("entrar-discord").textContent=ocupado?"Abriendo Discord…":"Iniciar sesión con Discord";
el("salir").disabled=ocupado;el("salir").textContent=ocupado&&dentro?"Cerrando sesión…":"Cerrar sesión";
boton.classList.toggle("dentro",dentro);
boton.setAttribute("aria-label",dentro?"Mi cuenta":"Iniciar sesión con Discord");
if(dentro){const d=datosVisibles();retrato(el("cta-foto"),d);el("cta-nombre").textContent=d.nombre;retrato(el("sesion-foto"),d)}}

// El trigger puede tardar un momento en crear el perfil: se reintenta, sin escribir nada.
async function leerPerfil(id,mio){
for(const espera of [0,800,2000]){
await new Promise(r=>setTimeout(r,espera));if(mio!==turno)return;
let data=null,error=null;
try{({data,error}=await cliente.from("profiles").select("display_name,avatar_url").eq("id",id).maybeSingle())}catch(e){error=e}
if(mio!==turno)return;
if(data){perfil=data;aviso="";pintarCuenta();return}
if(error)break}
aviso="Entraste, pero todavía no se pudo leer tu perfil. Recarga la página en un momento.";pintarCuenta()}

function cambioDeSesion(sesion){
const nuevo=sesion?.user||null;
if(nuevo&&usuario&&nuevo.id===usuario.id){usuario=nuevo;return}
const mio=++turno;usuario=nuevo;perfil=null;ocupado=false;estado=nuevo?"dentro":"fuera";
if(nuevo)aviso="";
pintarCuenta();
// sincro.js cambia entre la biblioteca local y la de la cuenta.
dispatchEvent(new CustomEvent("cuenta",{detail:{id:nuevo?.id||null,cliente}}));
// Fuera del aviso de Supabase, para no bloquear su gestión de la sesión.
if(nuevo)setTimeout(()=>leerPerfil(nuevo.id,mio),0)}

function cargarLibreria(){return new Promise((bien,mal)=>{
const s=document.createElement("script");s.src=LIBRERIA;s.integrity=INTEGRIDAD;s.crossOrigin="anonymous";
s.onload=()=>window.supabase?bien():mal();s.onerror=()=>{s.remove();mal()};document.head.append(s)})}

async function iniciar(){
try{
await cargarLibreria();
if(!cliente){cliente=window.supabase.createClient(URL_PROYECTO,CLAVE_PUBLICA,{auth:{flowType:"pkce",persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
cliente.auth.onAuthStateChange((_evento,sesion)=>cambioDeSesion(sesion))}
const {error}=await cliente.auth.initialize();
const {data,error:sinComprobar}=await cliente.auth.getSession();
// Si se volvió de Discord y no hay sesión (por ejemplo, en otro navegador), se explica.
if(vuelta&&!aviso&&(error||!data.session))aviso="No se pudo completar el inicio de sesión. Vuelve a intentarlo desde el mismo navegador.";
else if(!aviso&&!data.session&&sinComprobar)aviso="No se pudo comprobar tu sesión. Revisa tu conexión y recarga la página.";
if(!data.session)cambioDeSesion(null);
if(estado==="cargando")cambioDeSesion(data.session);
}catch{estado="fuera";aviso="No se pudo conectar con el servicio de cuentas. Revisa tu conexión y toca el botón para reintentar. El catálogo funciona igual."}
limpiarDireccion();pintarCuenta()}

el("sesion").onclick=()=>{location.hash="cuenta";scrollTo(0,0)};
el("atras3").onclick=()=>{location.hash=""};
el("entrar-discord").onclick=async()=>{
if(ocupado)return;
if(!cliente){estado="cargando";aviso="";pintarCuenta();await iniciar();if(!cliente||usuario)return}
ocupado=true;aviso="";pintarCuenta();
try{marca("volver_cuenta","1");
const {error}=await cliente.auth.signInWithOAuth({provider:"discord",options:{redirectTo:REGRESO}});
if(error)throw error}
catch{marca("volver_cuenta",null);ocupado=false;aviso="No se pudo abrir Discord. Inténtalo de nuevo.";pintarCuenta()}};
el("salir").onclick=async()=>{
if(ocupado||!cliente)return;ocupado=true;aviso="";pintarCuenta();
// Solo cierra la sesión de este navegador. La biblioteca local no se toca.
let error=null;try{({error}=await cliente.auth.signOut({scope:"local"}))}catch(e){error=e}
ocupado=false;
// Sin conexión, Supabase puede borrar la sesión de este navegador y aun así devolver error.
if(error&&usuario)aviso="No se pudo cerrar la sesión. Revisa tu conexión e inténtalo otra vez.";else cambioDeSesion(null);
pintarCuenta()};
// Si se vuelve atrás desde Discord, el botón no debe quedarse bloqueado.
addEventListener("pageshow",e=>{if(e.persisted){ocupado=false;pintarCuenta()}});
// Si no había conexión al abrir, se vuelve a comprobar la sesión al recuperarla.
addEventListener("online",()=>{if(!cliente&&!ocupado)iniciar()});
iniciar();
})();
