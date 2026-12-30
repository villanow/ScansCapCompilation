import actualizar as a, re, json
home=a.descargar("https://samuraiscan.com/")
dec=json.JSONDecoder()
out=[]; hallados=[]
def anda(v,ruta):
    if isinstance(v,dict):
        if "slug" in v and "title" in v: hallados.append((ruta,v))
        else:
            for k,x in v.items(): anda(x,ruta+"."+k)
    elif isinstance(v,list):
        for x in v: anda(x,ruta+"[]")
fin=0
for m in re.finditer(r'(?:\[|\{)\s*"',home):
    if m.start()<fin: continue
    try: v,f=dec.raw_decode(home,m.start())
    except Exception: continue
    if f-m.start()>5000:
        out.append("JSON en %d largo %d antes: %r"%(m.start(),f-m.start(),home[max(0,m.start()-120):m.start()]))
        anda(v,"r"); fin=f
out.append("series halladas %d"%len(hallados))
rutas={}
for r,v in hallados: rutas[r]=rutas.get(r,0)+1
out.append(str(rutas))
def recorta(v):
    if isinstance(v,dict): return {k:recorta(x) for k,x in v.items()}
    if isinstance(v,list): return [recorta(x) for x in v[:3]]
    return v[:120] if isinstance(v,str) else v
for r,v in hallados[:2]: out.append(r+" "+json.dumps(recorta(v),ensure_ascii=False))
out.append("adultas: %d"%sum(1 for r,v in hallados if v.get("isAdult")))
open("diag.txt","w").write("\n".join(out))
