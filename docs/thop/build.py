"""Generate the house HTML input and navigation from the GitHub-readable source."""
import re, subprocess
from pathlib import Path
from figures import draw, packages
draw()
md=Path("README.md").read_text()
def render(s):
    return subprocess.check_output(["pandoc","-f","gfm","-t","html5","--wrap=none"],input=s,text=True)
record,title,rest=md.split("\n",2)
head,body=rest.split("## ",1)
body="## "+body
body=body.replace("<!-- packages -->","\n".join("| `"+name+"` | "+purpose+" |" for _,name,purpose in packages))
rail={}
def link(label,ident,group):
    rail.setdefault(group,[]).append(f'<li><a href="#{ident}">{label}</a></li>')
def section(m):
    n=len(rail.get("Contents",[]))+1
    name=m[1]
    ident=re.sub(r'[^a-z0-9]+','-',name.lower())
    link(f'<span class="n">{n}</span>{name}',ident,"Contents")
    return f'<h2 id="{ident}"><span class="n">Section {n}</span>{name}</h2>'
def image(m):
    n=len(rail.get("Figures",[]))+1
    caption,path=m.groups()
    link(caption,'fig'+str(n),'Figures')
    return f'<figure id="fig{n}"><img src="{path}" alt="{caption}"><figcaption><span class="lbl">Figure {n}</span>{caption}</figcaption></figure>'
def table(m):
    n=len(rail.get("Tables",[]))+1
    link(m[1],"tbl"+str(n),"Tables")
    return render(m[2]).replace("<table>",f'<table id="tbl{n}"><caption><span class="lbl">Table {n}</span>{m[1]}</caption>')
body=re.sub(r'^## (.+)$',section,body,flags=re.M)
body=re.sub(r'^!\[(.+?)\]\((diagrams/.*?\.svg)\)$',image,body,flags=re.M)
body=re.sub(r'^\*\*(.+?)\*\*\n\n((?:\|.*\n)+)',table,body,flags=re.M)
body=re.sub(r"^\*\*Checking a learning outcome link\*\*\n\n((?:\d\. .*\n)+)",lambda m:'<figure id="alg1">'+render(m[1])+'<figcaption><span class="lbl">Algorithm 1</span>Checking a learning outcome link</figcaption></figure>',body,flags=re.M)
body=render(body)
for term in ["revision","sidecar","checkpoint","fingerprint"]:
    body=body.replace(f'<strong>{term.capitalize()}.</strong>',f'<strong id="g-{term}">{term.capitalize()}</strong>.<strong></strong>')
    body=body.replace(f'<a href="#glossary">{term}</a>',f'<a href="#g-{term}">{term}</a>')
body=body.replace('<strong></strong>', '')
body=re.sub(r'href="\.\./\.\./','href="https://github.com/nurkkala/amanuensis/blob/main/',body)
body=body.replace('href="../user-guide.md','href="https://github.com/nurkkala/amanuensis/blob/main/docs/user-guide.md')
nav="".join('<p class="rail-title">'+key+'</p><ol>'+"".join(v)+"</ol>" for key,v in rail.items())
header=render(head).replace('<table>','<table class="provenance">')
Path('index.html').write_text(record+"""
<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Theory of Operation · Amanuensis</title><link rel="stylesheet" href="style.css">
<script>try{let theme=localStorage.getItem("am-paper");if(theme==="dark"||theme==="light")document.documentElement.dataset.theme=theme}catch{}</script>
</head><body><div class="shell"><nav class="rail" aria-label="Contents">"""+nav+"""</nav><main>
<header class="title-block"><label>Theme <select id="theme"><option>system</option><option>light</option><option>dark</option></select></label>
<p class="eyebrow">Theory of Operation</p><h1>Amanuensis</h1>"""+header+"""<!--STAMP--></header>"""+body+"""
<!--COLOPHON--></main></div>
<dialog id="zoom" aria-label="Enlarged diagram"><button type="button">Close</button></dialog>
<script>
const zoom=document.querySelector("#zoom");zoom.querySelector("button").onclick=()=>zoom.close();
for(const svg of document.querySelectorAll("figure svg")){
  svg.tabIndex=0;
  const show=()=>{zoom.querySelector("svg")?.remove();const copy=svg.cloneNode(true);zoom.append(copy);zoom.showModal()};
  svg.onclick=show;svg.onkeydown=e=>{if(e.key==="Enter")show()};
}
</script><script>let control=document.querySelector("#theme");control.value=document.documentElement.dataset.theme||"system";control.onchange=()=>{if(control.value==="system")delete document.documentElement.dataset.theme;else document.documentElement.dataset.theme=control.value;try{localStorage.setItem("am-paper",control.value)}catch{}}</script></body></html>""")
