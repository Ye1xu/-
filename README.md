# 民大寻路演示版

这是校园地图与房间定位演示项目，数据通过 `JSON` 文件加载，不使用单文件内嵌数据。

## 启动

双击 `start.bat`，浏览器会自动打开：

`http://localhost:8080`

也可以在此目录运行：

```powershell
python -m http.server 8080
```

## 文件结构

```text
data/
  campus.json      校园地图与入口配置
  chongli.json     崇礼楼 1F—5F 房间数据
assets/
  campus-map-base.svg  校园总图矢量底图
  floor-1-plan.svg     1F 清晰矢量底图
  floor-2-plan.svg     2F 清晰矢量底图
  floor-3-plan.svg     3F 清晰矢量底图
  floor-4-plan.svg     4F 清晰矢量底图
  floor-5-plan.svg     5F 清晰矢量底图
  campus-map.jpg   原始校园地图参考资料
  floor-1.jpg      原始楼层图参考资料
  ...
css/styles.css     页面样式与动画
js/app.js          SVG 绘制、搜索和交互逻辑
index.html         页面结构
```

## 数据说明

- 房间位置使用百分比坐标，便于在不同屏幕尺寸下保持对齐。
- 总地图以 `campus-map-base.svg` 为底图，名称与可点击区域由 JSON 数据覆盖绘制。
- 楼层平面以提供的 5 张 SVG 为底图，房号、名称和点击区域由 JSON 数据覆盖绘制。
- 校园总览支持双指缩放、单指拖动和缩放按钮；楼层图也支持相同操作。
- 房间号与房间名称共同显示在房间矩形内部，名称过长时自动换行或省略。
- 房间名来自现有标识牌；没有采集到名称的房间显示“待补充”。
- 当前只接入崇礼楼，其他楼栋可继续按同一 JSON 结构扩展。
