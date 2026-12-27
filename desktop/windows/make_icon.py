from pathlib import Path
import sys, struct
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "mobile" / "shared"))
from icon import png
sizes=[16,32,48,64,128,256]
images=[png(n) for n in sizes]
offset=6+16*len(sizes)
header=struct.pack("<HHH",0,1,len(sizes)); data=b""
for n,im in zip(sizes,images):
    header+=struct.pack("<BBBBHHII",n%256,n%256,0,0,1,32,len(im),offset)
    data+=im;offset+=len(im)
Path(__file__).with_name("Ailem.ico").write_bytes(header+data)

