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
   - **下拉、胶囊与吸顶容器规范**：严禁原生 `<select>`，统一使用 Radix 封装的 `CinemaSelect`；类型筛选使用无边框暗玻璃胶囊 + 纯白实心 `layoutId` 弹簧滑块；保留 `index.css` 中 `html { scrollbar-gutter: stable; }`、`html, body { overflow-x: clip; }`（禁用 `overflow-x: hidden` 以保障 `position: sticky` 吸顶条正常工作）与 `html body[data-scroll-locked]` 清零规则，防止打开下拉/抽屉时页面横向收缩。全高侧边抽屉须通过 Portal 渲染，移动端底部抽屉复用 `vaul`（`z-[60]` 覆盖底部 4 Tab 栏）。

3. **卡片比例与平台标识梯度**
   - **16:9 横向**：Hero 背景、正在追更、本周上新/精选横滑行、今日考古、预告与花絮缩略图。
   - **2:3 竖版**：口碑 Top 10、分类海报墙（PC 6 列 / 移动端 3 列）、相似推荐、片单海报墙、影人作品墙。
   - **演职员竖版头像**：必须使用 `object-cover object-top` 避免切额头。
   - **平台归属三层梯度（`ProviderBadge`）**：详情页与首页 Hero 为 `prominent` 可点击暗玻璃胶囊（详情页同时分栏展示 `出品方 / 出品 / 首播` 与 `流媒体`）；首页 16:9 卡为 `card` 小标签；2:3 海报墙为左上角 `subtle` 低对比微标（按平台筛选时优先显示命中平台）；`max` 统一写全称 **`HBO Max`**。

4. **防“字叠字”、图片过渡与触屏体验**
   - PC 端 `2:3` 海报墙默认态干净展示原版海报，不叠文字；Hover 浮起后再显示暗渐变遮罩、双语片名、双平台评分、`▶` 与 `+` 快捷按钮。
   - 移动端无 Hover：采用 3 列 `2:3` 海报墙，右上角克制评分小胶囊，海报下方 1 行片名 + 年份；轻触进详情，长按弹出底部快捷菜单。
   - 图片统一走 `CinemaImage`（BlurHash 画布 / 主色调 shimmer 交叉淡入，`kenBurns` 在 `onLoad` 后落位）；注意 Tailwind v4 `.relative` 可能排在 `.absolute` 后，容器若已传 `absolute` / `fixed` 严禁再注入 `relative`。

5. **性能、动效与数据诚实**
   - 动效统一复用 `src/lib/motion.ts` 的 `CINEMA_EASE` / `TAB_SPRING` / `MODAL_SPRING`，仅动画 `transform` + `opacity`。
   - 长列表卡片避免大面积实时 `backdrop-filter`，仅保留给顶栏、弹窗与抽屉。
   - **不伪造数据**：无评分/无平台/无出品方时隐藏对应徽章；不写死虚假 `4K HDR` 或预告时长。
   - 剪贴板复制必须统一调用 `copyTextSafe()` 以兼容非 HTTPS 局域网 HTTP。

6. **奥斯卡典藏专题专属规范（`/discover/awards`）**
   - 详见 `docs/design-specs/oscars/oscars-feature-spec.md`。
   - 仅在该专题内启用低饱和建筑香槟金 Token（`#E8CF9C` / `#D4B475` / `#8E774D`），冷银色 `#9BA7B8` 区分观众缘；严禁高饱和 `#FFD700`、圆点阵或粗黄进度条。
   - 精密组件严守数据诚实：对焦标尺缺失任一维度仅显示存在一侧的游标（不伪造分数），不展示虚假预告时长或胶片规格；长列表卡片禁用 `backdrop-filter`，仅吸顶光轨、抽屉与 Popover 使用。
