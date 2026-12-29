---
name: cinebox-ui-rules
description: Cinebox 的核心视觉规范、卡片比例红线、防字叠字规则、年份刻度尺与移动端交互约束。编写或修改 apps/web 任何 UI 时启用。
---

# Cinebox UI/UX 视觉与交互红线

1. **视觉基调（参考 `cinebox-design-refs/01~04.jpg`）**
   - 主背景 `#0B0C10`，卡片面 `#13151B`，边框 `rgba(255,255,255,0.08)`，主文字纯白，副文字银灰（`text-zinc-400`）。
   - 主操作按钮为白色实心圆角/胶囊按钮（`bg-white text-black`），次操作为半透明暗玻璃按钮。
   - 数字统一加 `tabular-nums`。
   - 严禁高饱和霓虹角标堆砌与后台表格感布局。

2. **导航布局与筛选组件红线**
   - **PC 与移动端统一 4 入口**：PC 端贴顶透明渐变导航栏（滚动后过渡深色毛玻璃）展示 `首页 / 片库 / 专题 / 片单`，**严禁**底部悬浮 Dock；移动端底部 4 Tab 毛玻璃栏（`发现 / 片库 / 专题 / 片单`）。
   - **下拉、胶囊与吸顶容器规范**：严禁原生 `<select>`，统一使用 Radix 封装的 `CinemaSelect`；全站所有同组互斥切换控件（顶栏导航、奖项主体、视图、分类/标签/年代胶囊、赛道/年份指示、抽屉届次与移动端分段器）统一使用无边框暗玻璃胶囊 + `motion/react` 的 `layoutId` + `TAB_SPRING` 弹簧滑块（每组唯一 `layoutId`，文字层 `relative z-10`；顶栏 PC 导航用 `<LayoutGroup id="pc-nav">` 隔离投影），严禁混用硬切；保留 `index.css` 中 `html { scrollbar-gutter: stable; }`、`html, body { overflow-x: clip; }`（禁用 `overflow-x: hidden` 以保障 `position: sticky` 吸顶条正常工作）与 `html body[data-scroll-locked]` 清零规则，防止打开下拉/抽屉时页面横向收缩。全高侧边抽屉须通过 Portal 渲染；移动端 `vaul` 底部抽屉统一 `Overlay z-[90] / Content z-[91]`，**严禁写单边 `border-t`**（会引起顶部圆角畸变亮线），一律使用 `isolate overflow-hidden shadow-[0_-18px_52px_rgba(0,0,0,0.86)] [transform:translateZ(0)]`；含顶部剧照的抽屉让剧照全出血贴合圆角、拖拽把手悬浮在渐变蒙层上，并用 `maskImage` 底部透明渐隐 + `bottom-1` 缓冲防止 1px 亮缝；上层全屏弹窗（如 `TrailerModal`）经 `createPortal(..., document.body)` 挂载在 `z-[130]` + `pointer-events-auto`（Toast 栈 `z-[140]`），且移动端 `Drawer.Root` **严禁动态切换 `modal` 属性**（避免 Radix React `#300`），统一通过 `dismissible` + `onPointerDownOutside` / `onInteractOutside` / `onFocusOutside` / `onEscapeKeyDown` 守卫让位。

3. **卡片比例与平台标识梯度**
   - **16:9 横向**：Hero 背景、正在追更、本周上新/精选横滑行、今日考古、预告与花絮缩略图。
   - **2:3 竖版**：口碑 Top 10、分类海报墙（PC 6 列 / 移动端 3 列）、相似推荐、片单海报墙、影人作品墙。
   - **演职员竖版头像**：必须使用 `object-cover object-top` 避免切额头。
   - **平台归属三层梯度（`ProviderBadge`）**：详情页与首页 Hero 为 `prominent` 可点击暗玻璃胶囊（详情页同时分栏展示 `出品方 / 出品 / 首播` 与 `流媒体`）；首页 16:9 卡为 `card` 小标签；2:3 海报墙为左上角 `subtle` 低对比微标（按平台筛选时优先显示命中平台）；`max` 统一写全称 **`HBO Max`**。全部档位均采用半透明 `#0B0C10` 深底 + 细 `ring-1`，禁用实时 `backdrop-blur`。

