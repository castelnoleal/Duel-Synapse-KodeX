#!/usr/bin/env python3
"""The MEIOCG Perfect Rulebook (rulebook/index.html, the page Castel Noleal writes) in KodeX.

Reads the rulebook's data (const DB = {...} in the page) and writes:
  data/rulebook.json                    the whole rulebook, for kodex.meiocg.org/data/rulebook.json
  app/src/1015-kx-v88-rulebook-data.js  a compact copy built into KodeX, so rulings search works offline
Run it after every new edition of the page:  python3 scripts/build_rulebook.py
A new edition made in the rulebook editor (a page with const DB = {...}) goes in with:
  python3 scripts/build_rulebook.py --import path/to/KodeX_Rulebook_vX.html
The reader's look and features live in rulebook/ui.html; rulebook/index.html is ui.html with the data put in.
Created by Castel Noleal, creator of MEIOCG. A project of Meta Insider OCG since 2023."""
import json
import re
import sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
src = Path(sys.argv[sys.argv.index('--import') + 1]) if '--import' in sys.argv else root / 'rulebook/index.html'
page = src.read_text(encoding='utf-8')
i = page.index('const DB=') + len('const DB=')
DB, _ = json.JSONDecoder().raw_decode(page[i:])
# known fixes to the data (the card is found by its Konami ID either way)
for e in DB['entries']:
    for x in e.get('cardExamples') or []:
        if x.get('konamiId') == 11213 and x.get('cardId') == 16178681:  # Odd-Eyes Pendulum Dragon
            x['cardId'] = 16178683
            x['url'] = (x.get('url') or '').replace('16178681', '16178683')
            x['qaUrl'] = (x.get('qaUrl') or '').replace('16178681', '16178683') or x.get('qaUrl')
# a new edition from the editor keeps the rulings added in KodeX Control (addedBy: "control") that it doesn't have
if '--import' in sys.argv and (root / 'data/rulebook.json').exists():
    cur = json.loads((root / 'data/rulebook.json').read_text(encoding='utf-8'))
    have = {e['term'].strip().lower() for e in DB['entries']}
    nxt = max(int(re.sub(r'\D', '', e['id']) or 0) for e in DB['entries']) + 1
    ids = {e['id'] for e in DB['entries']}
    kept = 0
    for e in cur.get('entries', []):
        if e.get('addedBy') != 'control' or e['term'].strip().lower() in have:
            continue
        if e['id'] in ids:
            e['id'] = f'KD-{nxt:03d}'
            nxt += 1
        e['relatedIds'] = [r for r in e.get('relatedIds') or [] if r in ids]
        ids.add(e['id'])
        DB['entries'].append(e)
        for k in e.get('sourceIds') or []:
            if k not in DB['sources'] and k in cur.get('sources', {}):
                DB['sources'][k] = cur['sources'][k]
        for ch in cur.get('chapters', []):
            mine = next((c for c in DB['chapters'] if c['title'] == ch['title']), None)
            if mine and e['category'] in ch['categories'] and e['category'] not in mine['categories']:
                mine['categories'].append(e['category'])
        kept += 1
    if kept:
        print(f'kept {kept} ruling(s) added in KodeX Control')
if '--import' in sys.argv:
    from datetime import datetime, timezone
    DB['updated'] = datetime.now(timezone.utc).isoformat(timespec='seconds')
ui = (root / 'rulebook/ui.html').read_text(encoding='utf-8')
data = json.dumps(DB, ensure_ascii=False, separators=(',', ':')).replace('</', '<\\/')
(root / 'rulebook/index.html').write_text(ui.replace('/*KX-RULEBOOK-DATA*/', 'const DB=' + data + ';', 1), encoding='utf-8')
(root / 'data/rulebook.json').write_text(json.dumps(DB, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')

by_term = {e['term'].lower(): e['id'] for e in DB['entries']}
for e in DB['entries']:
    for a in e.get('aliases') or []:
        by_term.setdefault(a.lower(), e['id'])


def examples(e):
    out = []
    for x in e.get('cardExamples') or []:
        q = re.search(r'qa=(\d+)', x.get('qaUrl') or '')
        rel = x.get('relevance') or ''
        if rel.startswith('Illustrates this topic'):
            rel = ''
        out.append([x.get('cardId') or 0, x.get('konamiId') or 0, x.get('name') or '', int(q.group(1)) if q else 0, rel])
    return out


entries = []
for e in DB['entries']:
    rel = e.get('relatedIds') or [by_term.get(r.lower(), r) for r in e.get('related') or []]
    o = {'id': e['id'], 't': e['term'], 'c': e['category'], 'k': e['kind'], 'r': e['cardRelation'], 'd': e['definition'],
         'u': e['use'], 'x': e['technical'], 'rl': rel, 'al': e.get('aliases') or [], 'ex': examples(e),
         's': e.get('sourceIds') or [], 'v': e.get('verification') or '', 'f': e.get('format') or '', 'rv': e.get('reviewed') or ''}
    if e.get('aliasOf'):
        o['of'] = e['aliasOf']
    if e.get('sourceDate'):
        o['sd'] = e['sourceDate']
    entries.append(o)
compact = {'v': DB.get('version'), 'u': DB.get('updated') or '', 'title': DB.get('title'), 'date': DB.get('editionDate'), 'status': DB.get('status'),
           'chapters': DB.get('chapters'), 'sources': {k: [v.get('title'), v.get('url'), v.get('authority')] for k, v in DB.get('sources', {}).items()},
           'entries': entries}
js = ('/* The MEIOCG Perfect Rulebook, built into KodeX (made by scripts/build_rulebook.py from rulebook/index.html;\n'
      '   do not edit by hand). Written by Castel Noleal, creator of MEIOCG. */\n'
      'const KX_RB = ' + json.dumps(compact, ensure_ascii=False, separators=(',', ':')) + ';\n')
(root / 'app/src/1015-kx-v88-rulebook-data.js').write_text(js, encoding='utf-8')
print(f"rulebook {DB.get('version')}: {len(entries)} entries, {sum(len(e['ex']) for e in entries)} card links; app copy {len(js.encode()) // 1024} KB")
