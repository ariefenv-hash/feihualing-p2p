#!/usr/bin/env python3
"""把本地 dist 的入口与构建产物发布到 gh-pages 分支（GitHub Git Data API）。
仅在部署机上使用，不进运行时；token 从环境变量 GITHUB_TOKEN 读取，不落盘。

用法：GITHUB_TOKEN=xxx python3 scripts/deploy-pages-api.py
"""
import base64
import json
import os
import pathlib
import urllib.request

TOKEN = os.environ['GITHUB_TOKEN']
REPO = 'ariefenv-hash/feihualing-p2p'
API = 'https://api.github.com/repos/' + REPO
DIST = pathlib.Path(__file__).resolve().parent.parent / 'dist'
HEADERS = {
    'Authorization': 'Bearer ' + TOKEN,
    'User-Agent': 'yuanbao',
    'Accept': 'application/vnd.github+json',
    'Content-Type': 'application/json',
}


def call(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(API + path, data=data, headers=HEADERS, method=method)
    with urllib.request.urlopen(req, timeout=120) as r:
        return json.load(r)


def blob(local_path):
    content = base64.b64encode((DIST / local_path).read_bytes()).decode()
    return call('POST', '/git/blobs', {'content': content, 'encoding': 'base64'})['sha']


# 1. 当前 gh-pages 头
ref = call('GET', '/git/ref/heads/gh-pages')
parent = ref['object']['sha']
tree = call('GET', '/git/trees/' + parent + '?recursive=1')
existing_assets = [x['path'] for x in tree['tree']
                   if x['type'] == 'blob' and x['path'].startswith('assets/')]

# 2. 新产物 blob
new_files = {
    'index.html': blob('index.html'),
}
for f in sorted((DIST / 'assets').glob('*')):
    if f.is_file():
        new_files['assets/' + f.name] = blob('assets/' + f.name)

# 3. 基于原树替换：新文件 + 旧 assets 下不再存在的文件删除
entries = []
for p, sha in new_files.items():
    entries.append({'path': p, 'mode': '100644', 'type': 'blob', 'sha': sha})
for p in existing_assets:
    if p not in new_files:
        entries.append({'path': p, 'mode': '100644', 'type': 'blob', 'sha': None})

new_tree = call('POST', '/git/trees', {'base_tree': parent, 'tree': entries})
commit = call('POST', '/git/commits', {
    'message': '部署：实验田竖柄滑块 + 持久存储手动授权 + 词库预热',
    'tree': new_tree['sha'],
    'parents': [parent],
})
call('PATCH', '/git/refs/heads/gh-pages', {'sha': commit['sha'], 'force': False})

print('gh-pages 新提交', commit['sha'])
print('新增/替换', list(new_files))
print('删除旧产物', [p for p in existing_assets if p not in new_files])
print('data 子树保留（未改动）')
