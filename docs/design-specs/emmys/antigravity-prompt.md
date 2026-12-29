# 给 Antigravity 的艾美奖专题开发 Prompt

> 直接复制下方代码块到新开的 session 中发送即可。**多奖项公共底座已于 2026-12-29 完成重构并验证通过**，本 Prompt 直接从艾美奖增量落地开始，避免重复改造。

```markdown
请在 Cinebox 项目中实现「艾美奖（Primetime Emmy Awards）」专题，解锁顶部三强切换胶囊中的 `艾美奖 Emmys`（同时继续保持 `金球奖` 为置灰 `筹备中 / Soon` 占位）。

### 一、必读规范与视觉参考（请先完整阅读）
1. 项目总规范与 UI 红线：`AGENTS.md`、`.agents/skills/cinebox-ui-rules/SKILL.md`
2. 艾美奖定稿规范（**含已完成底座清单、6 项红线、完整品类字典与接口契约**）：`docs/design-specs/emmys/emmys-feature-spec.md`
3. 4 张参考图（**仅沿用图 1 的 Cinebox 真实外壳，忽略图 2/3/4 中 AI 幻觉顶栏/侧边栏/底部分页条及图 4 示例时长**）：
   - `docs/design-specs/emmys/refs/01-emmys-hero-stage.jpg`（第一屏：三强切台、冷铂银 Hero、三赛道切台卡、吸顶光轨）
   - `docs/design-specs/emmys/refs/02-emmys-editorial-stage.jpg`（第二屏：全宽巨幕展台 + 厂牌格局高光药丸 + 浮层 ApertureDial + 带赛道筛选的 16:9 胶片坞）
   - `docs/design-specs/emmys/refs/03-emmys-lower-honors.jpg`（第三屏：赛道分栏切换 + 固定 5 列 3:4 肖像双向聚光灯 + 4 列 16:9 编剧/客串与工艺卡）
   - `docs/design-specs/emmys/refs/04-emmys-series-dossier-drawer.jpg`（剧集专属档案抽屉：7:5 无边框排版、当届明细 + 右栏全剧累计跨季轨迹 + 预告片段）
4. 已就绪代码基础（**无需重做，直接复用/扩展**）：
   - `packages/shared/src/taxonomy.ts` & `types.ts`（`AwardBody`、`AWARD_BODY_META`、通用查询函数、DTO 可选字段）
   - `apps/server/src/db/migrations.ts`（三表 `CHECK` 已支持 `golden_globes`，`media_awards` 已含 `track` / `network` / `season_number`）
   - `apps/server/src/services/awards-seed.ts`、`awards-sync.ts`、`job-worker.ts`、`ai.ts`、`routes/awards.ts`、`routes/people.ts`、`routes/admin.ts`（已去硬编码，支持 `body=emmys` 与 `media_type='tv'`）
   - `apps/web/src/index.css`（已含 `--emmy-platinum-*`、`--globe-bronze-*`、`[data-award-theme]` 与艾美观众缘中性银白 `#D4D4D8`）
   - `apps/web/src/components/awards/*`（含 `AwardBodyIcon.tsx` 内联 `EmmyAtomIcon`，5 处 Portal 均已透传 `data-award-theme`）
   - `apps/web/src/pages/AwardsPage.tsx`、`DetailPage.tsx`、`PersonDetailPage.tsx`

### 二、本期增量实现范围（严格按 spec 第 6 节推进）
1. **品类字典与静态种子**：在 `packages/shared/src/taxonomy.ts` 补齐 `EMMY_CATEGORIES`（~28–30 项）并接入 `AWARD_BODY_META.emmys` / `AWARD_CATEGORY_MAPS.emmys`；构建并校验 `apps/server/src/data/emmys-seed-*.json`（`ceremony_year` 统一存**赛季归属年**：75th=`2023`、76th=`2024`；标准化 `network` 首播厂牌，勿盲用 `studios_json`；`season_number` 无可靠来源时留 `null`）。
2. **后端增量字段与 9 月追新**：在 `routes/awards.ts` 为艾美返回 `trackWinners`、`networkBreakdown`、`cumulativeTotals`、`seriesArc`；在 `services/awards-sync.ts` 补齐艾美奖 `P4983` Wikidata SPARQL + Wikipedia/OpenAI 兜底适配器，并接入 `index.ts` 的种子自动导入与 `03:20` 9 月窗口追新（复用 `isInAwardWindow('emmys')`）。
3. **艾美四屏 UI 与入口升级**：
   - 解锁 `AwardsPage.tsx` 顶栏 `艾美奖 Emmys`，切换 `body` 时自动清空不兼容 URL 参数（`year`/`category`/`film`/`title`/`track`/`tag`/`decade`）；
   - 第一屏：三赛道 16:9 切台卡（仅 `xl+` 右下角贴底并约束左文宽度防重叠，`md–xl` 与移动端降级为底部紧凑三胶囊）；
   - 第二屏：顶部增加标准化 `network` 厂牌格局高光药丸（支持点击过滤/高亮），底部 16:9 胶片坞增加 `全部 / 剧情 / 喜剧 / 限定剧` 筛选；
   - 第三屏：标题右侧三赛道胶囊切换（默认跟随第二屏选中剧集赛道），**固定 5 列 3:4 肖像**（男主/女主/导演/男配/女配），**最佳编剧置于下排 16:9 工艺区首位**，工艺卡 > 8 张时支持「展开全部 / 收起」；
   - 档案抽屉：顶部 `ApertureDial` 与左栏明细**严格展示当前选中届次**；右栏「剧集跨季艾美轨迹（Series Dynasty Arc）」头部展示**全剧累计战绩**，节点仅在 `seasonNumber != null` 时标注 `S1..S4`，单届剧集自动回落主创轨迹；预告卡**严禁出现假时长角标**；
   - 升级 `apps/web/src/pages/DiscoverPage.tsx` 顶部典藏横幅为多奖项入口。

### 三、交付与验收要求
- 动手前先给出简明实施计划（并确认艾美种子覆盖年限 20 届 vs 30 届），确认后再分步编码；
- 完成后运行 `pnpm typecheck`、`pnpm test`、`pnpm build` 全部通过；
- 实机核验奥斯卡零回归与艾美奖桌面端（`1440×900`）/ 移动端（`390×844`）/ `READ_ONLY_MODE=true` 表现（含 Portal 弹层换肤与零假数据红线）。
```
