# Feimao H3 Long Video（肥猫二次开发版）

> **这是二次开发版本，不是原项目。**
>
> 本仓库基于 [Zzz1phyrf/ComfyUI-H3-LongVideo](https://github.com/Zzz1phyrf/ComfyUI-H3-LongVideo) 二次开发。上游是像素幻想 Lab 的 MiniMax H3 长视频分段插件，分段审核、预览、单段重做、合并和错误日志都来自原项目。肥猫（taofuli8）在这个基础上做了本地化改造。请把它当作派生作品使用，不要把它当成上游的官方版本，也不能用它代替上游仓库。本版本不再提供 RunningHub 云端执行入口。

MiniMax H3 Ref2VA 长音频分段生成插件的本地化二次开发。保留上游的分段审核、预览、单段重做与合并，节点、路由、存储键、前端样式和示例工作流改成肥猫自己的体系。

## 这个版本改了什么

- **纯本地**：节点上的 RunningHub 按钮、配置弹窗和后端下拉选项全部移除；`backend` 只保留“本地”。
- **自己的命名空间**：节点类型改为 `FMH3LV*`，路由改为 `/fmh3lv`、`/fmh3talk`，前端 class 改为 `fmh3lv-*`，存储键改为 `fmh3lv_project`。
- **工作流改名**：只保留两份示例，分别是 `MiniMaxH3MV数字人工作流 By 肥猫AIGC.json` 与 `MiniMaxH3口播数字人工作流 By 肥猫AIGC.json`。
- **提示词直连**：MV 工作流不再经过手动扩写节点，统一节点的 `segment_prompt` 直接接到 H3 生成节点的 `prompt`。
- **导演台式 @ 图片**：完整提示词框支持浮动 `@` 菜单，把参考图按 `<Picture N>` 插入；素材区也支持 `@图N`。
- **复制给 AI 扩写**：辅助区一键复制结构化扩写指令，可拿去外部 AI 生成专业提示词再粘回来。
- **分辨率内置**：MV 与口播主节点都直接提供“宽高比 / 百万像素 / 倍数”，按同一算法算出宽高并输出给生成节点；两份工作流都不再需要独立的 `ResolutionSelector`。
- **子图布局**：参照 `pika-h3-图生视频`，生成链路整体折叠进一个子图（“H3 …· 生成核心”），顶层只留音频 / 图片上传、主节点和 SaveVideo；主节点的输出通过子图输入端口（人声 / 参考图 / 本段提示词 / 宽高 / 帧率等）接入。需要改模型、LoRA、采样器时，双击子图进入即可。
- **布局调整**：完整提示词置顶，参考图在提示词上方，“本段怎么拍 / 画面预设 / 复制给 AI”收进折叠辅助区。

## 安装

1. 在 `ComfyUI/custom_nodes` 下克隆本仓库：

   ```bash
   git clone https://github.com/taofuli8/feimao-h3-longvideo.git
   ```

   目录名请保持为 `feimao-h3-longvideo`，前端资源路径按这个名字加载。

2. 用 ComfyUI 的 Python 环境安装 `requirements.txt`，并准备好 `ffmpeg`、`ffprobe`。
3. 按示例工作流安装外部依赖节点（MV 会用到 SelfLift-Avatar、KJNodes、MiniMax H3 相关节点；口播使用 ComfyUI 原生 H3 与标准 K 条件链）。
4. 重启 ComfyUI，硬刷新浏览器（Ctrl+F5），导入 `examples` 里需要的一份工作流。

更新插件：在插件目录执行 `git pull`，重启 ComfyUI 并硬刷新页面。已有工作流、`output` 中的项目和本机配置不会被删除。

## 示例工作流

- [MV 工作流](examples/MiniMaxH3MV数字人工作流%20By%20肥猫AIGC.json)：完整提示词直连、多参考图、逐段画面预设。
- [口播工作流](examples/MiniMaxH3口播数字人工作流%20By%20肥猫AIGC.json)：单张人物参考图、内置分辨率、首尾锚定。

两份工作流里的 FMH3LV 节点 `aux_id` 指向 `taofuli8/feimao-h3-longvideo`，与从本仓库安装的目录保持一致，避免 ComfyUI Manager 误报“缺失节点包”。

## 基本用法

1. 上传完整音频；口播再提供一张人物连场景的参考图。
2. 在控制节点里准备并审核分段，试听切点后保存确认。
3. MV 可逐段编辑完整提示词、画面预设和参考图；口播各段共用原参考图。
4. 点击“开始 / 继续生成”，完成后自动合并成片。
5. 只需重做某一段时，先加入重做，再执行生成；旧成功片段保留。

口播最终按 24fps、分段实际保留长度和完整原声合成。MV 单段最长 15 秒，具体上限以项目设置为准。口播细节见 [README_TALKING.md](README_TALKING.md)，问题反馈模板见 [FRIEND_TESTING.md](FRIEND_TESTING.md)。

## 提示词怎么配合

- **完整提示词**：最终送给 H3 的文本。MV 里它来自统一节点的 `segment_prompt`，直接接到生成节点。
- **@ 图片**：在完整提示词框输入 `@`，用浮动菜单选图，会插入 `<Picture N>`；素材区的 `@图N` 会在内部转换成官方模型标签。
- **本段怎么拍 / 画面预设 / 复制给 AI**：这些是写提示词时的辅助材料，不直接覆盖完整提示词。“复制给 AI 扩写”会把它们整理成一段指令，方便拿去外部 AI 生成专业提示词后粘贴回完整提示词框。
- **无需扩写节点**：MV 工作流没有手动扩写节点；想要 AI 扩写就用“复制给 AI 扩写”按钮，想要自己写就直接写完整提示词。

## 输出与日志

输出仍在 ComfyUI 的 `output/H3LongVideo/` 下：

- `MV/projects`、`MV/final_videos`、`MV/logs`
- `口播/projects`、`口播/final_videos`、`口播/logs`（口播本地记录位于 `_local_tasks`）

节点上的“下载错误日志”会导出 `H3LongVideo-errors.log`，汇总错误阶段、项目、分段、任务、出错节点和运行环境。密钥、令牌和 URL 已脱敏，不会打包素材或执行图。

## 已知边界

- 上游代码中的 RunningHub 适配器与密钥模块仍保留在源码里，仅为兼容旧项目记录；界面入口已移除，`backend` 只允许“本地”，不提供云端生成功能。
- 内部文件名沿用上游结构（例如 `web/h3lv.js`），用户可见的节点名、路由、样式类和工作流已经改成肥猫体系。
- 上游仓库未附带 LICENSE 文件。本仓库在发布前请自行确认授权与许可证选择，仓库内含 `ATTRIBUTION.md` 说明来源与改动范围。
- 示例模型名只是参考，必须换成自己环境实际存在的权重、LoRA、CLIP 与 VAE。

## 来源与致谢

再次说明：本仓库是二次开发，来源见文首。原始分段控制、预览、合并与错误日志机制来自 [Zzz1phyrf/ComfyUI-H3-LongVideo](https://github.com/Zzz1phyrf/ComfyUI-H3-LongVideo)；本地化、工作流整理与提示词交互改动见 `CHANGELOG.md` 顶部的肥猫二次开发记录，来源与改动范围另见 [ATTRIBUTION.md](ATTRIBUTION.md)。
