"""After npm run build, run python3 tools/media.py [scene ...].
Requires Pillow, ffmpeg and img2webp. Optionally set MASTERS to a directory
of full MP4 captures. Otherwise use the public recorders and out/.
"""
import os, sys, subprocess, tempfile
from pathlib import Path
from PIL import Image

# Start, end, quality. Retime to roughly four seconds including the dissolve.
shots = {
    'slipstream': (1.75, 3.95, 29),
    'nocturne': (3.1, 5.35, 21),
    'faultline': (2.7, 5.8, 18),
    'mercury': (.45, 3.7, 83),
    'meridian': (.1, 2.25, 41),
    'foundry': (.3, 4.95, 22),
    'leviathan': (.25, 4.8, 57),
    'pelagic': (.2, 4.4, 21),
    'cathedral': (.1, 3.4, 21),
    'relic': (.1, 4.4, 21),
    'orrery': (1, 5.2, 14),
    'crystal': (.1, 4.35, 40),
}
hybrid = {'nocturne','faultline','meridian','leviathan'}
proof = Path('out/launch')
proof.mkdir(parents=True, exist_ok=True)

def encode(name, folder):
    start, end, quality = shots[name]
    movie = Path(os.getenv('MASTERS','out')) / (name+'.mp4')
    if not movie.exists() and 'MASTERS' not in os.environ:
        tool = 'three/record' if name in hybrid else 'capture'
        subprocess.run(['node',f'tools/{tool}.js',name,'1920','60'],check=True)
    width = 960 if name=='slipstream' else 720
    size = width, width*5//8
    count = 80 if name in ('slipstream','leviathan','mercury','meridian','crystal') else 72
    fade = 8
    fps = (count+fade)/(end-start)
    vf = f'fps={fps},scale={width}:-1:flags=lanczos'
    subprocess.run(['ffmpeg','-loglevel','error','-ss',str(start),'-i',movie,'-vf',vf,
                    '-frames:v',str(count+fade),'-start_number','0',folder/'%d.ppm'],check=True)
    files = [folder/f'{i}.ppm' for i in range(count+fade)]
    for i in range(fade):
        tail = files[count+i]
        t = (i+1)/fade
        Image.blend(Image.open(tail),Image.open(files[i]),t*t*(3-2*t)).save(tail)
    poster = Image.open(files[fade])
    assert poster.size==size
    poster.thumbnail((512,320))
    poster.save(f'tools/site/posters/{name}.jpg',quality=87)
    dest = Path(f'media/{name}.webp')
    subprocess.run(['img2webp','-kmax','1','-lossy','-m','4','-q',str(quality),'-d','50',
                    *files[fade:],'-o',dest],check=True)
    clip = Image.open(dest)
    assert clip.n_frames==count and clip.size==size and clip.info['loop']==0
    for i in (0,count//2,count-1):
        clip.seek(i)
        clip.save(proof/f'{name}-{i}.png')
        assert clip.info['duration']==50
    print(name,dest.stat().st_size,flush=True)

for scene in sys.argv[1:] or shots:
    with tempfile.TemporaryDirectory() as tmp:
        encode(scene,Path(tmp))
