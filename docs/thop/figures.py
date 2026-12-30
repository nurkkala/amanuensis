"""Generate the diagrams from the same relationships the text describes."""
from html import escape
from pathlib import Path
import layered

def picture(name,height,title,body):
    svg=f"""<svg xmlns="http://www.w3.org/2000/svg" width="760" height="{height}" viewBox="0 0 760 {height}" role="img" aria-label="{escape(title)}">
<title>{escape(title)}</title>
<defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0 0L7 3L0 6Z" fill="#19766d"/></marker></defs>
<rect width="760" height="{height}" rx="16" fill="#f4f8f7"/>
<g font-family="system-ui,sans-serif" font-size="16" fill="#142d36" text-anchor="middle">{body}</g></svg>"""
    Path("diagrams/"+name+".svg").write_text(svg)

def text(x,y,label,bold=False):
    return f'<text x="{x}" y="{y}" font-weight="{650 if bold else 450}">{escape(label)}</text>'
def line(a,b,c,d,dash=False):
    return f'<path d="M{a} {b} L{c} {d}" stroke="#19766d" stroke-width="2" stroke-dasharray="{"6 4" if dash else "none"}" marker-end="url(#arrow)"/>'
def box(x,y,label,w=182):
    return f'<rect x="{x-w/2}" y="{y-23}" width="{w}" height="46" rx="8" fill="#d9eee9" stroke="#19766d"/>'+text(x,y+6,label,True)
def sequence(name,roles,events):
    x=[102,380,658]
    h=97+len(events)*58
    body=""
    for n,(cx,role) in enumerate(zip(x,roles)):
        calls=[i for i,(a,b,_) in enumerate(events) if n in (a,b)]
        body+=box(cx,38,role)+f'<path d="M{cx} 61V{h-10}" stroke="#768d94" stroke-dasharray="5 4"/><rect x="{cx-5}" y="{96+min(calls)*58}" width="10" height="{(max(calls)-min(calls))*58+38}" fill="#f8d38e" stroke="#936315"/>'
    for i,(a,b,label) in enumerate(events):
        y=115+i*58
        edge=6 if a<b else -6
        body+=line(x[a]+edge,y,x[b]-edge,y,a>b)+text((x[a]+x[b])/2,y-10,label)
    picture(name,h," → ".join(roles),body)

packages=[("shared","shared","Defines file formats, request shapes, and curriculum rules."),("server","server","Checks permissions and revisions, calls models, and writes files."),("editor","src/editor","Translates Markdown and tracks passages through edits."),("desk","src/components","Presents selections, model replies, diagrams, and decisions.")]
def draw():
    picture("propagation",252,"An input drives a calculation. A changed measurement prompts a separate review.",
      text(380,28,"Calculated values",True)+box(120,68,"4 tasks")+line(212,68,286,68)+box(380,68,"tasks × 6")+line(472,68,547,68)+box(640,68,"24 units")+
      text(380,139,"Possible consequences",True)+box(120,184,"10 ms → 30 ms")+line(212,184,286,184)+box(380,184,"Old value in text")+line(472,184,547,184,True)+box(640,184,"Conclusion")+
      text(380,233,"The author reviews the match and decides whether the conclusion still holds."))

    picture("trial",211,"Only earlier student reading and the selected task enter the simulation.",
      box(120,45,"Earlier reading")+box(380,45,"Chosen task")+box(640,45,"Later sections")+
      line(120,69,240,115)+line(380,69,320,115)+box(278,140,"Student edition",202)+
      line(380,140,530,140)+box(630,140,"Model request")+text(456,125,"Inspect first")+
      text(640,92,"Excluded")+text(278,192,"Omit marked answers and teacher notes"))

    svg,_=layered.render([dict(id=i,label=n) for i,n,_ in packages],[("desk","editor"),("editor","shared"),("server","shared")],root_id="packages",aria="Direct dependencies among selected packages")
    Path("diagrams/packages.svg").write_text(svg)
    picture("context",266,"The local service controls access to files and model providers.",
      box(108,128,"Author")+line(199,128,286,128)+box(380,128,"Local desk")+line(474,128,565,128)+box(656,128,"Files and history")+
      line(380,104,380,70)+box(380,43,"Local model")+line(380,152,380,195,True)+box(380,220,"External service")+text(536,183,"Approval required"))
    picture("architecture",239,"Browser and server communicate through requests and responses.",
      text(195,34,"Browser",True)+text(565,34,"Local server",True)+box(110,102,"Write")+line(202,102,285,102)+box(380,102,"Request check")+line(472,102,558,102)+box(651,102,"Handler")+
      line(651,126,651,184)+line(651,184,110,184)+line(110,184,110,127)+text(380,172,"Saved revision, graph inputs, or streamed reply"))
    sequence("save",["Editor","Local server","Disk"],[(0,1,"Text + base revision"),(1,2,"Read current file"),(2,1,"Contents"),(1,2,"If current, replace file"),(1,0,"Revision or conflict")])
    sequence("approval",["Writer’s tab","Local server","Provider"],[(0,1,"Request a rewrite"),(1,0,"Show exact request"),(0,1,"Approve once"),(1,2,"Send approved content"),(2,1,"Return proposed wording"),(1,0,"Display differences")])
    sequence("publish",["Browser","Export service","Converter"],[(0,1,"Save and request HTML"),(1,2,"Resolved Markdown"),(2,1,"HTML output"),(1,0,"Temporary result"),(0,1,"Retrieve preview")])
    body=""
    for x,name,attrs in [(120,"Outcome",["owner","lessonId","text"]),(380,"OutcomeLink",["owner, source","lessonId, sectionId","stage, stamp"]),(640,"Evidence",["source document","sectionId","text, stamp"])]:
        body+=f'<rect x="{x-102}" y="35" width="204" height="160" fill="#fff" stroke="#19766d"/><path d="M{x-102} 80h204" stroke="#19766d"/>'+text(x,64,name,True)
        for i,item in enumerate(attrs):body+=text(x,108+i*29,item)
    picture("links",226,"Each confirmed link joins a learning outcome to one source passage.",body+line(278,115,222,115)+line(482,115,538,115)+text(249,103,"1")+text(509,103,"1"))
    picture("course",246,"Only current links support the learning outcome.",box(123,61,"Teaching")+box(123,184,"Practice")+line(215,61,288,112)+line(215,184,288,134)+box(380,123,"Outcome")+line(472,112,543,61)+line(472,134,543,184,True)+box(635,61,"Sum · confirmed")+box(635,184,"Form · changed")+text(635,226,"Review before counting"))
    picture("privacy",207,"The dedicated planning route releases only one reviewed pair of headings.",box(112,74,"Private outcomes")+line(204,74,282,74)+box(378,74,"Local planner")+line(470,74,554,74)+box(648,74,"Title pair")+line(648,98,648,133,True)+box(648,158,"Web research")+text(302,167,"The author reviews the pair and approves release."))
