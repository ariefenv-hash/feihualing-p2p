# 曲水流觞 · 飞花令

纯静态、无后端的 P2P 多人飞花令。React + Vite + TypeScript；跨设备实时同步用
**Trystero**（WebRTC + 公共 MQTT 信令中继）；词库是**全量离线静态分片 + 浏览器持久缓存**；
视觉层由实验田 `src/drop-in/`（AOSP M3 Expressive 真源派生）全盘接入。

## 运行与构建

```bash
npm install --registry=https://mirrors.cloud.tencent.com/npm/  # 国内镜像；官方 registry 亦可
npm run dev          # 本地开发
npm run lint         # tsc --noEmit
npm run build        # 产出 dist/
```

`dist/` 可直接丢到 GitHub Pages / Cloudflare Pages / Netlify / Vercel 静态 / 任意 CDN。
`vite.config.ts` 的 `base: './'` 保证子路径部署可用；路由用 hash（`#/`、`#/room/H5LXMA`、
`#/library`、`#/rules`），不需要服务端 rewrite。

## 核心机制

### 外观设置（顶栏「外观」）
- 上传图片后走 AOSP 真源 `QuantizerWsmeans + Score.score` 取色，最多产出 4 个候选种子，默认取第一个重算主题；候选可点选。
- 10 种色彩方案变体、深色、单色系均可切换；压暗（0–85%）与模糊（0–24px）独立可调，二者只作用于背景层。
  两个滑杆统一使用实验田 `AospExpressiveSlider`（`size="xs" compact` + `theme` + `accentHex`），
  竖柄 4dp 宽 / compact-xs 32dp 高、双侧 6dp leading space 构成 16px 断隙、4dp stop indicator，
  **不使用浏览器原生 range 与 `accent-color` 兜底**。
- 配置落 `localStorage`，图片压缩后落 IndexedDB，刷新即恢复；「清除壁纸」与「恢复默认」分别收尾。
- 顶栏与页脚用主题纯色底板，面板沿用 `--m3-*` 实底，保证壁纸模糊下文字可读。
- 页脚技术标语已移除，应用介绍仅保留大厅一处；纯静态 / P2P / 中继的口径写在本文档。

### 房间码的派发与联机分配（无后端）

- `appId` 固定为 `feihualing.example.com`，所有端一致；**6 位房间码直接作为 Trystero 的 room name**。
- 创建：`crypto.getRandomValues` 从 `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` 生成 6 位码，
  剔除 `0/O/1/I/L` 等易混淆字符；加入时大小写归一 + 长度/字符校验。
- 模式 `1v1 / 2v2 / 3v3` → 容量 2 / 4 / 6，每队 1 / 2 / 3 人，由房主写入共享状态快照，
  晚加入者从快照拿到 mode。
- **成员列表走 `makeUserState<Profile>('profile')`**：每人只改自己的槽位，
  `getAll()` / `onChange()` 渲染，用户最后一个标签页离开时条目自动清除。
  不用 `{[userId]: ...}` 塞 `makeState`，避免并发写互相覆盖。
- **自动分队**（`src/room/state.ts` 纯函数）：晚加入者补入人数较少的一队，人数相同优先 A；
  也可「加入 A 队 / 加入 B 队」手动换队。
- **共享房间状态走 `makeState<RoomState>('room')`**：只让房主写（last-writer-wins），
  含 `phase / token / usedLines / turn / scores / round / hostId`。
- `makeAction('submit' | 'start' | 'tick')` 承载非房主提交诗句、开局信号、计时同步。
- 房主掉线：剩下端检测 `onUserLeave` 命中 `hostId` 后提示，可按 userId 字典序重新推举房主
  或返回大厅。**60 秒计时、判重、开局/回合流转均由房主端裁决。**
- `localStorage` 存房间码、昵称与上局快照兜底；Trystero 不提供持久存储与离线消息，
  **全员离线后房间状态会丢失**。

### 自动出题

