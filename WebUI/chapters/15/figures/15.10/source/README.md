# 图 15.10　Kitten 的边界面片与 Polycube 域

使用 Livesu 等人的 [PolyCut 结果](https://www.cs.ubc.ca/labs/imager/tr/2013/polycut/)。原始曲面 kitten_param.obj 与对应的参数域 kitten_poly.obj 同存于[本章共享目录](../../../source/polycut/)，与图 15.13 共用。作者、模型来源和使用说明见[本章数据说明](../../../source/README.md)。

左为参数化曲面，右为轴对齐的 Polycube 域。两者各有 29399 个顶点、58798 张三角面。面索引逐面循环一致。以域中各面的主法向轴分类，再将颜色沿对应关系传回曲面。共有 16 个连通面片，保留尾部孔洞。三个颜色组分别展示两侧模型的对应面。

源坐标为 Y 轴向上。两份数据的原始坐标单位不同，显示高度均为 2.4，分别等比例缩放。渲染模型按工作台约定转换为 Z 轴向上。transforms.json 记录各组的坐标变换，correspondence.npz 保存面片标记与索引，validation.json 记录对应关系和拓扑验证结果。

在图 15.10 目录执行以下命令。转换需要 Python 3.11、NumPy 和 SciPy，读取原始网格和本图的 render-preset.json，写入 models 和 project.json。

    python source/convert.py
