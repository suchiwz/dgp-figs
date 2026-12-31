# 本地编辑记录

每张图独立保存在 `<章号>/<图号>/scene.json`，包含相机、材质、灯光、布局和验收记录。命名方案和预设保存在 `library.json`。修改一张图不会增加其他图的版本号。

服务从旧版 `workspace.json` 补齐尚未迁移的记录，保留旧文件且不会向其中回写。备份时请停止服务并复制本目录。这里的 JSON 由 Git 忽略，也不进入 Pages 发布包。发布配置请修改 [WebUI/chapters](../WebUI/chapters)。
