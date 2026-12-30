import actualizar as a, re, json
from bs4 import BeautifulSoup
s=BeautifulSoup(a.descargar("https://visualikigai.cmpunjabrashancard.pk/"),"html.parser")
o=json.loads(s.select_one('script[type="qwik/json"]').string)["objs"]
def v(r):
    i=int(r.rstrip("!~*"),36); return o[i]
n=sorted({v(x["name"]) for x in o if isinstance(x,dict) and set(x) in ({"id","name","slug"},{"color","covers","href","name","slug"},{"covers","href","name","slug"})})
open("diag.txt","w").write("\n".join(n)+"\nHREFS "+" ".join(sorted({x["href"] for x in s.select('a[href^="/explorar/"]')})))
