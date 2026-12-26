#!/usr/bin/env python3
"""duel/data/banlists.json: the OCG, TCG and Asian-English Forbidden & Limited lists by card code, for the Duel
Arena's banlist choice. Built from indexes/search.json (KodeX's index, which carries each card's status on the three
lists) every time the index is rebuilt (.github/workflows/build-kodex-index.yml).
Created by Castel Noleal, creator of MEIOCG. A project of Meta Insider OCG since 2023."""
import json
from pathlib import Path

root = Path(__file__).resolve().parent.parent
cards = json.loads((root / 'indexes/search.json').read_text(encoding='utf-8'))
meta = {}
try:
    meta = json.loads((root / 'indexes/search-meta.json').read_text(encoding='utf-8'))
except Exception:
    pass
N = {'Forbidden': 0, 'Limited': 1, 'Semi-Limited': 2}
out = {'v': 1, 'ae_date': meta.get('ae_date', ''), 'ocg': {}, 'tcg': {}, 'ae': {}}
for c in cards:
    cid = str(c.get('id') or '')
    if not cid.isdigit():
        continue
    for k, f in (('ocg', 'ban_ocg'), ('tcg', 'ban_tcg'), ('ae', 'ban_ae')):
        if c.get(f) in N:
            out[k][cid] = N[c[f]]
p = root / 'duel/data/banlists.json'
p.write_text(json.dumps(out, separators=(',', ':')) + '\n', encoding='utf-8')
print(f"banlists: OCG {len(out['ocg'])}, TCG {len(out['tcg'])}, AE {len(out['ae'])} cards -> {p.relative_to(root)}")
assert len(out['ocg']) > 50 and len(out['tcg']) > 50