4. **防“字叠字”、图片过渡与触屏体验**
   - PC 端 `2:3` 海报墙默认态干净展示原版海报，不叠文字；Hover 浮起后再显示暗渐变遮罩、双语片名、双平台评分、`▶` 与 `+` 快捷按钮。
   - 移动端无 Hover：采用 3 列 `2:3` 海报墙，右上角克制评分小胶囊，海报下方 1 行片名 + 年份；轻触进详情，长按弹出底部快捷菜单。
   - 图片统一走 `CinemaImage`（BlurHash 画布 / 主色调 shimmer 交叉淡入，`kenBurns` 在 `onLoad` 后落位）；注意 Tailwind v4 `.relative` 可能排在 `.absolute` 后，容器若已传 `absolute` / `fixed` 严禁再注入 `relative`。

5. **性能、动效与数据诚实**
   - 动效统一复用 `src/lib/motion.ts` 的 `CINEMA_EASE` / `TAB_SPRING` / `MODAL_SPRING`，仅动画 `transform` + `opacity`。
   - 长列表卡片避免大面积实时 `backdrop-filter`，仅保留给滚动后顶栏、弹窗与抽屉。
   - **无损性能优化**：禁止为追求帧率直接移除既有动画；通过 `<LayoutGroup>` 隔离 `layoutId` 投影、导航悬停/聚焦预加载分包与默认查询、卡片悬停防抖预加载详情页背景图、微缩装饰海报使用轻量 `<img>` + `content-visibility: auto`，以及 `DetailPage` `placeholderData` 兼容 `InfiniteData` 缓存实现丝滑切换。
   - **不伪造数据**：无评分/无平台/无出品方时隐藏对应徽章；不写死虚假 `4K HDR` 或预告时长。
   - 剪贴板复制必须统一调用 `copyTextSafe()` 以兼容非 HTTPS 局域网 HTTP。

6. **多奖项典藏专题专属规范（`/discover/awards`）**
   - 详见 `docs/design-specs/oscars/oscars-feature-spec.md` 与 `docs/design-specs/emmys/emmys-feature-spec.md`。
   - **语义换肤（`[data-award-theme]`）**：奥斯卡采用低饱和建筑香槟金（`#E8CF9C` / `#D4B475` / `#8E774D`），艾美奖采用暖钛银（`#F4F0E8` / `#DBD6CB` / `#9E9990`），两者的观众评分统一使用冷银灰 `#9BA7B8`；严禁高饱和 `#FFD700`、圆点阵或粗黄进度条。所有 Portal 弹层（档案抽屉 PC/Mobile、历届目录弹窗/抽屉、光丝 Tooltip）必须显式透传 `data-award-theme={awardBody}`。
   - **共用组件与编辑文案**：奥斯卡、艾美奖及未来金球奖共用 4 章节均衡年鉴档案抽屉与居中无边框 6 列一屏历届目录弹窗（PC 端无滚动条）；界面文案保持自然、克制的影视编辑口吻，避免开发/AI 术语（如「三赛道分镜」「莱卡环刻表盘」「光轨」等）。
   - **无框卡片与克制阴影高亮**：全站及所有奖项专题（奥斯卡/艾美奖/金球奖）的表演/导演/特色/工艺/海报/胶片坞卡片**严禁使用 `border` / `hover:border-*`**（避免 `overflow-hidden rounded-*` 与缩放图导致圆角拐角线条粗细不均及廉价框线感）；统一改用无边框 + 克制双层 `box-shadow`（深暗部投影 + 低饱和 `--award-accent-halo` 外溢微光）+ 轻上浮 `-translate-y-1` + 非命中项 `opacity-45`。
   - **数据诚实与性能**：评分对比缺失任一维度仅显示存在一侧的游标（不伪造分数），不展示虚假预告时长或胶片规格；艾美奖工作台严格与官方三大脚本剧集赛道对齐（固定 `01 剧情 / 02 喜剧 / 03 限定剧`，不虚构第四大主赛道，全部工艺赢家默认在下方全量展示）；艾美奖剧集年份优先展示按 `tv_seasons` 资格窗口（`(Y-1)-06-01 ~ Y-05-31`）匹配的参评 `第 N 季 · YYYY`（`S{N} · YYYY`），无匹配时才兜底 `YYYY 首播`；长列表卡片禁用 `backdrop-filter`，仅滚动后吸顶条、抽屉与弹窗使用。
