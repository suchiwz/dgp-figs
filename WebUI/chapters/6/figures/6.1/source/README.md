# 图 6.1　点云与曲面重建

图 6.1 是第六章第一幅插图。原稿文件名前缀 `02` 只表示旧版文件顺序。工作台显示无字三联图，教材排版稿另加原稿的一支箭头和三组转曲图注。

## 数据及署名

人头模型改编自 Lee Perry-Smith / Infinite-Realities 的 *Infinite, 3D Head Scan*，取自 [three.js 的 LeePerrySmith 模型](https://github.com/mrdoob/three.js/tree/dev/examples/models/gltf/LeePerrySmith)，许可为 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)。另见[模型与授权说明](https://github.com/keijiro/InfiniteScan#infinite-scan-3d-head-model)。改编步骤包括颈部裁切、表面采样、曲面重建与重新渲染。教材图注或版权页请保留上述署名、来源、许可和改编说明。

本目录保留此前三维原稿「曲面重建3D」的原始扫描 `LeePerrySmith.glb`、实验脚本 `geometry.py`、采样与重建数据、拓扑检查记录 `topology.json`。此次沿用已有实验结果。`labels.svg` 仅保存旧稿 `02_点云与曲面重建_三维渲染.svg` 的箭头和字形路径。

| 从左至右 | 原始数据 | 工作台网格 | 数据对应 |
| --- | --- | --- | --- |
| (a) 输入：点云 | `points.xyz`、`oriented.xyzn`、`sites.npz` | `../models/points.json` | 全部 3,745 个点。XYZ 后附单位法向即 XYZN，NPZ 的 p、n、h 分别为位置、法向和局部间距。 |
| (b) 输出：三角网格曲面 | `triangles.obj`、`sites.npz` 的 p、f | `../models/triangles.json` | 3,745 个顶点与点云同序，7,431 个三角形，11,175 条边。 |
| (c) 输出：隐式曲面 | `implicit.obj`、`poisson.npz` 的 v、f | `../models/implicit.json` | 同一有向点集重建的泊松等值面，52,634 个顶点、104,999 个三角形。 |

(b) 从三维 Delaunay 剖分中提取分界面，局部翻边优化三角形。(c) 先按局部切平面加密，再做泊松重建，深度 8、尺度 1.12。体素闭运算半径为 2，经窄带符号距离平滑、Marching Cubes 和网格简化得到等值面。两张曲面各有一个连通分量，开口均位于颈部。球旋转算法的对照数据只用于实验比较。

## 坐标和显示

- 使用扫描模型的相对单位，原件为 Y 向上。三个视图共用 Blender 的 YXZ 欧拉旋转，X、Y、Z 角分别为 4°、−16.5°、−7.5°。用旋转后的采样点包围盒中心平移三组数据，共用尺度，使 (b) 投影高度为 2.22。保留 (c) 的真实相对尺寸。
- 转换脚本将显示坐标 (x, y, z) 写成 Z 向上的 (x, −z, y)，保留原三角形顺序，JSON 索引从 0 开始。根据各组包围盒设置 `height` 和 `position`，抵消工作台的单独归一化。正交画幅 710 × 252，视野高度 2.52，三个中心横坐标为 96、407、621。
- (a) 沿原相机视线用 (b) 作遮挡检测，深度容差为原单位 0.025。可见的 1,900 个点各用一个 80 面小球标记，大小沿用原图的间距函数。工作台统计的 152,000 个三角形仅用于点标记，点之间没有连边。改变视角时该子集不会自动更新，若要换机位，应在 `convert.py` 中调整旋转并重算可见点。
- 采用全书白底缎金和公共三灯。左图用深金色突出散点，中、右图采用相同的缎金材质并减弱高光。中图绘制真实三角形边。正交相机平视，地面投影不入画。

## 复现

在仓库根目录运行。工作台直接使用已登记的 JSON，预览不依赖 Blender 或 Python。首次检出按仓库说明初始化 USTC-DGP 子模块。

```sh
node server.cjs
```

打开 [本地图 6.1](http://127.0.0.1:3010/#6.1)。恢复原画幅时默认长边 2048 px，输出 2048 × 727。浏览器的 WebGPU 实时、快速导出、路径追踪和 Mesh Viewer 已核对。印刷稿使用本机 Blender 5.1.0 Cycles、OptiX、RTX 4080 SUPER，最大 128 采样。

### 从已存实验转换

使用 Blender 5.1 自带的 NumPy、mathutils 和 bmesh。以下命令会核对 XYZ、XYZN 和两份 OBJ 与 NPZ 的对应关系，重建 `models/`。默认保留已有 `project.json`。需要同时恢复图级默认参数时，在命令末尾加 `-- --reset-project`。

```sh
blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P WebUI/chapters/6/figures/6.1/source/convert.py
```

若要从 GLB 重做实验，请在本目录的副本里运行 `python geometry.py`。此步骤会覆盖副本里的实验文件。原实验环境为 Python 3.12、NumPy 1.26.4、SciPy 1.13.1、Open3D 0.19.0、Numba 和 scikit-image。采样间距 0.137，随机种子 1260，颈部裁切 Y = −1.36。并行泊松计算可能使顶点数略有变化，图 6.1 以已存 NPZ 为准。

### 生成印刷版

使用仓库的场景解析器和 `scripts/studio/project.py`。需要 Node.js 22.12 以上、sharp、Blender 5.1，以及带有 ReportLab、Pillow、pypdfium2 的 Python。将 Blender 加入 PATH，或用环境变量 `BLENDER_PATH` 指定程序。无 GPU 时可设置 `CYCLES_DEVICE=CPU`。

```sh
node WebUI/chapters/6/figures/6.1/source/render.mjs .pages/print-6.1 --paper
python WebUI/chapters/6/figures/6.1/source/layout.py .pages/print-6.1/fig_6_1_surface_reconstruction_satin.png .pages/print-6.1
```

第一条生成 5680 × 2016 白底无字 PNG，第二条将原矢量图注与箭头加到渲染层上，输出 5680 × 2328 PNG、SVG 和宽 448 pt 的 PDF。SVG 和 PDF 的三维渲染层为位图，标注为矢量路径。目录 `.pages/print-6.1` 不参与站点发布。
