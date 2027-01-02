# 图 15.13　Kitten 的 Polycube 域与参数化网格

对应 Livesu 等人 [PolyCut](https://www.cs.ubc.ca/labs/imager/tr/2013/polycut/) 论文图 2 的末两步。展示 (c) 多立方体参数域与 (d) 参数化曲面。两者使用作者发布的最终结果。原始结果包缺少 (a)、(b) 对应的优化中间状态，因此这两个阶段只在教材中展示。

原件与材质位于[本章共享目录](../../../source/polycut/)。左侧采用 kitten_poly.obj，右侧采用 kitten_param.obj。数据来源和使用说明见[本章数据说明](../../../source/README.md)。两份 OBJ 使用对应的 29399 个顶点与 58798 张三角面，包含 16 个连通面片。

## 可视化方法

原始模型以 Y 轴为上。两个模型的原始单位不同，分别等比例缩放到高度 2.4，绕相同的轴旋转。使用背面斜视角，便于观察尾部孔洞和对应的网格。 变换记录在 transforms.json 中。

左侧采用缎金材质。右侧按参数域面法向的主轴着色，并在每个三角形内对作者提供的逐角 UV 坐标做重心插值。取整数等值线及真实面片边界，生成细带状覆盖层。线宽 0.0015，法向偏移 0.00025。模型表面未重新优化或体素化。

## 复现

需要 Python 3.11、NumPy 和 SciPy。在图 15.13 目录执行以下命令。第一条检查配对关系和拓扑，第二条重建渲染网格、工程与验证记录。

    python source/check_stages.py
    python source/build_final_stages.py
