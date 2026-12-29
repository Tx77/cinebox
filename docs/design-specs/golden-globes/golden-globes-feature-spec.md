# Cinebox 金球奖（Golden Globe Awards）专题前期设计与技术规划

> **文档状态**：前期规划定稿（2026-12-29），底层数据库与 CSS 主题底座已预留；待艾美奖专题上线后，按本规划生成视觉参考图（`refs/`）与正式开发 Prompt。  
> **存放路径**：`docs/design-specs/golden-globes/`  
> **定位**：Cinebox「三大奖项典藏（奥斯卡 / 艾美奖 / 金球奖）」第三篇章——**影剧跨界总殿堂**。不同于纯电影的奥斯卡与纯剧集的艾美奖，金球奖天然横跨电影与电视双介质，是 Cinebox 片库联动度最高的年度风向标专题。

---

## 1. 视觉定位与美学矩阵（底座已落地）

挂载 `data-award-theme="golden_globes"`（已写入 `apps/web/src/index.css`）：

- **主题意象**：午夜晚宴 × 玫瑰古铜子午线（比奥斯卡香槟金更暖润、深沉，与艾美冷铂银形成冷暖三角制衡）
- **核心 Token**：
  - `--award-accent-bright`：`#E5B39B`（暖玫瑰亮铜）
  - `--award-accent-primary`：`#C4836B`（玫瑰古铜）
  - `--award-accent-muted`：`#7A4E3E`
  - `--award-accent-glow`：`rgba(196, 131, 107, 0.16)`
  - `--award-accent-border`：`rgba(196, 131, 107, 0.42)`
  - `--award-audience-color`：`#9BA7B8`（冷银，与玫瑰古铜对比清晰）
- **图腾资产**：`GlobeMeridianIcon`（`1.35px` 极细线框经纬球体，已内联至 `apps/web/src/components/awards/AwardBodyIcon.tsx`）。

---

## 2. 架构独特性：双介质 × 双赛道矩阵

金球奖最大的产品特色是 **电影（Movie）+ 剧集（TV）双轴并行**，且电影与剧集各自拆分为「剧情」与「音乐/喜剧」两大赛道：

- **电影轴（`media_type = 'movie'`）**：
  - `剧情片 Drama`（`best_motion_picture_drama`）
  - `音乐/喜剧片 Musical or Comedy`（`best_motion_picture_musical_comedy`）
  - 特色长片：`最佳动画长片`、`最佳非英语电影`
- **剧集轴（`media_type = 'tv'`）**：
  - `剧情类剧集`（`best_tv_drama`）
  - `音乐/喜剧类剧集`（`best_tv_comedy`）
  - `限定剧 / 选集剧 / 电视电影`（`best_tv_limited`）

### 四屏交互建议（沿用奥斯卡/艾美同源骨架）
1. **第一屏 · 主舞台与双介质导播切台**：
   - `xl+` 右下角采用紧凑的 **介质切换（电影 / 剧集）+ 赛道头奖预览卡**（电影默认展示「剧情 / 音喜」2 张，剧集默认展示「剧情 / 音喜 / 限定」3 张）；
   - `md–xl` 与移动端收起为 Hero 底部紧凑切换胶囊；
   - 吸顶 `OpticalYearRail` 沿用统一组件，玫瑰古铜指针，`历届速览` 弹窗内展示当届剧情片与剧情剧集双头奖。
2. **第二屏 · 巨幕展台与 16:9 胶片坞**：
   - 顶部高光药丸展示当届「电影大赢家 + 剧集大赢家」；
   - 底部 16:9 胶片坞提供 `全部` | `电影` | `剧集` 筛选（必要时二级细分为 `剧情 / 音喜 / 限定`）；
   - 展台眉标明确标识 `电影 · 剧情片` 或 `剧集 · 剧情类` 以避免介质混淆。
3. **第三屏 · 双介质分栏荣誉殿堂**：
   - 标题右侧提供 `电影 · 剧情` | `电影 · 音喜` | `剧集 · 剧情` | `剧集 · 音喜` | `限定剧` 胶囊（默认跟随第二屏当前选中作品的介质与赛道）；
   - 上排 `3:4` 肖像廊展示对应赛道主表演奖项（金球奖男女配角为跨赛道合并颁发，可在通用区或高亮关联呈现）；
   - 下排 `16:9` 剧照卡展示最佳导演、最佳剧本、最佳原创配乐、最佳原创歌曲、最佳动画长片、最佳非英语电影。
4. **专属档案抽屉（`AwardDossierDrawer`）**：
   - **关键约束**：由于金球奖为混合介质，打开抽屉时必须**显式传递 `mediaType`（`?mediaType=movie|tv`）**，防止同 TMDB ID 电影与剧集碰撞；
   - 电影档案展示电影式元数据（片长 / 出品方）与影人冲金球轨迹；剧集档案展示剧集式元数据（厂牌 / 播映区间）与多届金球轨迹；
   - 同样严守「当届明细 vs 右栏跨届轨迹累计」分离与零假数据（禁假时长、禁猜测季号）。

