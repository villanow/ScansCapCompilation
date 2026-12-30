# Temporal: muestra la estructura de Samurai Scan para escribir el lector.
import actualizar as a, re
from bs4 import BeautifulSoup
def corta(t, n): return t[:n]
out=[]
home=a.descargar("https://samuraiscan.com/")
s=BeautifulSoup(home,"html.parser")
out.append("== HOME largo %d" % len(home))
links=[x for x in s.select("a[href]") if "/capitulo-" in x["href"]]
out.append("enlaces cap: %d" % len(links))
i=home.find("Capítulo"); out.append(home[max(0,i-1500):i+700])
for m in list(re.finditer(r"\+18|adult",home,re.I))[:12]:
    out.append("-- marca: "+home[max(0,m.start()-150):m.start()+150].replace("\n"," "))
ser=a.descargar("https://samuraiscan.com/the-great-mage-returns-after-4000-years")
s=BeautifulSoup(ser,"html.parser")
out.append("== SERIE largo %d" % len(ser))
for m in s.select("meta[property], meta[name=description], link[rel=canonical]"): out.append(str(m)[:300])
for j in s.select('script[type="application/ld+json"]'): out.append((j.string or "")[:700])
h=s.select_one("h1")
if h:
    p=h.parent.parent
    out.append(re.sub(r"\n\s*\n","\n",str(p))[:3500])
for m in list(re.finditer(r"\+18|data-adult|is_adult",ser,re.I))[:8]:
    out.append("-- marca: "+ser[max(0,m.start()-150):m.start()+150].replace("\n"," "))
open("diag.txt","w").write("\n".join(out))
