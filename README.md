# DGP Figures

[打开 DGP 教材图片](https://suchiwz.github.io/dgp-figs/) · 第九章图 9.1–9.5 及第十章图 10.1、10.7、10.8

## 网页版

- 实时视窗和「导出 PNG → WebGPU 离线出图」都使用访问者的 GPU。网页向浏览器请求高性能适配器，具体显卡由浏览器和系统分配。建议使用支持 WebGPU 且开启硬件加速的浏览器。WebGPU 不可用时可使用 Mesh Viewer 和 WebGL 快照。
- 导出时冻结当前场景，在独立画布累积 48、96、128 或 256 次采样。可选画幅、长边和透明背景。导出期间可以继续编辑，也可以取消。网页采用 WebGPU 多采样渲染，Blender Cycles 路径追踪需要下方的本地服务。
- 页面自动将当前项目和方案库写入此浏览器的站点数据。清除站点数据会删除这些设置。修改不会提交到 GitHub，也不会自动同步到其他设备。

在「方案管理」中点击「恢复第十章发布版」可载入图 10.1、10.7、10.8 的白底缎金与投影、默认机位和布局。按钮随当前章节变化，只重置本章，保留个人方案库。可逐图撤销，刷新前如需保留自定义参数，建议先另存方案。

## 导入和导出

在右下角打开「方案管理」，从「当前设置」选择范围。点击「另存方案」保存命名版本，或用「导出 JSON」下载文件。导入文件或粘贴 JSON 后须校验并选择应用范围。导入后也可另存。网页版和本地版共用文件格式。

- 「整套渲染方案」包含各物体材质和网格、灯光、环境、机位、成像、导出参数与布局。批量应用优先匹配同类模型，跨章复用主体材质，保留各图的物体布局，取消「包含相机机位」可保留各图原有构图。将方案单独应用回来源图时也恢复位置、变换和可见性。
- 「全部项目备份」记录每张图各自的当前渲染参数和布局，按图号分别还原。备份不包含未应用的方案库、切换配色的缓存、验收记录、历史操作或网格文件。重要的自定义模板请单独导出。
- 可单独传输材质、灯光与环境、相机、成像与导出。单材质批量应用会保留展示台。材质、灯光、成像支持只提供部分字段。配置文件上限 512 KB，格式和取值范围见 [profiles.js](WebUI/bunny/profiles.js)。

例如，粘贴以下内容后点击「读取并校验」可单独改变粗糙度和清漆强度。

```json
{
  "format": "dgp-figs",
  "version": 1,
  "scope": "surface",
  "name": "柔光陶瓷",
  "data": { "rough": 0.24, "coat": 0.32 }
}
```

## 本地服务

使用 Node.js 22.12+，建议 Node.js 24。在仓库根目录执行以下命令。

```sh
git submodule update --init --recursive
node server.cjs
```

浏览器打开 http://127.0.0.1:3010/ 。Windows 也可以双击 Start.cmd。端口可通过 PORT 改写。服务仅监听本机，提供一个共享工作区，不提供用户账户。无需先启动其他两个端口。Express 随当前固定的上游子模块提供。

## 第九章 · 曲面去噪与光滑

项目地址以图号为锚点。以下顺序依据教材 PDF 的插图及图注，数据来自提供的实验网格。每组沿用原始三角形索引和统一比例，保留不同处理强度引起的收缩。

| 图号 | 项目 | 从左到右 |
| --- | --- | --- |
| [9.1](https://suchiwz.github.io/dgp-figs/#9.1) | 光滑强度对比 | 带噪、轻度、中度、过度光滑 |
| [9.2](https://suchiwz.github.io/dgp-figs/#9.2) | Laplacian 光滑 | 带噪、等权、余切权重 |
| [9.3](https://suchiwz.github.io/dgp-figs/#9.3) | 阶梯双边滤波 | 带噪、双边滤波 |
| [9.4](https://suchiwz.github.io/dgp-figs/#9.4) | Laplacian 谱截断 | 带噪、K = 5、20、100、500 |
| [9.5](https://suchiwz.github.io/dgp-figs/#9.5) | L₀ 边响应稀疏化 | 带噪、优化结果 |

第九章画面只包含网格模型及地面投影，文字与箭头交给教材排版。透明 PNG 可选择保留地面投影。切换到暖灰陶瓷可对照教材色调。总图题和正文由教材排版保留。旧版三个项目的备份只会还原第十章。

[第九章项目定义](WebUI/chapters/9.json) 和 [模型数据](WebUI/chapters/meshes/9.json) 已随项目提供。只有重新生成数据时才需要 Python、NumPy 和原始数据包。运行 `python scripts/import_chapter9.py chapter4_render_mesh_data.zip` 读取各组 NPZ，不执行压缩包内的脚本。

## 项目与预设

- [第十章项目定义](WebUI/chapters/10.json) 包含图 10.1、10.7、10.8 的模型顺序、机位、原图比例、独立参数与共享默认值。相同网格在不同项目里按 kind 关联，顺序可以不同。四档数据沿用本地教材工程。
- 预设库可以保存当前环境、所选材质或环境与各档 Bunny 材质。应用到全部项目会覆盖对应范围的参数。更新已有模板只同步仍与旧模板相同的字段，保留单独调整过的值。展示台保留独立材质。默认使用白底缎金，配色菜单还可切换到暖灰陶瓷、亮金和香槟金。旧工作区首次打开时会切换仍沿用暖瓷默认材质和灯光的图片，保留独立机位和网格样式。
- 统一验收使用原画幅的 WebGPU 预览。修改场景后自动回到待验收。可随时撤回通过。Cycles 仅在导出 PNG 时可选，设备和最大采样数在导出窗口配置。缩略图为降采样预览。
- 本地版编辑记录自动写入 [projects](projects) 下的 workspace.json。首次使用从章节定义生成。备份或迁移时复制该文件，复制前关闭服务。浏览器保存上次选择的项目、内核、设备以及主题和折叠偏好。多窗口同时修改会拒绝过期版本写入，发生冲突请先记录当前改动再刷新。

## 渲染

- [USTC-DGP](https://github.com/QingFang1208/USTC-DGP) 作为固定版本的 Git 子模块放入 vendor/USTC-DGP，保留上游 MIT 许可证。通过 /ui 和 /core 直接引用上游模块，不修改子模块源码。
- [Mesh Viewer 适配器](WebUI/bunny/native.js) 使用 MeshViewerPanel 的 bindMesh 和 renderFrame，按同一相机和模型变换查看点、线、面。使用原生 WebGL 着色。当前输入为教材网格，不运行 C++ 计算图或节点画布。
- WebGPU 模式使用本地 WGSL 和项目材质、三灯、环境光、接触阴影。依赖支持 WebGPU 的浏览器及显卡。未启用 WebGPU 时显示原生 Mesh Viewer，并用基础 WebGL 生成缩略图。
- PNG 可按原图比例或视窗比例导出。Cycles 为可选组件，默认使用 Windows 上的 Blender 5.1，可用 BLENDER_PATH 指定其他路径。当前 GPU 设备筛选针对 RTX 3080，不可用时回退 CPU。透明底可选择保留投影。
- 执行 node --test tests/book.test.mjs 验证预设继承、单图覆盖、验收标识与项目独立性。

## 摄影棚与视窗

- 材质页可直接选暖瓷、石膏、黄铜和铝合金。快速材质只改变选中物体的表面，保留几何、网格线和变换。颜色支持 HEX 输入。
- 灯光页提供三盏可单独开关的灯。右下角的光球控制当前灯，拖动或方向键调整，Shift 微调，双击恢复方向。色温通过黑体近似转换成 RGB。两块反光板共用增益、旋转和聚光指数，使用环境光产生反射。增益为零时关闭，WebGPU 用反射方向近似，Cycles 通过光泽射线采样。
- 相机页透视模式按传感器高度 24 mm 换算焦距。F 聚焦所选物体，G 开关三分线，空格切换专注视窗，Esc 退出。Ctrl Z 撤销当前图的场景操作，Ctrl Shift Z 或 Ctrl Y 重做。历史仅在本次页面会话内保留，每图最多 50 步。批量更新共享模板后，单图撤销不回滚模板库。
- 成像页提供视窗亮度直方图，包含背景及当前诊断通道。世界法线、基础色、粗糙度和三分线只用于检查。色调、接触阴影和环境遮蔽作用于 WebGPU 渲染图及 WebGPU PNG。Cycles 使用自身的路径追踪和色彩处理，主题切换不改变导出。
- 快速、均衡、精细分别以 12、32、80 次采样和 0.75、1、1.25 倍倍率预览。拖动时先画固定首帧，停止后累积。WebGPU PNG 至少 48 次采样，导出尺寸由导出窗口控制。

## 发布 GitHub Pages

仓库使用 gh-pages 分支根目录发布。main 保存源码，推送 main 不会自动重新构建站点。初始化子模块后，首次发布到现有分支前，在空的构建目录克隆发布分支。

```sh
git clone --single-branch -b gh-pages https://github.com/suchiwz/dgp-figs.git .pages/dgp-figs
```

后续发布在源码根目录执行以下步骤。提交前检查文件清单，移除已弃用的静态文件。构建只复制前端、章节默认值、教材网格及上游查看器依赖，不复制 projects 工作区。

```sh
git -C .pages/dgp-figs pull --ff-only
node --test tests/book.test.mjs
node scripts/pages.mjs
git -C .pages/dgp-figs status --short
git -C .pages/dgp-figs add --all
git -C .pages/dgp-figs commit -m "Publish DGP Figures"
git -C .pages/dgp-figs push origin HEAD:gh-pages
```
