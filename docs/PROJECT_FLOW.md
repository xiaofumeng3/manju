# Toonflow 项目流程与实现说明

## 1. 项目目标

Toonflow 用于把小说或文本内容逐步转换为剧本、资产、分镜图片、视频片段，并在视频工作台中完成组合与输出。

## 2. 完整业务流程

```text
创建项目
  ↓
导入小说/章节
  ↓
剧本 Agent：故事骨架 → 改编策略 → 分集剧本
  ↓
生产 Agent：资产 → 导演计划 → 分镜表 → 分镜面板
  ↓
分镜持久化 → 分镜图片 → 视频提示词
  ↓
调用视频模型 → 视频工作台 → 输出
```

## 3. 启动与基础架构

后端入口为 `src/app.ts`。启动时会创建 Express 服务和 Socket.IO，注册 `/api/...` 路由，提供前端、OSS、技能与资产静态文件，并启用 JWT 登录验证。默认服务端口为 `10588`。

开发环境下，`src/core.ts` 扫描 `src/routes` 并自动生成 `src/router.ts`，因此新增路由文件后不需要手工维护完整路由表。系统支持普通 Node 服务、Electron 桌面应用和打包后的本地一体化应用。

## 4. 项目与模型配置

每个项目在 `o_project` 中保存项目名称、类型、简介、画面比例、艺术风格、导演手册、图片模型、视频模型、图片质量和视频模式。

文本模型通过 Agent 部署配置选择：

```text
scriptAgent:decisionAgent
scriptAgent:storySkeletonAgent
scriptAgent:adaptationStrategyAgent
scriptAgent:scriptAgent

productionAgent:decisionAgent
productionAgent:deriveAssetsAgent
productionAgent:generateAssetsAgent
productionAgent:directorPlanAgent
productionAgent:storyboardGenAgent
productionAgent:storyboardPanelAgent
productionAgent:storyboardTableAgent
```

同一个生产流程的不同阶段可以使用不同文本模型。

## 5. 剧本 Agent

剧本 Agent 入口为 `src/agents/scriptAgent/index.ts`。

用户发送指令后，决策 Agent 读取项目信息、小说章节、艺术风格、历史对话和记忆，然后选择专业子 Agent：

1. `storySkeletonAgent`：生成故事骨架。
2. `adaptationStrategyAgent`：决定章节拆分、情节取舍、人物关系和单集目标。
3. `scriptAgent`：生成包含场景、人物、动作、台词、情绪、音效和节奏的正式剧本。

故事骨架使用类似下面的结构写入工作区：

```xml
<storySkeleton>故事骨架内容</storySkeleton>
```

## 6. 生产 Agent

生产 Agent 入口为 `src/agents/productionAgent/index.ts`，Socket 入口为 `src/socket/routes/productionAgent.ts`。

一次对话包含 `projectId`、`scriptId`、`isolationKey`、用户消息、思考等级、Agent 记忆以及项目图片/视频模型信息。

生产决策 Agent 负责判断阶段、检查工作区、调用子 Agent、验证结果和决定下一步。主要子阶段包括：

- 衍生资产提取。
- 资产图片提示词与图片生成。
- 导演计划。
- 分镜表。
- 分镜面板。
- 分镜图片生成。
- 执行监督。

资产主要写入 `o_assets`、`o_image` 和 `o_scriptAssets`。图片生成调用链为：

```text
生产 Agent
→ 图片生成 API
→ u.Ai.Image
→ 供应商 imageRequest
→ 返回 Base64/URL
→ 保存到 OSS
→ 更新 o_image
```

## 7. 分镜生成与持久化

分镜阶段包含三类数据。

### 7.1 分镜表

分镜表是给人阅读的导演方案，通常包含序号、场景、时长、景别、运镜、动作、台词和音效。它不是后续 API 使用的数据库主键对象。

### 7.2 临时分镜面板

Agent 先生成没有数据库 ID 的 XML 分镜：

```xml
<storyboardItem
  videoDesc="..."
  prompt="..."
  track="场1"
  duration="4"
  associateAssetsIds="[1,4,5]"
  shouldGenerateImage="true"
/>
```

### 7.3 正式分镜

前端收到 `addStoryboard` Socket 事件后调用：

```text
POST /api/production/storyboard/batchAddStoryboardInfo
```

`src/routes/production/storyboard/batchAddStoryboardInfo.ts` 会：

1. 写入 `o_storyboard`。
2. 获得真实 `id`。
3. 写入 `o_assets2Storyboard`。
4. 创建或复用 `o_videoTrack`。
5. 返回 `id` 和 `trackId`。
6. 将真实 ID 回填到 Agent 工作区。

```text
临时分镜 {id: undefined}
        ↓ 写入数据库
正式分镜 {id: 23, trackId: 178...}
```

`src/agents/productionAgent/tools.ts` 中的分镜写入工具必须等待 Socket 和持久化回调完成，不能在 ID 产生前继续后续任务。

## 8. 分镜图片生成

分镜图片接口为 `src/routes/production/storyboard/batchGenerateImage.ts`。

执行过程：

1. 接收真实 `storyboardIds`。
2. 查询 `o_storyboard` 正式分镜。
3. 查询每条分镜关联的资产。
4. 将资产图片读取成 Base64。
5. 调用项目配置的图片模型。
6. 将结果保存到 OSS。
7. 更新分镜生成状态。

图片请求结构：

