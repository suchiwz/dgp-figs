# AI 协作者工作指南

目标是让教材作者能从原始三维数据复现插图，并在同一工作台比较各章的渲染效果。先读 [README](README.md) 了解交付流程。仓库内各模块都可以改，包括章节工程、公共渲染器、预设和发布脚本。改动范围由任务决定，提交时写明范围和目的。

## 先定位要改的内容

1. 运行 `git status --short` 和 `git submodule status`，保留已有工作。用图号查 [章节索引](WebUI/chapters/index.json)、对应章的 `chapter.json` 和 `figures/<图号>/project.json`。核对原始数据、教材图注与作者要求，确认物体顺序、尺度和机位。
2. 先判断影响范围。单图需求可在本图覆盖共享模型或参数。整章需求使用章配置。统一风格或能力升级可以直接改公共模块，同时检查其他章节。
3. 对渲染效果的修改，先保存同图号、同机位、同画幅的基线。验证时说明使用的是 WebGPU 实时模式、浏览器路径追踪、Mesh Viewer 还是本地 Cycles。

| 任务 | 从哪里开始 | 需要留意 |
| --- | --- | --- |
| 接收数据、增补图片 | [图 9.4](WebUI/chapters/9/figures/9.4)、[第十章](WebUI/chapters/10)、[第九章转换脚本](scripts/import_chapter9.py) | 原件放在本图或本章的 `source/`，转换结果放在同级 `models/`。保留来源、尺度、坐标约定、转换命令和图中顺序。 |
| 解析模型和配置 | [manifest.js](WebUI/studio/manifest.js)、[projects.js](WebUI/studio/projects.js) | 图号是持久标识。新增项目通过清单登记。`legacyOrder` 只服务于旧存档兼容。单图模型优先于章内同名模型。 |
| 修改风格 | [预设](WebUI/presets.json)、[tones.js](WebUI/studio/tones.js)、[lighting.js](WebUI/studio/lighting.js) | 检查内置配色、章级与图级覆盖顺序。只改一张图时，避免把它的参数写成全书默认值。 |
| 调整渲染 | [WebGPU](WebUI/studio/webgpu.js)、[WGSL](WebUI/studio/studio.wgsl)、[浏览器路径追踪](WebUI/studio/path-tracer.js)（[BVH](WebUI/studio/bvh.js)、[计算着色器](WebUI/studio/path-shader.js)）、[Mesh Viewer](WebUI/studio/native.js)、[WebGL](WebUI/studio/draw.js)、[Cycles](scripts/cycles.cjs) 和 [Blender 场景](scripts/studio/project.py) | 追踪相机、坐标变换、材质和灯光从面板到各内核的传递。WebGPU 实时预览和 Cycles 离线结果可能有差异。 |
| 修改工作台、保存或导入 | [editor.js](WebUI/studio/editor.js)、[catalog.js](WebUI/studio/catalog.js)、[profiles.js](WebUI/studio/profiles.js)、[pages.js](WebUI/studio/pages.js)、[workspace.mjs](scripts/workspace.mjs) | 保留按图号存档、单图撤销与冲突检测。批量操作应明确列出范围。调整数据结构时检查已有方案、旧工作区迁移和新建工程。 |
| 修改构建和部署 | [pages.mjs](scripts/pages.mjs)、[工作流](.github/workflows/pages.yml) | 检查嵌套资源、站点子路径和版本刷新。只发布登记的章节配置与模型，排除原件和本地记录。 |

## 数据与工程边界

- 原始实验结果是复现依据。保留原件，转换到新文件。记录轴变换、归一化、三角化、重采样等实际操作，尤其留意对比图中的相对大小、网格密度和拓扑。需要改变几何时说明理由及影响。缺少原件时如实说明。
- 在同一图片内用唯一的 `kind` 对应物体和模型。相同 `kind` 在不同图片中可以解析到不同文件。改图号、物体标识或物体顺序时，检查按图号或标识匹配的方案，以及本地存档对物体顺序的校验。
- 公共预设用于复用。日常编辑、更新模板、恢复本章备份均应保留范围外的工程。若需要改变共享默认值，在提交里列出使用者和预期变化。
- 本地 `projects/` 保存个人工作区，`.pages/site/` 是构建输出。要让团队看到默认值变化，修改受版本控制的章节配置、模型或公共源码。浏览器导出的方案 JSON 与 `project.json` 结构不同。
- [USTC-DGP](https://github.com/QingFang1208/USTC-DGP) 是 Git 子模块。若修改上游实现，确认引用的提交可由协作者和 CI 拉取，并在主仓库提交子模块指针和变更说明。

## 验证和交付

在仓库根目录执行。首次检出或子模块版本变化后运行 `git submodule update --init --recursive`。

```sh
node --test tests/book.test.mjs
node scripts/pages.mjs
node server.cjs
```

- **章节或模型改动**。通过 `http://127.0.0.1:3010/#9.4` 这样的图号链接打开目标图。检查模型数、顺序、网格、投影和原画幅导出。切到另一张图再返回，核对独立参数。已有本地存档会优先加载，可用静态预览核对发布默认值。
- **公共渲染或预设改动**。至少选受影响的不同章节做同机位检查。可用图 9.4 检查五模型对比、图 10.1 检查四档网格、图 10.8 检查展示台与投影。涉及 Cycles 时实际导出 PNG，记录实际设备和回退情况。没有测试的内核要注明。
- **存储或发布改动**。用临时工作区测试迁移和冲突。核对本章备份中的图号、Pages 刷新后恢复发布默认值、另存方案仍可手动应用。发布后检查对应的 [Actions 运行记录](https://github.com/suchiwz/dgp-figs/actions/workflows/pages.yml) 和目标图链接。
- **仅文档改动**。核对路径、链接、示例和命令是否与当前实现一致。按改动选择检查，在交付时区分已验证和未验证的内容。

提交前检查 `git diff --cached --stat` 和 `git diff --cached --check`，确认包含需要交付的原件、转换结果和配置，排除无关文件与个人存档。**每次提交必须说明改动范围和目的**，例如 `[第九章 · 图 9.4] 补齐谱截断输入数据，便于复现五档对比`。共享改动补充涉及的章节、渲染模式、验证结果及已知差异，参见 [提交示例](README.md#提交说明)。