飞花令只需问关键字：房主按 `fnv(code:round:token)` 从 24 个令字中确定性选一个写入
`room.token`，各端读同一状态；`warmToken()` 提前把该令字分片塞进本地缓存。
判句校验「含令字 + 命中静态词库原句 + 队内/全局未重复」，通过后记入 `usedLines`
并流转到下一回合；超时由房主自动跳过并流转。

### 词库与持久缓存（重点）

- 上游：`chinese-poetry/chinese-poetry` @ master（MIT，Copyright (c) 2016 JackeyGao），
  只取 **唐诗 / 宋诗 / 宋词 / 元曲** 目录。主仓为繁体且各文集字段结构不统一，
  `scripts/build-poem-index.py` 逐目录适配，繁转简（`zhconv`）→ 按标点切句 →
  纯汉字 3–24 字 → 按句去重 → 为 24 令字建倒排。
- 实测规模：**343,965 篇作品 / 3,002,545 句去重原句 / 1,252,486 条倒排索引**，
  24 个令字分片 + 337 个作品分片，未压缩约 116.5 MB。加载多一点没关系，
  **必须确保能存在缓存里，不至于每次刷新都重新加载**：
  1. **IndexedDB**（`feihualing-cache / shards`）存解析后的数据，刷新后直接读，零 fetch；
  2. **Cache Storage**（`feihualing-data-v1`）存 HTTP 响应，IndexedDB 被清时仍命中；
  3. `navigator.storage.persist()` 申请持久存储，避免浏览器在压力下淘汰：
     应用挂载时自动申请一次，被拒后在首次用户交互时再静默补一次；
     部分设备 / 隐私模式 / 未安装为应用时仍显示「未授予」，此时缓存面板提供
     **「申请持久存储 / 重试申请」按钮**（用户手势触发）与「刷新状态」，
     并给出可读原因与下一步建议。授权失败不影响游玩——两层缓存照常保障刷新零网络加载；
  4. 用 `meta.generated + totalLines + indexedEntries` 做 epoch，重跑预处理自动失效旧缓存；
  5. 懒加载：meta 常驻，令字分片只在选中/开局判句/全库检索时读，作品分片只在点开原篇时读；
     全库检索会跨 24 分片合并出**去重句表**并单独落 IndexedDB，之后刷新既不重新 fetch 也不重算合并。
- 界面缓存面板实时显示「IndexedDB 分片数 / 本次网络加载次数 / 持久存储状态 / 配额 / 申请次数」，
  可直观验证刷新后 `本次网络加载 0 次`；另提供**「预热词库」**：按用户点击把 24 个令字分片
  与跨分片去重句表（实测 1,007,561 句）提前落缓存并显示进度，之后断网刷新也能查词库与判句。
  预热只由用户主动触发，不自动执行，避免首次加载吞掉 100MB+ 流量。
- 运行时只 `fetch` 同源 `data/`，**不联网查诗句、不调任何诗词 API**；脚本只在构建期跑一次。

### 数据与许可

词库数据来自互联网采集，仓库作者自述「采集过程无记录，不保证逐条准确，纠错靠 PR」；
一句诗含多个令字会被重复计入不同组。保留 MIT 许可声明（见上游 `LICENSE`）。
若要重跑预处理替换完整数据：

```bash
# 上游快照已放在 /data/workspace/poem_src/chinese-poetry-master（或自行下载）
curl -L -o chinese-poetry.tar.gz https://codeload.github.com/chinese-poetry/chinese-poetry/tar.gz/refs/heads/master
tar xzf chinese-poetry.tar.gz
python3 scripts/build-poem-index.py     # 只需 zhconv（pip i zhconv）
npm run build
```

输出 `public/data/meta.json`、`public/data/tokens/<字>.json`（`[句, 作品分片号, 作品索引]`）、
`public/data/works/<s>.json`（`[作者, 篇名, 朝代, 全文]`）。

## MQTT 中继与国内网络

`src/room/trystero.ts` 的 `relayConfig` 可整体替换：