---

## 3. 已有底座就绪清单（2026-12-29 已完成）

以下底层能力已提前打通，后续开发金球奖可直接复用：
- `@cinebox/shared`：`AwardBody` 已包含 `'golden_globes'`；`AWARD_BODY_META.golden_globes` 已注册（`defaultMediaType: null`、`topCategoryKeys` 已列齐 5 大头奖、`estimateCeremonyNumber: (y) => y - 1943`）；`parseAwardBody` 同时兼容 `'golden_globes'` 与 `'golden-globes'`。
- `migrations.ts`：三表 `CHECK` 约束已允许 `'golden_globes'`，`media_awards` 已含 `track` / `network` / `season_number`。
- `awards-seed.ts` & `routes/awards.ts`：`buildAwardDedupeKey`、`filmGroupKey`、`reconcileAndComputeHighlights` 均已按 `(tmdb_id, media_type)` 隔离电影与剧集（已通过同 ID 混装集成测试）；`GET /api/awards/films/:tmdbId` 在 `defaultMediaType: null` 下支持 `?mediaType=movie|tv` 精准定位。
- `awards-sync.ts`：已预留 `isInAwardWindow('golden_globes')`（每年 **1 月 1 日 – 1 月 20 日**）。
- 前端：`[data-award-theme="golden_globes"]`、玫瑰古铜全套语义变量、`GlobeMeridianIcon`、5 处 Portal 主题透传及跨页徽标 `?body=golden_globes` 均已就位。

---

## 4. 标准品类字典草案（`GOLDEN_GLOBE_CATEGORIES`，约 24–26 项）

| 分组 | 建议 `category_key` | 介质 | 说明 |
| --- | --- | :---: | --- |
| **电影头奖** | `best_motion_picture_drama`、`best_motion_picture_musical_comedy` | `movie` | |
| **电影表演** | `best_film_actor_drama`、`best_film_actress_drama`、`best_film_actor_comedy`、`best_film_actress_comedy`、`best_film_supporting_actor`、`best_film_supporting_actress` | `movie` | 男女配角跨赛道合并，设 `allowMultiplePerTitle: true` |
| **电影综合与工艺** | `best_director`、`best_screenplay`、`best_animated_feature`、`best_non_english_film`、`best_original_score`、`best_original_song` | `movie` | 导演/剧本跨赛道合并 |
| **剧集头奖** | `best_tv_drama`、`best_tv_comedy`、`best_tv_limited` | `tv` | 含历年 Television Movie 合并 |
| **剧集表演** | `best_tv_actor_drama`、`best_tv_actress_drama`、`best_tv_actor_comedy`、`best_tv_actress_comedy`、`best_tv_actor_limited`、`best_tv_actress_limited`、`best_tv_supporting_actor`、`best_tv_supporting_actress` | `tv` | 男女配角跨赛道合并，设 `allowMultiplePerTitle: true` |

> **历史变更说明**：2024 年起新增的商业/流媒体类奖项或 2026+ 新设单项可在种子清洗阶段按需纳入，不强求向前回填不存在的年份。

---

## 5. 待准备资产与实施前置清单

1. **视觉参考图（`docs/design-specs/golden-globes/refs/`）**：
   - `01-globes-hero-stage.jpg`（玫瑰古铜色温 + Cinebox 真实顶栏 + 电影/剧集双介质切台）
   - `02-globes-editorial-stage.jpg`（巨幕展台 + 影剧双赢家药丸 + 胶片坞介质筛选）
   - `03-globes-lower-honors.jpg`（双介质多赛道表演肖像廊 + 导演/编剧/配乐工艺卡）
   - `04-globes-dossier-drawer.jpg`（双介质档案抽屉示例）
2. **矢量徽标导出**：如需独立 `.svg` 文件，从 `AwardBodyIcon.tsx` 的 `GlobeMeridianIcon` 同步导出至 `assets/globe-meridian-minimal.svg`。
3. **离线静态种子**：`apps/server/src/data/golden-globes-seed-1996-2026.json`（Wikidata 电影用 `P4947`、剧集用 `P4983`，注意金球奖常规于每年 1 月颁发，可按颁奖日历年 `ceremony_year` 落库，第 82 届 = `2025`、第 83 届 = `2026`）。
4. **开发与追新落地**：
   - 补齐 `GOLDEN_GLOBE_CATEGORIES` 注册表；
   - 实现 1 月窗口 `awards-sync.ts` 金球奖适配器（双属性 `P4947` / `P4983`）；
   - 解锁 `AwardsPage.tsx` 顶栏第三强胶囊，完成混合介质筛选与 `mediaType` 显式透传；
   - 全量 `typecheck` / `test` / `build` 与桌面/移动/只读 E2E 验收。
