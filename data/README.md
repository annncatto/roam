# 城市边界

`boundaries.jsonl` 是供旅行地图显示的简化行政界线，来自 [OpenStreetMap US Layercake 的 Boundaries 图层](https://layercake.openstreetmap.us/layers/boundaries/)。源文件的 HTTP Last-Modified 为 2026-12-13。© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，本衍生数据库同样按 [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) 提供。

每行依次存放国家或地区代码、目录显示名、中心纬度、中心经度、OSM 关系编号和边界环。每个环独立使用五位小数的差分折线编码。包含城市中心点的外环排在最前。几何简化保留拓扑，省略微小离岛和孔洞。海域、飞地与市中心的距离可能很大。这里只提供旅行浏览尺度的参考。

更新时先将 [GeoParquet 源文件](https://data.openstreetmap.us/layercake/boundaries.parquet) 下载到仓库外。在带 DuckDB 和 Shapely 的 Python 环境中运行以下命令。

```sh
python scripts/boundaries.py /path/to/boundaries.parquet
npm test
npm run build
```

脚本依据城市目录的名称、中心点和当地行政层级筛选 OSM 关系，再做点在多边形内的检查。同名或行政层级特殊的目的地在 `EXACT` 中维护，增加条目前应核对关系名称、层级和范围。相同优先级下无法消除歧义的条目会跳过。更新后复核覆盖数量和常用城市的关系编号，并更新本页源数据日期。

日常构建只需仓库内的快照。Vite 将数据拆到 `dist/borders/`，开发服务器提供相同的相对路径。浏览器选城后只读一次对应的小文件，再核对城市名、国家或地区与中心坐标，不会将完整数据库打入脚本。
