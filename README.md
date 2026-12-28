# Roam 旅行地图

[打开 Roam](https://annncatto.github.io/roam/)

拖动地球或按 `/` 搜索城市。点国家时，优先展示点击位置附近的城市，再从常用目的地补足，最多显示五个。左下角图层按钮切换自然、墨色和雾白。

## 安排行程

1. 在日历上依次选择出发日和返程日。单日行程点两次同一天即可，最长 90 天。
2. 选抵达站和返程站。首次选抵达站时会自动填入同一返程站，可以单独更改。住宿支持分晚设置。未确定的项目可留空。
3. 点地图标记或「添加地点」加入当日路线。搜索框旁的定位加号支持手动选点。拖动行尾手柄调整顺序，点两站间的浅色时间切换交通方式。
4. 点序号打卡，点地点名记笔记。日历按钮可以修改日期和住宿。右上角列车按钮开关地铁，点线路名可单独查看，再点一次恢复全部。

虚线只表示先后顺序。部分青岛路段带有历史道路几何，地铁按站序估时，包含进出站、候车与换乘余量。其余路段按距离、绕行系数与假设速度估算，跨海和跨山偏差可能较大。时间不含实时路况或班次。

## 存储和联网

「开始规划」后自动保存到当前浏览器的 localStorage。「我的旅行」提供 JSON 导入和导出。导入跳过已有旅行 ID。更换设备或清除浏览器数据前请导出备份，文件包含旅行记录，请妥善保管。

网站没有账号和服务端行程库。地图服务会收到浏览区域对应的瓦片请求。外部地点检索会发送查询词及城市中心坐标。笔记、打卡、日期和整份行程不会随检索发送。在线服务不可用时，内置地点和地铁仍可加载，未覆盖地点可手动标注。

## 开发与发布

使用 Node.js 22.12+，持续集成使用 Node.js 24。

```sh
npm ci
npm test
npm run dev
```

运行 `npm run build` 生成使用相对路径的 `dist/`。运行 `npm run preview` 后，另开终端用已安装的 Chrome 验证成品。

```sh
export URL=http://127.0.0.1:4173/
node scripts/check.mjs
npm run test:browser
MOBILE=1 npm run test:browser
```

GitHub Pages 的发布来源选 GitHub Actions。拉取请求运行单元测试和构建，合入 `main` 后只发布 `dist/`。部署配置见 [pages.yml](.github/workflows/pages.yml)。

| 目录或模块                                           | 维护内容                                     |
| ---------------------------------------------------- | -------------------------------------------- |
| `src/globe.js`、`terrain.js`、`cities.js`            | 正射投影、地形采样、国家拾取和城市检索       |
| `src/basemap.js`、`city-map.js`、`filters.css`       | 矢量瓦片、标注避让、地图叠层和滤镜           |
| `src/setup.js`、`calendar.js`、`finder.js`、`day.js` | 创建旅行、选点、日程卡片和记录               |
| `src/planner.js`、`itinerary.js`                     | 页面交互、跨日住宿和分段交通选择             |
| `src/library.js`、`storage.js`                       | 本地保存与备份                               |
| `src/places.js`、`transit.js`                        | 地点供应源、站点网络与估时                   |
| `public/cities/`、`places/`、`transit/`              | WGS84 坐标的城市索引、地点和按城市加载的线路 |

## 数据署名

- 地形与国界来自 [Natural Earth](https://www.naturalearthdata.com/) 公共领域数据。地形使用 Natural Earth II 的 NE2_50M_SR_W 栅格，等距圆柱投影，缩小至 2048 × 1024 WebP。国界通过 world-atlas 提供，Linux 下安装 iso-codes 后可用 `node scripts/atlas.mjs` 重新生成。
- 城市索引整理自 Natural Earth、[GeoNames](https://www.geonames.org/) 及人工补充，增加译名、拼音和显示优先级。GeoNames 数据遵循 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。城市补查使用 [Open-Meteo](https://open-meteo.com/)。
- [OpenFreeMap](https://openfreemap.org/) · [OpenMapTiles](https://openmaptiles.org/) · [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)。青岛概览来自 OpenFreeMap 的 20261220_080001_pt 矢量瓦片，缩放级别 10。地铁快照使用 Overpass 查询并整理站序，衍生数据库依 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。青岛使用简化的轨道几何和 OSRM 道路样本，其他城市按相邻车站连线。线路及站点覆盖可能不完整。
- 地点整理自地标与车站资料、青岛地图公开地点、[Wikipedia](https://www.wikipedia.org/) 地理标记，部分为近似位置。在线补充使用 Wikipedia 和 [Photon](https://photon.komoot.io/)。内置目录见 [catalog.json](public/places/catalog.json)。