```ts
{
  prompt,
  referenceList,
  size,
  aspectRatio
}
```

默认保存路径：

```text
/{projectId}/assets/{scriptId}/{uuid}.jpg
```

状态变化：

```text
未生成 → 生成中 → 已完成 / 生成失败
```

## 9. 视频提示词

系统根据项目的视频模型和模式生成对应格式的提示词，支持纯文本、单图、首尾帧、多图片以及图片/视频/音频多参考。

提示词 Agent 会读取分镜 `videoDesc`、分镜图片、资产、视频模型、模型模式、项目视觉风格和导演手册。H3 专用规则位于 `data/modelPrompt/video/h3ComfyuiVideoMode.md`。

## 10. 视频生成

视频接口为 `src/routes/production/workbench/generateVideo.ts`，请求包含：

```ts
{
  projectId,
  scriptId,
  prompt,
  model,
  mode,
  resolution,
  duration,
  audio,
  trackId,
  uploadData
}
```

后端会查找资产图或分镜图，将素材转为 Base64，在 `o_video` 创建“生成中”记录，然后后台调用 `u.Ai.Video(model).run(...)`。生成结果保存到：

```text
/{projectId}/video/{uuid}.mp4
```

状态变化：

```text
生成中 → 生成成功 / 生成失败
```

## 11. 统一模型供应商机制

模型统一入口为 `src/utils/ai.ts`：

```text
Ai.Text
Ai.Image
Ai.Video
Ai.Audio
```

模型标识格式为 `供应商ID:模型名`，例如：

```text
bailian:qwen3.7-plus
flux2Klein:flux2-klein-4b-local
comfyui:h3-local-video
```

执行时系统会：

1. 从数据库读取供应商配置。
2. 从 `data/vendor/*.ts` 读取供应商脚本。
3. 使用 Sucrase 转换 TypeScript。
4. 在 VM 沙盒中运行。
5. 注入 API Key、Base URL 和公共工具。
6. 调用 `textRequest`、`imageRequest`、`videoRequest` 或 `ttsRequest`。

当前相关适配包括：

- `data/vendor/bailian.ts`：阿里百炼文本模型。
- `data/vendor/qwen14b.ts`：本地 Qwen 14B。
- `data/vendor/flux2Klein.ts`：本地 Flux2 文生图。
- `data/vendor/comfyui.ts`：本地 ComfyUI H3 视频。

## 12. 数据存储

| 数据 | 表 |
|---|---|
| 项目 | `o_project` |
| 小说章节 | `o_novel` |
| 剧本 | `o_script` |
| 资产 | `o_assets` |
| 资产图片 | `o_image` |
| 分镜 | `o_storyboard` |
| 分镜资产关系 | `o_assets2Storyboard` |
| 视频轨道 | `o_videoTrack` |
| 视频 | `o_video` |
| Agent 工作区 | `o_agentWorkData` |
| Agent 配置 | `o_agentDeploy` |
| 供应商配置 | `o_vendorConfig` |
| 系统设置 | `o_setting` |

图片和视频本体写入 OSS 文件目录，数据库保存路径、关联关系和生成状态。

## 13. Agent、HTTP 与 Socket 的职责

- **HTTP API**：查询项目、写数据库、启动生成任务、查询任务状态。
- **Socket.IO**：Agent 流式对话、思考过程、工作区同步、生成通知和停止任务。
- **Agent**：理解目标、选择阶段、编写提示词、调用工具和检查结果。
- **供应商适配器**：将统一模型请求转换为具体平台或本地服务协议。

```text
Agent 决定做什么
HTTP API 保证数据正确
Socket 负责实时同步
供应商适配器负责调用模型
```

## 14. 完整视频生成调用链

```text
用户指令
→ Production Decision Agent
→ 获取剧本和资产
→ Director Plan Agent
→ Storyboard Table Agent
→ Storyboard Panel Agent
→ add_flowData_storyboard
→ 前端 addStoryboard Socket
→ batchAddStoryboardInfo
→ o_storyboard 获得真实 ID
→ generate_storyboard
→ batchGenerateImage
→ 图片供应商
→ 保存分镜图
→ 视频提示词 Agent
→ workbench/generateVideo
→ 视频供应商 / ComfyUI H3
→ 保存 MP4
→ 工作台轮询并显示结果
```

任何阶段失败，后续阶段都不应继续。尤其是临时分镜转正式分镜时，必须先取得真实数据库 ID。

## 15. 关键代码索引

| 模块 | 文件 |
|---|---|
| 服务入口 | `src/app.ts` |
| 自动路由 | `src/core.ts` |
| 模型统一入口 | `src/utils/ai.ts` |
| VM 供应商沙盒 | `src/utils/vm.ts` |
| 剧本 Agent | `src/agents/scriptAgent/index.ts` |
| 生产 Agent | `src/agents/productionAgent/index.ts` |
| 生产 Agent 工具 | `src/agents/productionAgent/tools.ts` |
| 生产 Agent Socket | `src/socket/routes/productionAgent.ts` |
| 分镜持久化 | `src/routes/production/storyboard/batchAddStoryboardInfo.ts` |
| 分镜图片生成 | `src/routes/production/storyboard/batchGenerateImage.ts` |
| 视频生成 | `src/routes/production/workbench/generateVideo.ts` |
| 工作区读取 | `src/routes/production/getFlowData.ts` |
| 工作区保存 | `src/routes/production/saveFlowData.ts` |
