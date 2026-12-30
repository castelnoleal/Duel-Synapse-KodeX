#!/usr/bin/env python3
"""The MEIOCG Perfect Rulebook (rulebook/index.html, the page Castel Noleal writes) in KodeX.

Reads the rulebook's data (const DB = {...} in the page) and writes:
  data/rulebook.json                    the whole rulebook, for kodex.meiocg.org/data/rulebook.json
  app/src/1015-kx-v88-rulebook-data.js  a compact copy built into KodeX, so rulings search works offline
Run it after every new edition of the page:  python3 scripts/build_rulebook.py
Created by Castel Noleal, creator of MEIOCG. A project of Meta Insider OCG since 2023."""
import json
import re
from pathlib import Path

root = Path(__file__).resolve().parent.parent
page = (root / 'rulebook/index.html').read_text(encoding='utf-8')
i = page.index('const DB=') + len('const DB=')
DB, _ = json.JSONDecoder().raw_decode(page[i:])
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
compact = {'v': DB.get('version'), 'title': DB.get('title'), 'date': DB.get('editionDate'), 'status': DB.get('status'),
           'chapters': DB.get('chapters'), 'sources': {k: [v.get('title'), v.get('url'), v.get('authority')] for k, v in DB.get('sources', {}).items()},
           'entries': entries}
js = ('/* The MEIOCG Perfect Rulebook, built into KodeX (made by scripts/build_rulebook.py from rulebook/index.html;\n'
      '   do not edit by hand). Written by Castel Noleal, creator of MEIOCG. */\n'
      'const KX_RB = ' + json.dumps(compact, ensure_ascii=False, separators=(',', ':')) + ';\n')
(root / 'app/src/1015-kx-v88-rulebook-data.js').write_text(js, encoding='utf-8')
print(f"rulebook {DB.get('version')}: {len(entries)} entries, {sum(len(e['ex']) for e in entries)} card links; app copy {len(js.encode()) // 1024} KB")
