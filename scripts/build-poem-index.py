#!/usr/bin/env python3
"""
飞花令 · 离线词库构建（全量真源 -> 静态分片）
上游: chinese-poetry/chinese-poetry (MIT), 本地已解压 master 快照
处理: 繁转简 -> 按标点切句 -> 纯汉字 3..24 字 -> 按句去重 -> 24 令字倒排
输出: public/data/meta.json, tokens/<字>.json, works/<s>.json
运行期只 fetch 同源文件，不联网、不依赖本脚本。
"""
import json, glob, pathlib, re, collections, time, hashlib
import zhconv

ROOT = pathlib.Path(__file__).resolve().parents[1]
SRC = pathlib.Path('/data/workspace/poem_src/chinese-poetry-master')
OUT = ROOT / 'public/data'
TOKENS = list('花月风春山水云日夜雨梦雪天柳草酒心鸟江人舟秋愁灯')
PUNCT = re.compile(r'[、，。；？！：,.;?!:　\s「」『』（）()《》〈〉“”‘’\-—…·｜|]+')
HAN = re.compile(r'^[\u4e00-\u9fff]+$')

files = (sorted(glob.glob(str(SRC/'全唐诗'/'poet.tang.*.json')))
        + sorted(glob.glob(str(SRC/'全唐诗'/'poet.song.*.json')))
        + sorted(glob.glob(str(SRC/'宋词'/'ci.song.*.json')))
        + [str(SRC/'元曲'/'yuanqu.json')])

def dyn_of(f):
    return '元曲' if 'yuanqu' in f else ('宋词' if 'ci.song' in f else ('宋诗' if 'poet.song' in f else '唐诗'))

(OUT/'tokens').mkdir(parents=True, exist_ok=True)
(OUT/'works').mkdir(parents=True, exist_ok=True)

t0 = time.time()
lines = []            # (text, s, wi)
inv = collections.defaultdict(list)   # 令字 -> [lineIndex]
works_shards = []     # 每个源分片的紧凑作品表
seen = {}
work_count = 0
line_count = 0

for s, f in enumerate(files):
    try:
        data = json.load(open(f, encoding='utf-8'))
    except Exception:
        data = []
    shard = []
    for w in (data if isinstance(data, list) else []):
        author = zhconv.convert(str(w.get('author') or ''), 'zh-cn')
        title = zhconv.convert(str(w.get('title') or w.get('rhythmic') or ''), 'zh-cn')
        dynasty = dyn_of(f)
        paras = w.get('paragraphs') or []
        full = zhconv.convert(''.join(str(p) for p in paras), 'zh-cn')
        wi = len(shard)
        shard.append([author, title, dynasty, full])
        work_count += 1
        for para in paras:
            txt = zhconv.convert(str(para), 'zh-cn')
            for seg in PUNCT.split(txt):
                seg = seg.strip()
                if not (3 <= len(seg) <= 24) or not HAN.match(seg):
                    continue
                if seg in seen:
                    continue
                idx = line_count
                seen[seg] = idx
                lines.append([seg, s, wi])
                line_count += 1
                for tk in TOKENS:
                    if tk in seg:
                        inv[tk].append(idx)
    works_shards.append(shard)
    with open(OUT/'works'/f'{s}.json', 'w', encoding='utf-8') as fp:
        json.dump(shard, fp, ensure_ascii=False, separators=(',', ':'))

# 令字分片：[ [text,s,wi], ... ]，一句含多令字会重复计入不同组
counts = {}
for tk in TOKENS:
    rows = [lines[i] for i in inv[tk]]
    counts[tk] = len(rows)
    with open(OUT/'tokens'/f'{tk}.json', 'w', encoding='utf-8') as fp:
        json.dump(rows, fp, ensure_ascii=False, separators=(',', ':'))

meta = {
    'app': '曲水流觞 · 飞花令',
    'source': 'chinese-poetry/chinese-poetry @ master (MIT, Copyright (c) 2016 JackeyGao)',
    'license': 'MIT',
    'pipeline': '繁转简(zhconv) → 标点切句 → 纯汉字3..24字 → 按句去重 → 24令字倒排',
    'tokens': [{'char': tk, 'count': counts[tk], 'file': f'data/tokens/{tk}.json'} for tk in TOKENS],
    'totalLines': line_count,
    'indexedEntries': sum(counts.values()),
    'totalWorks': work_count,
    'workShards': len(works_shards),
    'dynasties': ['唐诗', '宋诗', '宋词', '元曲'],
    'note': '一句诗含多个令字会被重复计入不同组；令字分片为该字全部原句，作品全篇按 works/<s>.json 懒加载',
    'boundary': '仅唐诗/宋诗/宋词/元曲原句，歌词、白话、自造句不收',
    'generated': time.strftime('%Y-%m-%d %H:%M:%S'),
}
with open(OUT/'meta.json', 'w', encoding='utf-8') as fp:
    json.dump(meta, fp, ensure_ascii=False, indent=2)

sz = sum(p.stat().st_size for p in OUT.rglob('*.json'))
print(f'作品 {work_count} · 去重句 {line_count} · 倒排条目 {sum(counts.values())} · 分片 {len(files)}')
print('逐字句数', json.dumps(counts, ensure_ascii=False))
print(f'输出 {sz/1024/1024:.1f} MB · 耗时 {time.time()-t0:.1f}s')
