# Temporal: estructura de la portada de Ikigai (solo "/", permitida por robots.txt).
import actualizar as a, re
from bs4 import BeautifulSoup
out=[]
try:
    h=a.descargar("https://visualikigai.cmpunjabrashancard.pk/")
    s=BeautifulSoup(h,"html.parser")
    out.append("largo %d"%len(h))
    l=[x for x in s.select('a[href*="/series/"]')]
    out.append("enlaces series %d, capitulos %d"%(len(l),len(s.select('a[href*="/capitulo/"]'))))
    vistos=0
    for x in s.select('a[href*="/capitulo/"]')[:1]+l[:1]+l[len(l)//2:len(l)//2+1]:
        p=x
        for i in range(3):
            if p.parent and len(str(p.parent))<3500: p=p.parent
        out.append("---- "+re.sub(r'\s(class|q:[a-z]+|on:[a-z]+)="[^"]*"','',str(p))[:2500])
    for m in list(re.finditer(r"\+18|adult|mature|erotic",h,re.I))[:15]:
        out.append("-- marca: "+h[max(0,m.start()-160):m.start()+120].replace("\n"," "))
except Exception as e:
    out.append("error %r"%e)
open("diag.txt","w").write("\n".join(out))
