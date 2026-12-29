# 地图与数据来源

## 地图联网

OpenFreeMap 或备用 OpenStreetMap 底图会收到浏览区域对应的瓦片请求。地铁快照未覆盖的城市可向 Overpass 请求附近线路。外部地点检索会发送查询词及城市中心坐标。笔记、打卡、日期和整份行程不会随检索发送。在线服务不可用时，内置地点和地铁仍可加载，未覆盖地点可手动标注。

行程天气只向 Open-Meteo 发送城市中心坐标，日期在本机匹配。预报最多缓存 3 小时，到当地午夜更新。

## 数据署名

- 日预报来自 [Open-Meteo](https://open-meteo.com/en/docs)，按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 署名。气温取整至摄氏度，降水概率取当日最高值。
- [市界数据与更新方法](../data/README.md)使用 [OpenStreetMap US Layercake](https://layercake.openstreetmap.us/layers/boundaries/) 的行政区数据，© OpenStreetMap contributors，衍生数据库按 ODbL 1.0 提供。
- 地表影像采用 Reto Stöckli / NASA Earth Observatory (GSFC) 的 [Blue Marble Next Generation](https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography/) [2004 年 8 月地形版](https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography/august/world.topo.200408.3x5400x2700_geo.tif)，云图取自 NASA [Blue Marble 云层合成图](https://assets.science.nasa.gov/content/dam/science/esd/eo/content-feature/bluemarble/images/cloud_combined_2048.jpg)。按屏幕加载 3200 × 1600 和 1664 × 832 或 2048 × 1024 和 1120 × 560 的 AVIF。
- 地形与国界来自 [Natural Earth](https://www.naturalearthdata.com/) 公共领域数据。地形使用 Natural Earth II 的 NE2_50M_SR_W 栅格，等距圆柱投影，缩小至 2048 × 1024 WebP。国界通过 world-atlas 提供，Linux 下安装 iso-codes 后可用 `node scripts/atlas.mjs` 重新生成。
- 城市索引整理自 Natural Earth、[GeoNames](https://www.geonames.org/) 及人工补充，增加译名、拼音和显示优先级。GeoNames 数据遵循 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。城市补查使用 [Open-Meteo](https://open-meteo.com/)。
- [OpenFreeMap](https://openfreemap.org/) · [OpenMapTiles](https://openmaptiles.org/) · [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright)。地铁快照使用 Overpass 查询并整理站序，衍生数据库依 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。青岛使用简化的轨道几何和 OSRM 道路样本，其他城市按相邻车站连线。线路及站点覆盖可能不完整。
- 地点整理自地标与车站资料、青岛地图公开地点、[Wikipedia](https://www.wikipedia.org/) 地理标记，部分为近似位置。在线补充使用 Wikipedia 和 [Photon](https://photon.komoot.io/)。内置目录见 [catalog.json](../public/places/catalog.json)。