```ts
export const relayConfig = {
  urls: [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker-cn.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://test.mosquitto.org:8081/mqtt',
  ],
  redundancy: 4,
};
```

选 MQTT 策略的原因：默认 Nostr 公共中继在国内常被墙，MQTT-over-WebSocket 公共 broker 更可达。
中继**只承载 SHA-256 哈希后的 topic 与 AES-256-GCM 加密的 SDP/ICE 握手**；
房间状态、消息、业务数据一律不经过中继。无需为中继注册账号或申请 key。

- 约 **10–15% 严格 NAT / 对称 NAT / 企业防火墙 / 部分蜂窝网络**需要额外 TURN 才能连通；
  公共中继适合原型、demo、课堂轻量使用。需要 TURN 时按 Trystero 的 `TurnServerConfig` 配置
  自有 TURN 服务（本项目不部署、不申请、不内置任何凭据）。
- 本侧实测：4 条 broker 的 TCP/WSS 端口全通；`android.googlesource.com`、`cs.android.com`、
  Hugging Face 系由出口策略返回 403，与本项目运行无关。

## 主题全盘接入

`src/drop-in/` 与实验田母版 `md3e-try` main `6fd488cb` **44/44 文件逐位一致**：
11 个 AOSP 引擎/令牌模块、26 个组件、官方 Material Symbols 内联图标，
`node src/drop-in/verify.mjs` 自检（43 文件 / 149 import / 39 导出 / 0 孤岛）。
`App.tsx` 用 `buildM3Theme(seed, variant, dark)` 注入 `--m3-*` 变量；
准备开关走 `AospExpressiveSwitch`，加载态走 `M3LoadingIndicator`，外观页压暗/模糊走
`AospExpressiveSlider`，按钮组走 `AospRippleSurface` + 按压挤压弹簧，样式层只写最小布局，
配色/字体/阴影/动效由主题层提供。

## 验收对照

1. `npm run build` → 纯静态 `dist/`；任意静态服务器起服务（或同机多开隐身窗口 / 两台设备），
   同一 6 位房间码互相可见。
2. 创建/加入 → 自动分队 → 准备 → 房主开局 → 令字 → 60 秒倒计时 → 提交（含令字 + 命中词库 +
   未重复）→ 查看原篇 → 回合流转 → 结束。
3. 词库页 24 个令字与真实句数齐全；顶部搜索查找令字（唯一命中可直接进入），
   若输入的内容未命中任何令字，则**直接检索全库原句**（跨 24 分片合并去重的 100 万句，
   空格分隔多片段按 AND 匹配、命中高亮、分页、点句出原篇）；进入单字后可在该字全量原句中
   按片段精确查找，同样支持 AND、高亮与分页随过滤结果；点开任一原句进入原篇后，
   会在全文中整句标出该句，并在句内单独标出所含的 24 令字与触发检索的片段。
4. 全程无后端进程、无 API key、无账号注册、无排行榜；刷新/晚加入能拿房间快照。
5. 词库刷新零网络加载（IndexedDB 持久缓存）。

## 本轮核查与验证

- `src/drop-in/` 4 个落后文件（`AmbientBackdrop` 10 变体、`WavyCircularProgressDemo` 标注撤销、
  `publicPath` 相对回落、`verify.mjs` 断言齐备）已按母版同步，44/44 逐位一致。
- 真 Chrome + Playwright 综合验证 **59/59**（`node docs/verify.mjs`，需先 build 并起静态服务）：
  含模拟授权被拒 → 手动按钮 → 重试文案 → 建议文案、授权成功 / API 不支持三分支、
  外观页两枚实验田竖柄（4×32px、16px 断隙、主题角色色、零原生 range）、10 方案与壁纸取色、
  预热 24 分片 + 去重句表、24 令字词库页、三档视口零溢出、零 pageerror / 零本地 HTTP≥400。
- `tsc --noEmit`（仓库声明的 TS 7.0.2）0 错误 · `vite build` 成功 · `verify:dropin` 全绿。
