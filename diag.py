import actualizar as a, re, json, collections
from bs4 import BeautifulSoup
h=a.descargar("https://visualikigai.cmpunjabrashancard.pk/")
s=BeautifulSoup(h,"html.parser"); out=[]
d=json.loads(s.select_one('script[type="qwik/json"]').string); o=d["objs"]
def val(r,n=0):
    if isinstance(r,str) and re.fullmatch(r"[0-9a-z]+!?~?\*?",r):
        i=int(r.rstrip("!~*"),36)
        if i<len(o):
            v=o[i]
            if isinstance(v,dict): return {k:val(x,n+1) for k,x in v.items()} if n<3 else "{..}"
            if isinstance(v,list): return [val(x,n+1) for x in v[:4]] if n<3 else "[..]"
            return v[:80] if isinstance(v,str) else v
    return r
formas=collections.Counter(tuple(sorted(v)) for v in o if isinstance(v,dict))
for f,c in formas.most_common(30): out.append("%d %s"%(c,",".join(f)[:200]))
vistos=set()
for v in o:
    if isinstance(v,dict) and ("slug" in v or "chapter_count" in v or "chapters" in v):
        k=tuple(sorted(v))
        if k in vistos: continue
        vistos.add(k); out.append("EJ "+json.dumps({x:val(y,1) for x,y in v.items()},ensure_ascii=False)[:700])
out.append("adulto: "+str([val(v.get("isAdultEnabled") or v.get("adultMode")) for v in o if isinstance(v,dict) and ("isAdultEnabled" in v or "adultMode" in v)]))
for t in [x.get_text(" ",strip=True) for x in s.select("h2")]: out.append("H2 "+t)
open("diag.txt","w").write("\n".join(out))
