#!/usr/bin/env python3
"""Rebuild the compatibility HTML from ordered source components, including CSP hashes."""
from pathlib import Path
import argparse, base64, hashlib, re
p=Path(__file__).resolve().parent
parser=argparse.ArgumentParser()
parser.add_argument('--out',type=Path,default=p.parent/'Ailem_8_3.html')
parser.add_argument('--check',action='store_true')
args=parser.parse_args()
modules=sorted(p.glob('[0-9][0-9]-*.js'))
assert len(modules)==11, 'Eleven ordered source components required'
version=re.search(r"const AILEM_WEB_VERSION='(\d+\.\d+\.\d+)';",(p/'08-updates.js').read_text())
assert version, 'Web version missing'
parts={'@@VERSION@@':version.group(1),'@@STYLE@@':(p/'style.css').read_text(),'@@BOOTSTRAP@@':(p/'bootstrap.js').read_text(),'@@APP@@':''.join(x.read_text() for x in modules)}
s=(p/'shell.html').read_text()
for mark,data in parts.items():
 assert s.count(mark)==1
 s=s.replace(mark,data)
scripts=re.findall(r'<script(?:\s[^>]*)?>(.*?)</script>',s,re.S)
assert len(scripts)==2 and all(scripts), 'Expected two inline scripts'
hashes=["'sha256-"+base64.b64encode(hashlib.sha256(x.encode()).digest()).decode()+"'" for x in scripts]
s,n=re.subn(r"script-src 'sha256-[^']*' 'sha256-[^']*'",'script-src '+' '.join(hashes),s,count=1)
assert n==1
assert 'https://cdn.jsdelivr.net' not in s.split('</style>')[0]
if args.check:
 assert args.out.read_bytes()==s.encode('utf-8'), 'Build differs from the published HTML'
 print('Build reproducibility verified.')
else:
 args.out.write_bytes(s.encode('utf-8'))
 print('Built',args.out,len(s.encode('utf-8')),'bytes')
