# 第十五章 · 体参数化

| 图号 | 三维实例 | 实验数据与转换说明 |
| --- | --- | --- |
| 15.1 | 小鸭的四面体网格剖视、六面边界划分与立方体 | [G6 小鸭与体映射](../figures/15.1/source/README.md) |
| 15.2(a,b) | 逆采样与六面体修复、三次张量积 Bézier 体 | [小鸭网格与控制点](../figures/15.2/source/README.md) |
| 15.10 | 小猫的 16 个边界面片与轴对齐参数域 | [Kitten 的逐面对应](../figures/15.10/source/README.md) |
| 15.11 | 双柄花瓶的两个极值、四个鞍点与相邻横截面 | [调和函数与轮廓拼接](../figures/15.11/source/README.md) |
| 15.12 | 保留壶柄通孔的体素化与花纹映射 | [带柄茶壶的五个阶段](../figures/15.12/source/README.md) |
| 15.13(c,d) | 从背面观察小猫尾部孔洞与参数网格 | [Kitten 的等参数线](../figures/15.13/source/README.md) |
| 15.14(c,d) | 兔子的 34 面片参数域与映射像 | [Bunny 的等参数线](../figures/15.14/source/README.md) |
| 15.15 | 不同复杂度权重下的凸起环面 | [两条完整优化轨迹](../figures/15.15/source/README.md) |
| 15.18 | 三孔实体的分块、共享接口、体映射与样条 | [四个 T 形部件和十六个参数块](../figures/15.18/source/README.md) |

## 数据与署名

- 图 15.1 使用 Cherchi 与 Livesu 的 [VOLMAP](https://volmap.github.io/) 数据集 G6/duck2。[论文第 2 页](https://www.gianmarcocherchi.com/pdf/volmap.pdf#page=2) 说明了来源选择及再分发条件。原始四面体网格与边界条件保存在本图的 source 目录。内部映射由本章脚本求解。
- 图 15.10、15.13 和 15.14 使用 Marco Livesu、Nicholas Vining、Alla Sheffer、James Gregson、Riccardo Scateni 的 [PolyCut 研究结果](https://www.cs.ubc.ca/labs/imager/tr/2013/polycut/)，论文发表于 ACM TOG 2013，[DOI 10.1145/2508363.2508388](https://doi.org/10.1145/2508363.2508388)。[原始结果包](https://www.cs.ubc.ca/labs/imager/tr/2013/polycut/downloads/polycut_res.zip)中的网格与纹理集中保存在 polycut 目录，文件校验值见 originals.json。图 15.10 与 15.13 共用同一对 Kitten 网格。
- Kitten 模型署名 Frank ter Haar / AIM@SHAPE Shape Repository。Bunny 模型署名 [Stanford Computer Graphics Laboratory](https://graphics.stanford.edu/data/3Dscanrep/)。
- 本章按教材作者确认的公开范围收录这些实例。原始数据与作者算法结果保留各自的来源和使用条件。PolyCut 结果包未单列 SPDX 许可证，本项目不为第三方数据另行授予许可。

## 重建

转换使用 Python 3.11、NumPy 与 SciPy。保留本章的目录结构，进入各图目录后按对应说明运行。脚本输出供工作台使用的三角网格和默认工程。若有自定义相机或材质，请先在副本中重建。

图 15.13 与 15.14 展示作者提供的最终参数域和参数化结果，未重跑原论文的离散优化。正文中用于说明中间阶段的图像和 SVG 示意图保留在书稿内。

图 15.2、15.11、15.12、15.15、15.18 是配合本章正文制作的教学实例。图 15.2(a) 与 15.1 共用 VOLMAP 小鸭，其余几何由本章脚本构造。这五个工程没有使用论文截图或由截图推断的实验值。各自的说明列出了与原论文实验的区别。

### 重建新增的五个工程

在 WebUI/chapters/15 目录执行以下命令。可只传其中一个编号。先保留图 15.1 的 g6-duck2-volume-map.npz，或按该图说明生成它。

    python source/export_teaching.py 2 11 12 15 18

每个 source/ 下均有数值原件、build.py、validation.json、view.json、layers.json 和 scene.npz。scene.npz 使用右手 Z 向上坐标，以 p00_v 和 p00_f 等键存储展示用顶点与三角形索引。数值原件另行保留，线条、球标和剖切显示不改变求解数据。工作台每个工程最多五个物体，因此导出时将同色渲染层合并。layers.json 给出合并前各部分的顺序。

各视图的朝向已包含在摆放坐标中。导出时把整幅几何包围盒等比例缩放到高 3.8，沿 X、Y 居中，让最低点位于 Z = 0。模型位置按工作台约定记作 (x, z, −y)。默认相机沿 Y 轴正向观察，以正交投影保留教学图中的相对大小。使用工作台 satin 预设，参数保存在 satin.json。推荐印刷时将文字和数学标注单独以矢量形式叠加。
