# 失译之银

在银条两面刻下原词和译词，看看哪些意思遗失在了翻译之间。

失译之银是一款互动语言探索工具：结合知乎讨论分析翻译中丢失的意义，再将这些差异转化为魔法。用户可以翻看银条、核对出处、继续追问，也可以在银库中浏览和讨论已有作品。

体验地址：[失译之银](https://silver.icarusea.qzz.io)。本文对应当前代码；历史实验与验收结论保留在 verification/，不作为当前运行配置。

原著设定、知乎引用、刘看山素材、字体及开源组件来源见[来源说明](docs/sources.md)。

## 核心体验

- **刻银**：支持中文、粤语、英语、日语、意大利语与其他语言。前端按字符规则推测原语言，允许手动修改；单个拉丁词不能可靠区分英语和意大利语。
- **理解与核对**：展示魔法、可选的使用场景、丢失的意义及其引用摘录。没有引用的层显示“补充说明”，提示“来自大模型回答”。程序校验不能代替释义与证据的人工核查。
- **银库与讨论**：浏览银条、翻面查看译词、认可或质疑并补充理解；成色和裂纹随投票状态变化。
- **问问刘看山**：预设问题或自由追问，通过知乎直答流式回答；成功结果缓存，重复请求回放，Markdown 安全渲染。

页面不显示代价。旧记录中的 cost 仅作兼容保留，新生成流程不要求该字段。应用不自动向知乎发布内容；OAuth 尚未启用。

## 本地快速体验：不调用生成模型

需要 Node.js 22 和 npm。在本仓库目录执行：

```sh
npm ci
```

将 .env.example 复制为 .env，设置以下三项，凭据可留空：

```dotenv
STORE=file
DEMO_MODE=true
LIVE_MODE=false
```

构建并启动：

```sh
npm run build
npm start
```

打开 http://127.0.0.1:8787/ 。Express 在同一端口提供前端与 /api；/api/health 应返回 `{"ok":true}`。端口通过 PORT 配置。

内置 19 根银条：4 根演示银条（缘分 zh→en、traduttore it→zh、捱 yue→zh、居場所 ja→zh）和 15 根普通银条。可从银库直接进入，或输入相同词与语言对。演示模式未命中时提示选择已有银条，不发起检索或生成。

问答运行缓存不随仓库分发。因此，刚克隆的本地演示可浏览银条，但没有已缓存答案的追问会提示不可用，不会调用直答。线上已有问答缓存与本地克隆是两种不同的运行状态。

开发时运行 `npm run dev`，访问 http://127.0.0.1:5173/；Vite 将 /api 代理到后端。生产或演示/现场模式下，后端关闭独立检索入口，生产页面也不显示该入口。

## 现场生成配置

需要真实生成新词时，将 DEMO_MODE=false，并配置后端凭据。公开体验应开启 LIVE_MODE=true。所有变量见 [.env.example](.env.example)，密钥只保存在后端，不提交 Git。

当前项目采用以下配置方案；模型由环境变量选择，并非硬编码为 MiMo：

| 配置 | 当前方案 |
| --- | --- |
| 主模型 | LLM_PROVIDER=openai_compatible、LLM_MODEL=mimo-v2.6-pro |
| 主模型地址与鉴权 | LLM_BASE_URL=https://api.xiaomimimo.com/v1、LLM_AUTH_HEADER=api-key，密钥填入 LLM_API_KEY |
| 第一轮采样 | ROUND1_TEMPERATURE=0.5 |
| 第二轮采样 | ROUND2_TEMPERATURE=1.0、ROUND2_TOP_P=0.95 |
| 兼容模型备用 | 通过 FALLBACK_LLM_* 配置 DeepSeek deepseek-flash 及独立密钥，Bearer 鉴权 |
| 最终备用与追问 | FALLBACK_PROVIDER=zhida；使用 ZHIHU_ACCESS_SECRET，直答模型为 zhida-fast-1p5 |
| 检索 | RETRIEVER=zhihu；可选 ZHIHU_KB_ID，本地语料用于兜底 |

兼容模型使用 JSON object 输出；当前 MiMo/DeepSeek 调用关闭 thinking。第一轮生成译词、意义分析与回答，第二轮设计并筛选魔法候选，将选定使用场景保存到 usageScenario。第一轮 JSON 解析失败或缺必填字段允许一次格式重试；配置的备用模型按当前轮参与回退。兼容模型单次请求超时为 30 秒。直答不接收采样参数，请求体只包含 model、messages、stream。

POST /api/forge 优先按“词 + 原语言 + 目标语言”匹配内置银库，再检查运行数据。缓存未命中时才检索和生成；失败可回退同词同语言对的已有记录，不用其他词替代。阶段反馈依次为检索、分析、刻银。

知乎搜索收录回答和文章，保留类型、作者、标题、赞同数和链接。使用短关键词，每次 Count=10，凑够五条或达到三次搜索上限即停止；知识库按配置补充，本地语料兜底。页面 excerpt 最多 100 字，模型 context 最多约 400 字，以关键词位置截取。遇到 30001 停止后续知乎请求，并按当前流程使用可用缓存/本地资料或报告失败。

## 存储与限额

- STORE=file：当前部署方案，运行数据保存在 server/data/bars/、search-cache/、forge-cache/；问答缓存也在 forge-cache。必须保持单 Node 进程、单 Silver 容器。
- STORE=cloudbase：保留适配实现，需额外配置云端凭据并验收实际读写；不是当前体验站点的存储方案。
- STORE=browser：客户端银条和投票使用 localStorage，后端缓存仅在进程内，适合本地体验。

每日新刻银默认上限 300 次，新追问 80 次；现场模式设备频率分别为每分钟 6 次和 3 次。缓存命中不占业务额度，失败请求仍占预留额度。另有 IP 与并发保护，设备编号不是登录身份。详情见 [部署说明](docs/deploy.md)。

## 验证与目录

```sh
node --import tsx --test server/test/*.test.mjs
npm run build
```

测试使用本地数据和模拟上游，不代表真实外部接口当前可用。server/scripts/ 中的生成、对比和问答预热脚本可能产生费用，不属于常规安装或部署步骤，不应批量执行。

最近一次从全新克隆安装、构建和演示的结果见[干净检出验收](verification/clean-checkout.md)。

| 目录 | 内容 |
| --- | --- |
| client/src/ | React 页面、交互、样式与素材 |
| server/src/ | Express API、检索、两轮生成、问答、Store 与限额 |
| server/data/ | 内置银库、演示、归档和本地语料；运行子目录被 Git 忽略 |
| server/test/ | 自动化测试 |
| server/scripts/ | 实验、验证与数据整理脚本 |
| verification/ | 历史候选、比较报告、截图与验收材料；部分文件为测试输入 |
| docs/deploy.md | 通用 Docker + Caddy 部署与回滚说明 |

刘看山网页素材与独立 SVG 道具分层保存，可用 KANSHAN_PROPS=false 关闭道具。登录按钮复用 `client/src/assets/kanshan/idle.webp`，只等比缩放，不裁切、改色或添加滤镜。**刘看山为知乎官方赛事素材，仅限比赛期间使用。** 原始素材包不进入仓库。字体来源与许可见 [字体说明](client/src/assets/fonts/README.md)，OpenCC 字表来源与许可见 [字形匹配数据](server/data/opencc/README.md)。第三方素材与引用内容不应被视作项目自有素材或统一适用代码许可；公开分发范围须另行核对。
