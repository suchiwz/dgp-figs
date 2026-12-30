# DGP Figures

第十章教材插图的本地 Web 工作台。使用 Node.js 22.12+，建议 Node.js 24。在仓库根目录执行以下命令。

```sh
git submodule update --init --recursive
node server.cjs
```

浏览器打开 http://127.0.0.1:3010/ 。Windows 也可以双击 Start.cmd。端口可通过 PORT 改写。服务仅监听本机，提供一个共享工作区，不提供用户账户。无需先启动其他两个端口。Express 随当前固定的上游子模块提供。

## 项目与预设

- [第十章项目定义](WebUI/chapters/10.json) 包含图 10.1、10.7、10.8 的模型顺序、机位、原图比例、独立参数与共享默认值。相同网格在不同项目里按 kind 关联，顺序可以不同。四档数据沿用本地教材工程。
- 预设库可以保存当前环境、所选材质或环境与各档 Bunny 材质。应用到全部项目会覆盖对应范围的参数。更新已有模板只同步仍与旧模板相同的字段，保留单独调整过的值。展示台保留独立材质。配色菜单另提供暖灰、亮金、香槟金、缎金。
- 统一验收使用原画幅的 WebGPU 预览。修改场景后自动回到待验收。可随时撤回通过。Cycles 仅在导出 PNG 时可选，设备和最大采样数在导出窗口配置。缩略图为降采样预览。
- 编辑记录自动写入 [projects](projects) 下的 workspace.json。首次使用从章节定义生成。备份或迁移时复制该文件，复制前关闭服务。浏览器只保存上次选择的项目、内核和设备。多窗口同时修改会拒绝过期版本写入，发生冲突请先记录当前改动再刷新。

## 渲染

- [USTC-DGP](https://github.com/QingFang1208/USTC-DGP) 作为固定版本的 Git 子模块放入 vendor/USTC-DGP，保留上游 MIT 许可证。通过 /ui 和 /core 直接引用上游模块，不修改子模块源码。
- [Mesh Viewer 适配器](WebUI/bunny/native.js) 使用 MeshViewerPanel 的 bindMesh 和 renderFrame，按同一相机和模型变换查看点、线、面。使用原生 WebGL 着色。当前输入为教材网格，不运行 C++ 计算图或节点画布。
- WebGPU 模式使用本地 WGSL 和项目材质、三灯、环境光、接触阴影。依赖支持 WebGPU 的浏览器及显卡。未启用 WebGPU 时显示原生 Mesh Viewer，并用基础 WebGL 生成缩略图。
- PNG 可按原图比例或视窗比例导出。Cycles 为可选组件，默认使用 Windows 上的 Blender 5.1，可用 BLENDER_PATH 指定其他路径。当前 GPU 设备筛选针对 RTX 3080，不可用时回退 CPU。透明底可选择保留投影。
- 执行 node --test tests/book.test.mjs 验证预设继承、单图覆盖、验收标识与项目独立性。
