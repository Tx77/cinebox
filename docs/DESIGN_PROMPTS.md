# Cinebox 未设计页面 Gemini 高保真视觉提示词

以下 5 组提示词严格对齐已确认的 `cinebox-design-refs/01~04.jpg` 视觉语言（深午夜黑 `#0B0C10` 背景、Apple TV+ / Netflix 级影院美学、纯白实心主按钮、克制银灰副文字、柔和边缘微光、无高饱和花哨角标、PC 端贴顶透明导航栏无底部 Dock）。可直接发给 Gemini 生图或制作高保真可交互设计稿。

---

## 05. PC 端「片单」页 (`05-pc-lists.jpg`)

**中文提示词：**
> 为私人影视聚合媒体库「Cinebox」设计一张 16:9 高保真 PC 桌面端界面图（1440×900），视觉风格严格延续 Apple TV+ 与 Netflix 的暗黑影院美学：主背景深午夜黑 `#0B0C10`，顶部贴顶透明毛玻璃导航栏（左侧白色 CINEBOX 标志 + `首页 / 电影 / 剧集 / 分类 / 片单`，其中 `片单` 激活带白下划线；右侧搜索图标、`中 / EN` 胶囊、用户头像），严禁底部 Dock。
> 页面主体是「我的片单」：标题栏右侧放置一个克制的白色描边胶囊按钮「今晚帮我挑一部」（带骰子图标）。下方是一排清爽的下划线 Tab：`在追 (3)`、`想看 (24)`（当前选中）、`已看 (48)`、`我的合集 (4)`、`已跳过 (2)`。Tab 下方有一行轻量二次筛选（类型筛选、排序、时长小于 110 分钟切换）。主体区域为 5–6 列 `2:3` 竖版电影海报墙，其中一张「已看」/「想看」卡片呈柔和悬停浮起状态，展示微弱个人评分（如 `我的评分 9/10`）、一句中文短评预览、`▶ 预告` 与状态切换按钮；其余海报干净展示无多余叠字。界面边缘留白充足，现代无衬线中文排版，等宽数字，电影感克制精致。

**English Prompt:**
> High-fidelity 16:9 PC desktop UI screenshot (1440x900) for a private cinema media library called "Cinebox", matching Apple TV+ and Netflix dark cinema aesthetics. Deep midnight black background `#0B0C10`. Top sticky frosted-glass navbar with white "CINEBOX" logo and nav links (`首页 / 电影 / 剧集 / 分类 / 片单`, active underline on `片单`), right side with search icon, `中 / EN` pill, and avatar. No bottom dock.
> Main view is "我的片单" (My Lists): header with a refined pill CTA button "今晚帮我挑一部" (Pick one tonight, dice icon). Underline tabs below: `在追 (3)`, `想看 (24)` (active), `已看 (48)`, `我的合集 (4)`, `已跳过 (2)`. Minimal secondary filter strip (genre, sort, under 110 min toggle). Grid of crisp 2:3 vertical movie posters (5-6 columns); one hovered poster card floats subtly with a thin translucent glow rim, showing dark bottom gradient, personal rating badge (`我的评分 9/10`), brief note snippet, and quick action icons. All other posters remain clean and uncluttered. Refined typography, generous spacing, cinematic restraint.

---

## 06. PC 端「影人」详情页 (`06-pc-person.jpg`)

**中文提示词：**
> 为私人影视聚合媒体库「Cinebox」设计一张 16:9 高保真 PC 桌面端「影人详情页」界面图（1440×900）。沿用 `#0B0C10` 午夜黑背景、贴顶透明毛玻璃导航栏（无底部 Dock）。
> 上半区为极简影人头图区域：左侧是 `3:4` 圆角竖版导演/演员肖像（人物居上不切额头），右侧展示中文与英文姓名（如「丹尼斯·维伦纽瓦 / Denis Villeneuve」）、职业标签（导演 · 编剧）、简短履历以及收集进度条（「已看 8 / 12 部代表作」）；右侧配一个半透明白色胶囊按钮「一键同步代表作」。
> 下方是简洁筛选行（`全部 / 电影 / 剧集` + `按年份 / 按评分` 排序 + `仅看未看` 开关）。主体为按时间倒序排列的 `2:3` 竖版电影海报墙（6 列），海报右下角带有极克制的个人状态微标（已看用柔和半透明勾、想看用书签微标），未看作品保持暗调优雅。整体氛围沉静、克制、富有电影策展感。

