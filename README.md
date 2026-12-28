# Yaoye 旅行地图

[打开 Yaoye](https://annncatto.github.io/roam/)

界面预览　[地球](docs/home.webp) · [桌面行程](docs/route.webp) · [手机行程](docs/phone.webp) · [双站视图](docs/pair.webp)

拖动地球或按 `/` 搜索城市。点国家时，优先展示点击位置附近的城市，再从常用目的地补足，最多显示五个。随机目的地从完整城市目录等概率抽取。首页左下角图层按钮切换自然、航拍和雾白。右侧日出按钮进入地平线近景，可停留、拖动，点地球图标回到全球视角。

## 安排行程

1. 在日历上依次选择出发日和返程日。单日行程点两次同一天即可，最长 90 天。
2. 选抵达站和返程站。首次选抵达站时会自动填入同一返程站，可以单独更改。可分别填写到站、发车时间，选提前 5 至 120 分钟提醒。提醒采用本机时区，只在这份行程页面可见时出现。离开网页后需要提醒时，选择「导出日历」，将 ICS 文件导入系统日历并检查通知设置。住宿支持分晚设置。未确定的项目可留空。
3. 点地图标记或「添加地点」加入当日路线。搜索框旁的定位加号支持手动选点。拖动行尾手柄调整顺序，点地点旁的浅色里程与时间查看相邻两站，切换交通方式。用左右箭头切换路段，点「全部地点」或按 Esc 回到原来的列表位置。
4. 点序号打卡，点地点名记笔记。日历按钮可以修改日期和住宿。右上角列车按钮开关地铁，可按线路筛选。总览用灰色细轨显示路网，选中线路或查看换乘路段时显示线路色。
5. 桌面可拖动标题栏移动卡片。手机横滑切换可见日期，下滑标题栏收起日程。拖动地图也会收起日程，点日期条展开。当天安排两个以上地点后，点日期旁的路线图标查看预计里程和在途时间，点图钉图标回到日程。

规划视图的虚线只表示先后顺序。轨迹和分段视图优先使用已有的路线数据。缺少步行或驾车路线时，浏览器用当前视野的矢量道路推算，缩放可能改变线形，无法连接的路段用虚线表示。规划页的「轨迹」不采集 GPS 位置，估算路线不能用于导航。

部分青岛路段带有历史道路几何，地铁按站序估时，包含进出站、候车与换乘余量。其余路段按距离、绕行系数与假设速度估算，跨海和跨山偏差可能较大。里程汇总沿用分段估算，避免随视野改变。时间不含实时路况或班次。

## 自驾记录

在地图右上角点汽车，选「开始记录」并允许定位。蓝线显示当天的实测轨迹，点旗子标记当前位置。拖动地图会暂停镜头跟随，点定位图标恢复。点里程查看分段和标记，停车后可以补写笔记。点「结束」保存，左上角返回行程。再次打开同一天，汽车下方的蓝线表示有记录。

只在开始记录后请求定位。请保持网页可见，锁屏或切到后台时可能停止采样。恢复后另起一段，里程不含中断的区间。未允许定位时，仍可点旗子再点地图手动标记。

## 保存和公开路线

- 加入首个地点、车站或住宿即在本机自动保存，打卡和调整路线也会更新。自驾在首个定位、标记、结束或离开时写入，记录中每隔约 12 秒保存变化。数据保存在浏览器 localStorage，清除网站数据或结束隐私浏览可能丢失。存储空间不足时请在关闭页面前导出。
- 「我的旅行」支持 JSON 备份和恢复。导入时跳过相同 ID。备份包含笔记和定位记录，请妥善保管。
- 在旅行缩略图下点分享按钮，核对公开范围，再用自己的 GitHub 账号提交 Issue。短路线自动填入正文，较长的路线需要复制后粘贴。保留预填标题及完整正文。每次提交生成独立的公开版本，本机修改不会自动更新它。
- 打开「我的旅行」会先显示本机行程，再自动列出带作者名的公开路线。换设备后无需登录即可查看、复制链接或存为独立副本。公开内容包括日期、车站、住宿、笔记、打卡、标记和完整自驾轨迹。删除本机副本不会删除公开记录。关闭 Issue 后，下一次部署会从列表移除这份路线，GitHub 上仍可查看原内容。
- GitHub Actions 在部署时从 [GitHub Issues](https://github.com/annncatto/roam/issues) 生成公开路线索引，作者取自 Issue 账号。分享链接使用 `?route=编号`。只有打开旅行库或分享链接时，浏览器才会读取本站的 `routes/index.json`。仓库需启用 Issues，网站无需保存令牌。若部署到自己的仓库，请修改 `src/public-routes.js` 的 `repo`。公开正文最多 60,000 字符，解压后的数据最多 1 MiB。超限时可改用 JSON 备份。

## 地图联网

OpenFreeMap 或备用 OpenStreetMap 底图会收到浏览区域对应的瓦片请求。地铁快照未覆盖的城市可向 Overpass 请求附近线路。外部地点检索会发送查询词及城市中心坐标。笔记、打卡、日期和整份行程不会随检索发送。在线服务不可用时，内置地点和地铁仍可加载，未覆盖地点可手动标注。

## 显示与性能

首页空闲时镜头在全球与日出近景之间连续移动。拖动、搜索或打开旅行库时自动运镜暂停。首次选城降落约 2.0 至 2.2 秒，返回地球再选城约 1.2 秒。点按、滚轮或 Esc 可跳过降落。系统开启减少动态效果时直接切换。地球用历史卫星图和云图绘制，日照方向、海面反射、大气和近景云层采用视觉近似。云层与光照不反映实时天气。

首屏内嵌 640 × 320 的地表预览，等待高分辨率纹理时也能显示光照。窄屏或节省流量模式只取小尺寸纹理。全屏文字与地球分层，动画连续掉帧时仅下调地球分辨率。空闲旋转在 60 Hz 屏幕约每秒绘制 30 次。进入城市即暂停绘制，停留 12 秒后释放地球纹理。WebGL 2 或 AVIF 不可用时回退到 Canvas，省略日出。

行程卡在构建时用简化的热扩散与相变模型计算一次消融轮廓。浏览器只加载 SVG 路径，切换目的地时用这条轮廓揭开剪影。

矢量地图在后台线程按 512 像素分块绘制。15 级起显示建筑轮廓，继续放大时复用源数据。滚轮连续缩放期间复用附近的低分辨率预览，停下后补齐清晰图块。源文件缓存上限 6 MiB，最多保留 48 张 96 × 96 的预览图。缺少 OffscreenCanvas 或 Worker 支持时改用灰度栅格底图。道路推算在需要时启动独立的 Web Worker，复用可见瓦片。

## 开发与发布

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
node scripts/cities.mjs
node scripts/deck.mjs
node scripts/drive.mjs
node scripts/public.mjs
node scripts/zoom.mjs
npm run test:browser
MOBILE=1 npm run test:browser
node scripts/performance.mjs
W=390 H=844 DPR=2 node scripts/performance.mjs
SLOW_TEXTURES=1 node scripts/performance.mjs
```

自驾测试模拟浏览器定位与授权。公开路线测试模拟本站的路线索引，验证不同作者和设备之间的副本，不会创建真实 Issue。缩放脚本可用 `TILE=/path/to/urban.pbf` 指定密集街区样本，在不同版本间重放同一组操作。性能脚本报告初始资源响应体大小、浏览器实际渲染器、WebGL 提交帧间隔和帧缓冲大小。桌面模拟小屏只能验证布局和资源选择。

GitHub Pages 的发布来源选 GitHub Actions。拉取请求运行单元测试和构建，合入 `main` 或创建、编辑、关闭、重开、转移、删除 Issue 时重新构建并发布 `dist/`。公开路线会在部署成功后更新。部署配置见 [pages.yml](.github/workflows/pages.yml)。

| 目录或模块                                           | 维护内容                                     |
| ---------------------------------------------------- | -------------------------------------------- |
| `src/globe.js`、`terrain.js`、`cities.js`            | 透视投影、地形采样、国家拾取和城市检索       |
| `src/camera.js`、`renderer.js`、`earth.frag`         | 轨道相机、纹理和光照                         |
| `src/orbit.js`、`approach.js`、`map-motion.js`       | 日出、降落、路段镜头和方向动画               |
| `src/card-motion.js`、`deck.css`                     | 行程浮卡手势与反馈                           |
| `scripts/ablation.mjs`、`src/scene.js`               | 消融轮廓与目的地剪影                         |
| `src/roads.js`、`roads.worker.js`                    | 视野内道路拼接与路径搜索                     |
| `src/basemap.js`、`basemap.worker.js`、`city-map.js` | 矢量瓦片、标注避让、地图叠层和滤镜           |
| `src/setup.js`、`calendar.js`、`finder.js`、`day.js` | 创建旅行、选点、日程卡片和记录               |
| `src/planner.js`、`itinerary.js`                     | 页面交互、跨日住宿和分段交通选择             |
| `src/library.js`、`storage.js`、`trip-import.js`     | 旅行库、本机保存和导入检查                   |
| `src/public-routes.js`、`scripts/build-routes.mjs`   | 公开路线压缩、GitHub 表单、索引构建和读取    |
| `src/drive.js`、`track.js`、`track-map.js`           | 自驾定位、轨迹分段和沿途标记                 |
| `src/departure.js`                                   | 到发时间、浏览器内提醒和日历文件             |
| `src/places.js`、`transit.js`                        | 地点供应源、站点网络与估时                   |
| `public/cities/`、`places/`、`transit/`              | WGS84 坐标的城市索引、地点和按城市加载的线路 |

## 数据署名

- 地表影像采用 Reto Stöckli / NASA Earth Observatory (GSFC) 的 [Blue Marble Next Generation](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography/) [2004 年 8 月地形版](https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography/august/world.topo.200408.3x5400x2700_geo.tif)，云图取自 NASA [Blue Marble 云层合成图](https://assets.science.nasa.gov/content/dam/science/esd/eo/content-feature/bluemarble/images/cloud_combined_2048.jpg)。按屏幕加载 3200 × 1600 和 1664 × 832 或 2048 × 1024 和 1120 × 560 的 AVIF。
- 地形与国界来自 [Natural Earth](https://www.naturalearthdata.com/) 公共领域数据。地形使用 Natural Earth II 的 NE2_50M_SR_W 栅格，等距圆柱投影，缩小至 2048 × 1024 WebP。国界通过 world-atlas 提供，Linux 下安装 iso-codes 后可用 `node scripts/atlas.mjs` 重新生成。
- 城市索引整理自 Natural Earth、[GeoNames](https://www.geonames.org/) 及人工补充，增加译名、拼音和显示优先级。GeoNames 数据遵循 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。城市补查使用 [Open-Meteo](https://open-meteo.com/)。
- [OpenFreeMap](https://openfreemap.org/) · [OpenMapTiles](https://openmaptiles.org/) · [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)。地铁快照使用 Overpass 查询并整理站序，衍生数据库依 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。青岛使用简化的轨道几何和 OSRM 道路样本，其他城市按相邻车站连线。线路及站点覆盖可能不完整。
- 地点整理自地标与车站资料、青岛地图公开地点、[Wikipedia](https://www.wikipedia.org/) 地理标记，部分为近似位置。在线补充使用 Wikipedia 和 [Photon](https://photon.komoot.io/)。内置目录见 [catalog.json](public/places/catalog.json)。
