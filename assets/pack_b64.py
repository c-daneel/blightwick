"""write chars/*.b64.txt from chars/*.bin (the artifact host serves text, not .bin)"""
import base64, glob, os
for p in glob.glob('/home/claude/blightwick/chars/*.bin'):
    out = p[:-4] + '.b64.txt'; tmp = out + '.tmp'
    open(tmp, 'w').write(base64.b64encode(open(p, 'rb').read()).decode()); os.replace(tmp, out)
    print(out, os.path.getsize(out))
