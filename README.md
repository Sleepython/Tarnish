# 失译之银 · Tarnish

在银条两面刻下原词和译词，看看哪些意思遗失在了翻译之间。

**[在线 Demo](https://silver.icarusea.qzz.io)** · 结合知乎讨论分析翻译中的意义差异，再把丢失的意义转化为一项魔法的互动语言探索工具。

本仓库是保留主要开发提交历史的公开整理副本。实验数据、比赛限定素材和个人路径已从副本历史移除，因此提交号与私有开发仓库不同；完整开发记录保存在私有仓库。公开代码供阅读与评审，**未添加项目整体开源许可证**；第三方组件、数据和字体各按自身许可处理。

## 体验

- 刻银：输入词语和语言对，翻转银条、阅读丢失的意义与魔法。
- 核对：每层显示“知乎 / 词典 / 大模型”依据标签；“词典”为前向兼容展示，本版本未接入离线词典生成流程。引用可展开查看短摘录与原文链接。
- 银库：按原词和原语言分组，搜索原词或译词，筛选语言、裂纹，按时间或投票排序；详情可切换同词译法。
- 讨论与分享：认可或质疑，追问“问问刘看山”，在浏览器生成分享卡片。无需登录也能体验主流程。
- 知乎登录：可选 OAuth 昵称头像展示、账号一票；默认关闭。匿名投票使用设备标识。

本地公开版不显示刘看山人物。以下截图由公开副本和透明占位素材重新生成，不含比赛限定素材。

![刻银台](docs/images/home.png)

![银库](docs/images/vault.png)

![银条详情](docs/images/detail.png)

## 本地运行：先用内置银条体验

需要 Node.js 22 与 npm。在仓库根目录执行：

```sh
npm install
cp .env.example .env
```

Windows PowerShell 可用 `Copy-Item .env.example .env`。在本地 `.env` 设置以下非敏感项，密钥留空：

```dotenv
STORE=file
DEMO_MODE=true
LIVE_MODE=false
ZHIHU_OAUTH_ENABLED=false
KANSHAN_PROPS=false
PORT=8787
```

```sh
npm run build
npm start
```

打开 http://127.0.0.1:8787/ 。Express 同端口托管页面与 `/api`，健康检查 `/api/health`。开发模式可运行 `npm run dev`，页面端口为 5173；OAuth 联调使用构建后的单端口地址。

内置 19 根银条，其中四根演示词为：缘分（zh→en）、traduttore（it→zh）、捱（yue→zh）、居場所（ja→zh）。同词同语言对命中种子时直接返回；`DEMO_MODE=true` 下未命中不触发生成。线上还包含运行中新增的银条，数量不等于公开版种子数。

问答运行缓存不随仓库分发。无密钥演示可以浏览、投票、导出分享卡片，但没有缓存答案的追问会提示不可用，不会自动调用直答。`vault-archive.json` 是空数组占位，旧归档 ID 会返回 404，当前银条不受影响。

## 技术架构

```text
React + TypeScript + Vite
          │ 同源 /api；刻银及追问 SSE；浏览器生成分享图片
          ▼
Express + Zod
   ├─ 检索：知乎搜索 → 知识库补充 → 本地语料兜底
   ├─ 生成：第一轮词义分析 → 第二轮魔法候选与选择
   │        OpenAI 兼容主模型 → 兼容备用模型 → 知乎直答
   ├─ 追问：知乎直答流式输出 → 服务端缓存 → 重复请求回放
   ├─ OAuth：授权、一次用户信息读取 → 签名 Cookie + 服务端会话
   └─ Store：file / cloudbase / browser
```

默认部署方案是 `STORE=file`，单 Node 进程、单容器，运行数据挂载持久目录；CloudBase 和 browser 为已有适配实现。应用会话保存在服务端，OAuth Token 仅用于一次用户信息读取，不持久化。浏览器只持有签名后的随机会话 Cookie。

所有模型密钥只在后端使用。主模型与备用模型由环境变量选择；兼容模型按两轮分别配置采样，单次调用超时 30 秒。第一轮格式错误有一次修复机会，失败按既定回退链处理。直答请求体仅含 `model`、`messages`、`stream`。本版本不包含 dictionary、pipeline-v2 等离线实验分支。

## 知乎开放能力

| 能力 | 在项目中的作用 |
| --- | --- |
| 知乎搜索 | 检索回答与文章，保留作者、类型、赞同数、短摘录及原文链接 |
| 知识库 RAG | 配置知识库后补充检索；返回结构需符合当前客户端解析规则 |
| 知乎直答 | 生成失败的最终降级；“问问刘看山”流式追问与缓存回放 |
| 知乎 OAuth | 可选登录、昵称头像与账号投票；不要求评委登录，不代用户发布内容 |

所有知乎业务请求统一由后端封装；遇到 30001 停止后续知乎请求，转用可用缓存或本地资料，或者报告失败。引用 ID 存在不代表其原文必然支持模型解释，仍需要用户核对。

## 配置真实服务

完整模板见 [.env.example](.env.example)。本节只列凭据变量名，不提供真实值；不要把 `.env`、请求头、授权回调或会话信息提交到 Git。

| 配置组 | 变量 |
| --- | --- |
| 主模型 | `LLM_PROVIDER`、`LLM_BASE_URL`、`LLM_MODEL`、`LLM_AUTH_HEADER`、`LLM_API_KEY` |
| 兼容备用模型 | `FALLBACK_LLM_BASE_URL`、`FALLBACK_LLM_MODEL`、`FALLBACK_LLM_AUTH_HEADER`、`FALLBACK_LLM_API_KEY` |
| 直答备用 | `FALLBACK_PROVIDER`、`ZHIHU_ACCESS_SECRET` |
| 两轮采样 | `ROUND1_TEMPERATURE`、`ROUND2_TEMPERATURE`、`ROUND2_TOP_P` |
| 检索与知识库 | `RETRIEVER`、`ZHIHU_KB_ID` |
| 运行与限额 | `STORE`、`DEMO_MODE`、`LIVE_MODE`、`PORT`、`FORGE_DAILY_LIMIT`、`ASK_DAILY_LIMIT`、`TRUST_PROXY_HOPS` |
| 可选 OAuth | `ZHIHU_OAUTH_ENABLED`、`ZHIHU_OAUTH_APP_ID`、`ZHIHU_OAUTH_APP_KEY`、`ZHIHU_OAUTH_REDIRECT_URI`、`SESSION_SECRET` |
| 可选 CloudBase Store | `TCB_ENV_ID`、`TCB_SECRET_ID`、`TCB_SECRET_KEY`、`CLOUDBASE_APIKEY` |
| 展示 | `KANSHAN_PROPS` |

真实生成需要关闭演示模式并配置服务。对外开放时启用现场模式及限额，按 [部署说明](docs/deploy.md) 设置可信反向代理。每日限额及进程内锁要求单实例运行；设备标识和 IP 限流不能保证绝对防刷。

OAuth 配置、Cookie、state 替代校验的限制及本地联调说明见 [OAuth 文档](docs/oauth.md)。默认 off；开启时回调地址必须与平台登记逐字符一致，密钥不足会关闭该功能而不阻塞匿名主流程。

## 测试与目录

```sh
node --import tsx --test server/test/*.test.mjs client/test/*.test.mjs
npm run build
```

测试使用本地样本与模拟接口，不代表真实上游已联调。公开版导入及归档测试使用 `server/test/fixtures/public-bar.json` 合成样本，保留错误引用、替换链、旧 ID 回读与空归档检查，没有依赖被移除的实验结果。实验输入读取测试也改用合成的八词数据，检查两种来源与请求一致性，不再声称复核私有实验记录。

| 目录 | 内容 |
| --- | --- |
| client/src/ | React 页面、分享导出、响应式样式与翻译防护 |
| server/src/ | API、检索、两轮生成、OAuth、Store、限额 |
| server/data/ | 演示种子、银库种子、少量本地语料与空归档占位 |
| server/test/、client/test/ | 自动化测试和合成样本 |
| server/scripts/ | 本地实验和工具脚本，不通过 HTTP 暴露 |
| docs/ | 配置、来源说明和公开版截图 |

部分历史实验脚本仍需私有 `verification/` 数据，公开版不能直接复现这些实验。它们不是安装或启动步骤；生成、检索、对比、预热脚本可能调用收费接口，不应批量执行。

## 数据与素材说明

- 知乎内容通过官方接口获取，仅展示短摘录并附原文链接，权利归相应作者及权利人。本仓库只保留 `server/data/demo-cache.json`、`vault-cache.json`、`corpus.json` 作为体验所需内容，不将其声明为可任意再分发的原创数据集。
- 实验与评测原始数据未包含在公开仓库中，完整开发记录保存在私有仓库。公开版不含历史银条归档，`vault-archive.json` 为空占位。
- 刘看山为知乎官方赛事素材，仅限比赛期间使用，未包含在公开仓库中。原路径下为自行生成的透明占位图；需自行从官方渠道取得并确认许可后替换，不应把赛事素材推送到公开仓库。
- 世界观灵感来自 R. F. Kuang 的《巴别塔》（Babel），不代表官方产品；公开版不含小说原文段落或第三方整理词表。种子中的情节概述、知乎证据和模型创作须分别理解，详见 [来源说明](docs/sources.md)。
- Noto Serif SC 字体子集随包附 SIL OFL 1.1；OpenCC 字表保留 Apache-2.0 LICENSE。Cormorant Garamond 等 CSS 字体名属于回退选择，未打包其字体文件。项目自制 SVG 道具不含刘看山像素或人物轮廓。
- 代码没有整体许可证，不应将“可公开浏览”理解为已获所有内容的开源使用授权；第三方组件许可见 [来源说明](docs/sources.md) 与各依赖包。
