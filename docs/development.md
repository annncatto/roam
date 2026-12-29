# 开发与发布

使用 Node.js 22.12+，持续集成使用 Node.js 24。

```sh
npm ci
npm test
npm run dev
```

运行 `npm run build` 生成使用相对路径的 `dist/`。本地默认使用空的公开路线索引。如需读取仓库的公开路线，构建后执行 `node scripts/build-routes.mjs`。运行 `npm run preview` 后，另开终端用已安装的 Chrome 验证成品。

```sh
export URL=http://127.0.0.1:4173/
node scripts/check.mjs
node scripts/phone-map.mjs
node scripts/city-pins.mjs
node scripts/forecast.mjs
node scripts/city-extent.mjs
node scripts/local-trip.mjs
node scripts/cities.mjs
node scripts/deck.mjs
node scripts/multi-place.mjs
node scripts/leg-display.mjs
node scripts/viewport.mjs
node scripts/drive.mjs
node scripts/public.mjs
node scripts/home-routes.mjs
node scripts/zoom.mjs
npm run test:browser
MOBILE=1 npm run test:browser
node scripts/performance.mjs
W=390 H=844 DPR=2 node scripts/performance.mjs
SLOW_TEXTURES=1 node scripts/performance.mjs
```

手机首页测试覆盖横竖屏、双指缩放和国家点选。市界测试验证图层切换和缺失数据回退。本机存储测试关闭并重新打开两次页面，核对私人行程、笔记与打卡。多选测试检查跨日标记、地图点选、批量加入和保存。分段测试检查逐段选择、跨站预览和配色。视野测试检查新增地点与返回日程时的镜头位置。历史轨迹测试验证旧记录可编辑，且无需读取定位。首页测试覆盖路线翻页、空列表与加载失败。公开路线测试模拟本站的路线索引，验证不同作者和设备之间的副本，不会创建真实 Issue。缩放脚本可用 `TILE=/path/to/urban.pbf` 指定密集街区样本，在不同版本间重放同一组操作。性能脚本报告初始资源响应体大小、浏览器实际渲染器、WebGL 提交帧间隔和帧缓冲大小。桌面模拟小屏只能验证布局和资源选择。

GitHub Pages 的发布来源选 GitHub Actions。拉取请求运行单元测试和构建，合入 `main` 或创建、编辑、关闭、重开、转移、删除 Issue 时重新构建并发布 `dist/`。公开路线会在部署成功后更新。部署配置见 [pages.yml](../.github/workflows/pages.yml)。

## 目录

| 目录或模块                                                              | 维护内容                                     |
| ----------------------------------------------------------------------- | -------------------------------------------- |
| `src/atlas.js`、`world.js`、`atlas.css`                                 | 手机平面地图和两种首页共用的地理数据         |
| `src/city-extent.js`、`boundary.js`、`scripts/boundaries.py`            | 市界图层、按需读取与行政区快照               |
| `src/globe.js`、`terrain.js`、`cities.js`                               | 透视投影、地形采样、国家拾取和城市检索       |
| `src/camera.js`、`renderer.js`、`earth.frag`                            | 轨道相机、纹理和光照                         |
| `src/orbit.js`、`approach.js`、`map-motion.js`                          | 日出、降落、路段镜头和方向动画               |
| `src/card-motion.js`、`deck.css`                                        | 行程浮卡手势与反馈                           |
| `scripts/ablation.mjs`、`src/scene.js`                                  | 消融轮廓与目的地剪影                         |
| `src/roads.js`、`roads.worker.js`、`leg-path.js`                        | 视野内道路拼接、路径搜索与折线压缩           |
| `src/basemap.js`、`basemap.worker.js`、`city-map.js`                    | 矢量瓦片、标注避让、地图叠层和滤镜           |
| `src/setup.js`、`calendar.js`、`finder.js`、`day.js`                    | 创建旅行、选点、日程卡片和记录               |
| `src/place-selection.js`                                                | 行程日期标记、多选顺序和地点去重             |
| `src/planner.js`、`itinerary.js`                                        | 页面交互、跨日住宿和分段交通选择             |
| `src/library.js`、`storage.js`、`trip-import.js`                        | 旅行库、本机保存和导入检查                   |
| `src/home-routes.js`、`src/route-shape.js`、`scripts/route-preview.mjs` | 首页公开路线、缩略图投影与精简摘要           |
| `src/public-routes.js`、`scripts/build-routes.mjs`                      | 公开路线压缩、GitHub 表单、索引构建和读取    |
| `src/drive.js`、`track.js`、`track-map.js`                              | 历史轨迹、分段显示和沿途标记                 |
| `src/departure.js`                                                      | 到发时间、浏览器内提醒和日历文件             |
| `src/places.js`、`transit.js`                                           | 地点供应源、站点网络与估时                   |
| `public/cities/`、`places/`、`transit/`                                 | WGS84 坐标的城市索引、地点和按城市加载的线路 |

## 显示与性能

手机首页采用米勒圆柱投影，复用本地的海岸线和国界。平面图不加载地球渲染器、地表贴图和云图。拖动与双指缩放时降低画布分辨率，松手后恢复，静止时停止绘制。进城后直接显示规划地图。

