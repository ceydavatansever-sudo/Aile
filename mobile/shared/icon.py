#!/usr/bin/env python3
"""Original Ailem icon: house and heart, generated without third-party dependencies."""
from pathlib import Path
import math, struct, zlib, sys
def png(n):
    rows = []
    for y in range(n):
        line = bytearray()
        for x in range(n):
            px=(x+.5)/n; py=(y+.5)/n
            t=.58*px+.42*py
            color=tuple(round(a+(b-a)*t) for a,b in zip((18,111,94),(40,164,133)))
            # White house body + roof; emerald heart sits inside.
            if ((.25<=px<=.75 and .43<=py<=.77) or (.26<=py<=.49 and abs(px-.5)<=.34*(py-.24)/.25)):
                color=(249,251,248)
            # Soft symmetric heart shape.
            hx=(px-.5)/.12; hy=(.58-py)/.12
            if (hx*hx+hy*hy-1)**3-hx*hx*hy**3<=0:
                color=(26,138,111)
            line.extend(color)
        rows.append(b'\x00'+bytes(line))
    def chunk(kind,data):
        return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data)&0xffffffff)
    return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>2I5B',n,n,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(b''.join(rows),9))+chunk(b'IEND',b'')
if __name__=='__main__':
    size=int(sys.argv[1]); path=Path(sys.argv[2]);path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(png(size))