**English Prompt:**
> High-fidelity 16:9 PC desktop UI screenshot (1440x900) for a Person / Filmmaker detail page in "Cinebox". Deep `#0B0C10` background, top sticky frosted-glass navbar, no bottom dock.
> Hero header: left rounded 3:4 portrait headshot (properly framed from the top so forehead isn't cropped), right bilingual name ("丹尼斯·维伦纽瓦 / Denis Villeneuve"), role subtitle (Director · Writer), short bio, subtle collection progress bar ("已看 8 / 12 部代表作"), and a frosted pill button "一键同步代表作" (Sync filmography).
> Below: clean toolbar (`全部 / 电影 / 剧集`, sort by year/rating, `仅看未看` toggle), followed by a 6-column 2:3 vertical poster grid of works. Very minimal corner status dots/icons indicate watched (subtle check) or watchlist (bookmark). Elegant cinematic curation aesthetic, sharp spacing, tabular numbers.

---

## 07. PC 端 `Cmd+K` 全局搜索弹窗 (`07-pc-search-modal.jpg`)

**中文提示词：**
> 为私人影视聚合媒体库「Cinebox」设计一张 16:9 高保真 PC 桌面端界面图（1440×900）：背景是略微模糊压暗的 Cinebox 首页海报墙，正中央悬浮一个类似 Spotlight / Raycast 质感的深色毛玻璃全局搜索弹窗（圆角 `20px`，极细 `1px rgba(255,255,255,0.12)` 边框）。
> 弹窗顶部是大字号输入框（已输入「沙丘」），右侧显示 `ESC` 键帽提示。中间分区为「本地片库」（展示 3 部匹配条目，左侧 `2:3` 小海报缩略图，右侧双语片名、年份、类型、评分和 `已看/想看` 状态标签）与「本地影人」（圆形/圆角小头像 + 姓名）。弹窗底部有一个柔和分隔线与高亮操作行：**「在 TMDB 联网搜索 “沙丘” →」**（支持直接粘贴 TMDB 链接或 IMDb ID `tt...`），再下方显示极简键盘提示栏 `↑↓ 移动  Enter 打开  Esc 关闭`。

**English Prompt:**
> High-fidelity 16:9 PC desktop UI screenshot (1440x900) showing a Spotlight/Raycast-style `Cmd+K` global command search modal floating over a softly dimmed, blurred Cinebox dark homepage (`#0B0C10`). Dark translucent glass modal (`20px` radius, hairline `1px` white/12 border).
> Top input field showing typed query "沙丘" with subtle `ESC` keycap on the right. Middle results grouped into "本地片库" (3 rows with crisp mini 2:3 poster thumbnails, bilingual title, year, genre, rating, tiny status pill) and "本地影人" (mini portrait + name). Separated footer action row: highlighted row "在 TMDB 联网搜索 “沙丘” →" with helper hint supporting TMDB URL or IMDb ID paste, plus minimal keyboard legend at very bottom (`↑↓ Navigate · Enter Open · Esc Close`). Ultra clean, zero clutter.

---

## 08. PC 端右上角「控制台与设置」侧滑抽屉 (`08-pc-console-drawer.jpg`)

**中文提示词：**
> 为私人影视聚合媒体库「Cinebox」设计一张 16:9 高保真 PC 桌面端界面图（1440×900）：背景是略微暗化的 Cinebox 首页，右侧滑出一个 `460px` 宽的深色毛玻璃控制台抽屉（背景 `rgba(14,16,22,0.92)`，细微左边框）。
> 抽屉内从上到下分为 4 个精致分组卡片：
> 1. **片库同步**：显示当前片库统计（例如「142 部影视 · 上次同步 10 分钟前」）、两个克制按钮「立即增量同步」与「初始化片库」、以及细进度条。
> 2. **局域网手机连接**：左侧一个小巧清晰的白色圆角二维码卡片，右侧显示 `http://192.168.1.23:3456` 与一键复制按钮。
> 3. **TMDB 与网络代理**：API Key 密码输入框、HTTP/SOCKS5 代理地址输入框、以及「测试连通性」按钮（绿色微圆点表示通畅）。
> 4. **AI 文案精修（可选）**：启用开关、预设胶囊（`DeepSeek` / `Ollama` / `自定义`）、Base URL 与模型名输入框。
> 整体像 macOS 系统设置与 Linear 暗色模式的结合体，克制专业，无霓虹色或后台感表格。

**English Prompt:**
> High-fidelity 16:9 PC desktop UI screenshot (1440x900) showing a right-side slide-over Settings & Console drawer (`460px` wide, dark frosted glass over a dimmed Cinebox homepage).
> Clean stacked dark cards inside the drawer:
> 1. **Library Sync**: compact stats ("142 items · synced 10m ago"), two clean pill buttons ("Sync Now", "Initialize Library"), thin progress bar.
> 2. **LAN Mobile Connect**: crisp white rounded QR code on the left, local URL `http://192.168.1.23:3456` with copy button on the right.
> 3. **TMDB & Proxy**: masked API key input, HTTP/SOCKS5 proxy input, "Test Connection" button with subtle green status dot.
> 4. **AI Refinement (Optional)**: toggle switch, preset pills (`DeepSeek` / `Ollama` / `Custom`), Base URL & model name fields.
> Linear / macOS dark mode aesthetic, ultra-crisp spacing, hairline borders, zero flashy gradients.

---

## 09. 移动端首页与详情页 (`09-mobile-home-and-detail.jpg`)

**中文提示词：**
> 一张并排展示两台无边框暗色智能手机（9:19.5 比例）的高保真移动端 UI 设计图，背景为极深哑光黑 `#08090C`，属私人媒体库「Cinebox」。
> - **左屏（移动端首页）**：顶部极简透明栏（左侧小标志，右侧搜索图标与设置头像）；上半屏全幅电影无字宽剧照 Hero（底部平滑渐变融入 `#0B0C10`），叠加双语片名、年份/评分行、纯白实心 `▶ 播放预告` 按钮与 `+ 想看` 圆钮；下方是「正在追更」小横滑行（带 `更新至 S02E06` 极细角标）与「正在热播」16:9 卡片露出一部分；屏幕底部固定半透明毛玻璃 4 Tab 导航栏（`发现 / 片库 / 影人 / 片单`，`发现` 激活）。
> - **右屏（移动端详情页）**：顶部返回箭头与分享/复制按钮悬浮在全幅无字 `16:9` 剧照上方；下方依次为双语片名、多源评分徽章（`IMDb 8.5 · TMDB 8.3 · RT 92%`）、3 行不剧透中文梗概、可点击氛围标签胶囊（`冷峻悬疑`、`慢热烧脑`）、全宽纯白 `▶ 播放预告` 按钮 + 三个并排玻璃按钮（`想看 / 在追 / 已看`）、下划线 Tab（`概览 / 预告 / 演职员 / 相似`）以及带 `16:9` 剧照与播放图标的预告卡片。

**English Prompt:**
> Side-by-side mockup of two sleek dark smartphones displaying mobile UI screens for "Cinebox" on a deep matte `#08090C` background.
> - **Left screen (Mobile Home)**: minimal transparent top bar (logo left, search & avatar right). Full-bleed textless cinema backdrop fading smoothly into `#0B0C10`, bilingual title, year & rating metadata, solid white pill `▶ 播放预告` + translucent `+` circle button. Below: compact "正在追更" horizontal strip with subtle `S02E06` pill, peeking 16:9 "正在热播" row. Fixed translucent frosted bottom 4-tab bar (`发现 / 片库 / 影人 / 片单`, active `发现`).
> - **Right screen (Mobile Detail)**: floating back and copy icons over a 16:9 textless backdrop. Below: bilingual title, multi-source rating row (`IMDb 8.5 · TMDB 8.3 · RT 92%`), 3-line non-spoiler Chinese synopsis, subtle clickable vibe tags (`冷峻悬疑`, `慢热烧脑`), full-width solid white `▶ 播放预告` button + row of 3 glass state pills (`想看 / 在追 / 已看`), underline tabs (`概览 / 预告 / 演职员 / 相似`), and a 16:9 trailer thumbnail with centered play button. Authentic Apple TV+ mobile polish.