平板和桌面的地球首页空闲时镜头在全球与日出近景之间连续移动。拖动、搜索或打开旅行库时自动运镜暂停。首次选城降落约 2.0 至 2.2 秒，返回地球再选城约 1.2 秒。点按、滚轮或 Esc 可跳过降落。系统开启减少动态效果时直接切换。地球用历史卫星图和云图绘制，日照方向、海面反射、大气和近景云层采用视觉近似。云层与光照不反映实时天气。

地球视图内嵌 640 × 320 的地表预览，等待高分辨率纹理时也能显示光照。窄屏或节省流量模式只取小尺寸纹理。全屏文字与地球分层，动画连续掉帧时仅下调地球分辨率。空闲旋转在 60 Hz 屏幕约每秒绘制 30 次。进入城市即暂停绘制，停留 12 秒后释放地球纹理。WebGL 2 或 AVIF 不可用时回退到 Canvas，省略日出。

行程卡在构建时用简化的热扩散与相变模型计算一次消融轮廓。浏览器只加载 SVG 路径，切换目的地时用这条轮廓揭开剪影。

矢量地图在后台线程按 512 像素分块绘制。15 级起显示建筑轮廓，继续放大时复用源数据。滚轮连续缩放期间复用附近的低分辨率预览，停下后补齐清晰图块。源文件缓存上限 6 MiB，最多保留 48 张 96 × 96 的预览图。缺少 OffscreenCanvas 或 Worker 支持时改用灰度栅格底图。道路推算在需要时启动独立的 Web Worker，复用可见瓦片。

## 路线收录

首页仅读取 `routes/home.json` 的摘要。旅行库和分享链接 `?route=编号` 读取 `routes/index.json`。两个文件均由 `scripts/build-routes.mjs` 在发布时生成。已发布的快照独立于投稿服务，重新构建时如果数据源不可用，工作流会停止并保留线上版本。

### GitHub 投稿

启用 Issues 和 Pages，在 `src/route-source.js` 指定仓库。未启用匿名投稿时，所有 GitHub 用户均可提交路线。正文上限 60,000 字符，解压后上限 1 MiB。

1. [发布工作流](../.github/workflows/pages.yml) 从 main 构建。提交、修改或重新打开 Issue 时会检查所有开放投稿，核对标题、摘要、压缩数据、起止日期、站点和坐标。空行程、格式错误和普通 Issue 保持原状。
2. 归档前重新读取投稿。工作流只将行程中允许公开的字段写入 `data/routes/编号.json`，保留原始作者和编号。内容相同的副本共用首次收录的路线。同编号的其他内容不会覆盖原件。
3. 新文件提交成功后再部署。发布成功后，工作流复核原文并关闭对应的 Issue。若归档或部署失败，修复后重新运行工作流即可。写入由 GitHub Actions 完成，需允许工作流向 main 提交和关闭 Issue。
4. 撤下路线时，先确认 Issue 已关闭，再移除对应 JSON 并发布。Git 历史和原 Issue 中仍有公开记录。更改已发布行程时需重新投稿。

本地执行 `node scripts/build-routes.mjs` 只读取本地归档和已配置的匿名投稿源。检查开放的 GitHub 投稿时，可设置 `ROUTE_STAGE` 指向新的临时目录。脚本只生成待归档文件和校验记录，写入仓库和关闭 Issue 由工作流的后续步骤处理。

### 匿名投稿和审核

1. 在独立的 Supabase 项目中执行 [收件箱迁移](../supabase/migrations/001_inbox.sql)。打开 Data API，使用默认的 `public` 架构。可在空的本地测试库用 [权限测试](../supabase/tests/inbox.sql) 验证。
2. 在 GitHub 仓库的 Settings → Secrets and variables → Actions → Variables 设置 `VITE_SUPABASE_URL` 和 `VITE_SUPABASE_PUBLISHABLE_KEY`。分别使用项目的 HTTPS 地址和 `sb_publishable_` 开头的[公开密钥](https://supabase.com/docs/guides/api/api-keys)。这两项会发送到浏览器，请勿填入管理密钥。本地构建时将相同变量导出到终端环境。
3. 在 [Actions](https://github.com/annncatto/yaoye/actions/workflows/pages.yml) 选择 Run workflow 并运行 main。分享入口会改用匿名投稿。已归档的路线继续展示，新的 GitHub 投稿仅收录仓库所有者提交的路线。
4. 在 Supabase 的 Table Editor 打开 `yaoye_submissions`，查看 `pending` 行的 `trip`。核对地点、住宿、笔记和轨迹，确认适合公开后将 `status` 改成 `approved`，拒绝或撤回时改为 `rejected`。通过后记录即可从公开接口读取。每批处理完再运行一次上述工作流，发布后首页和分享链接同步更新。

浏览器通过 `submit_yaoye_route` 递交一份行程，匿名角色只能读取已通过的路线。提交前移除本机标识、提醒状态、原作者和已删除的预订。单份上限 64 KiB，每天最多 300 站。重复递交相同内容会复用记录。全站每 10 分钟最多接收 20 份新稿，最多保留 200 份待审核。定期清理拒绝的投稿。已收录的记录请保留原编号。
