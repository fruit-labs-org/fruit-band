#!/usr/bin/env python3
"""Downloads the listed Freesound recordings to src/raw/freesound, only when their page says CC0.  python3 freesound.py id ..."""
import html, json, os, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
D = os.path.dirname(os.path.abspath(__file__)) + '/src/raw/freesound/'; os.makedirs(D, exist_ok=True)
T = D + 'titles.json'; TITLES = json.load(open(T)) if os.path.exists(T) else {}
get = lambda u, *a: subprocess.run(['curl', '-sLf', '-m', '60', '-A', 'Mozilla/5.0', u, *a], capture_output=True).stdout
def one(i):
    if os.path.exists(f'{D}{i}.mp3') and i in TITLES: return i, TITLES[i]
    p = get(f'https://freesound.org/s/{i}/').decode('utf8', 'replace')
    if 'creativecommons.org/publicdomain/zero' not in p: return i, 'NOT CC0'
    m = re.search(r'https://cdn\.freesound\.org/previews/\d+/' + i + r'_\d+-hq\.mp3', p) or re.search(r'https://cdn\.freesound\.org/previews/\d+/' + i + r'_\d+-lq\.mp3', p)
    if not m: return i, 'no sound found'
    get(m.group(0).replace('-lq.', '-hq.'), '-o', f'{D}{i}.mp3'); TITLES[i] = html.unescape(re.search(r'<title>\s*Freesound - (.*?)\s*</title>', p, re.S)[1]); by = re.search(r'/people/([^/]+)/sounds/' + i, p)
    return i, TITLES[i] + f" by {by and by.group(1)}: " + re.sub(r'\s+', ' ', re.sub('<[^>]+>', ' ', (re.search(r'id="soundDescriptionSection">(.*?)</div>', p, re.S) or [0, ''])[1]))[:170]
if __name__ == '__main__':
    with ThreadPoolExecutor(6) as e:
        for i, s in e.map(one, sys.argv[1:]): print(i, s)
    json.dump(TITLES, open(T, 'w'), indent=0)
