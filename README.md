# 失译之银

使用 Node.js 22 和 npm，在本目录首次运行 `npm ci` 安装依赖。

## 生产模式

运行以下命令构建两端并启动 Express。

```sh
npm run build
npm start
```

默认打开 http://127.0.0.1:8787/ 进入刻银台。在同一端口打开 `/api/health`，应返回 `{"ok":true}`。Express 从 `client/dist` 提供首页和静态资源，监听 `0.0.0.0`。可通过环境变量 `PORT` 指定端口，或复制 `.env.example` 为 `.env` 后设置。健康检查无需凭据。按 Ctrl+C 停止服务。

## 本地开发

```sh
npm run dev
```

打开 http://127.0.0.1:5173/ 。Vite 将同源的 `/api` 请求转发到 Express。

## 检索验收

在本目录运行 `npm run search -- 缘分`，或启动网页后点击“检索引用”。网页和命令行使用相同的检索策略。知乎回答和文章均保留类型、标题、作者、原文链接、摘录和赞同数。网页显示“回答”或“文章”标签。作者字段为空时统一为“知乎用户”，生成提示要求按标题引用。

每次查询取 10 条，按内容 ID 去重。排序以知乎相关性分数为准，回答加 0.01 分。依次尝试“词 翻译”“词 目标语言”“词 无法翻译”“词 什么意思”，取到 5 条或已查 3 次就停。未指定具体方言时跳过目标语言关键词。凭据留空时使用本地语料，来源为 `local`；无匹配时输出空数组。

设置 `ZHIHU_KB_ID` 后，少于三条引用时会调用知识库。单独运行 `npm run search -- --inspect-kb 缘分` 可查看返回字段名、类型与片段数。目前仅将与已核对本地摘录完全匹配的片段标记为 `knowledge`。补齐其他引用字段需先核对实测结构。遇到 30001 会结束本次知乎请求，正常检索保留已有结果并按需用本地条目补足。

每个成功的知乎查询缓存 24 小时。`STORE=file` 缓存在后端的 `server/data/search-cache/`，重复启动 CLI 也可复用。`STORE=browser` 的检索缓存位于当前后端进程。STORE=cloudbase 时缓存保存在云数据库。

## 模型验收

在本目录运行 `npm run --silent forge -- 缘分 zh en`。默认使用 DeepSeek `deepseek-flash`，失败时降级到 `zhida-fast-1p5`。通过后端环境变量 `LLM_MODEL` 选择 thinking 档，或用 `LLM_PROVIDER=openai_compatible` 配置可从国内访问的兼容服务。兼容服务固定使用 JSON 输出模式与 temperature=0.7。

命令输出 JSON。`result` 是通过校验的银条，包含全部候选引用和各层实际使用的 ID；`attempts` 记录原始正文、校验结果、provider 和耗时。无法生成时返回非零退出码。OpenAI 兼容主模型失败、超时或 Zod 不通过时，配置 FALLBACK_PROVIDER=zhida 可降级一次。直答仅在格式问题时允许原有的同模型重试，遇到 30001 立即停止。成功记录缓存 24 小时，普通失败缓存 1 分钟。

独立验收使用 `--trial 1` 等编号。一个新的模型与编号组合只发一次模型请求，成功、解析失败和限流都保存。相同输入、模型、配置和编号在 24 小时内重跑会显示 `fromCache: true`。本地持久化验收使用 `STORE=file`，记录位于 `server/data/forge-cache/`。窗口内重放的是原样本，不能据此判断修改后的提示词效果。

## 里程碑 4 验收

在本目录运行 `node --import tsx --test server/test/store-api.test.mjs`。测试使用 curl 请求本机 Express，在临时目录分别以 file 和 browser 模式验收。模型响应由测试提供，可离线重复运行。

在 `.env` 修改 `STORE` 后重启服务。`GET /api/config` 返回当前模式和 `loginEnabled: false`。`POST /api/forge` 接受 word、sourceLang、targetLang；`GET /api/bars` 按创建时间倒序列出银条，`GET /api/bars/:id` 查看详情，`POST /api/bars/:id/vote` 接受 endorse 或 challenge 和可选 note。

file 模式用于单个本地服务进程，银条与累计票数存于 `server/data/bars/`。browser 模式只在服务进程内缓存检索与生成，服务端银库为空，向服务端提交投票返回 409。客户端数据接口使用本浏览器 localStorage 保存银条和投票。投票控件在后续页面里接入。

## 里程碑 5 验收

打开首页，输入词语并选择两种不同的语言，点击“刻银”。成功后可点击银条或用空格键翻看译词，每层释义下都能查看引用摘录及原文链接；没有引用的层显示“补充说明（无知乎出处）”。引用列表仅列实际引用，其余条目在“更多相关讨论”中展开。接口失败时页面显示原因，保留输入供重试。

页面与公开 API 提供的 `excerpt` 最多 100 个 Unicode 字符。后端为模型保留最多 400 字的 `context`，使用检索返回的正文生成，不补写缺失内容。CLI 的本地验收记录保留这段上下文供核对。

## 里程碑 6 离线验收

运行 `npm run build`，再运行 `node server/scripts/preview-visuals.mjs`。打开 http://127.0.0.1:4176/ ，窗口宽度设为 1280px。输入已有缓存的 `serendipity`，选择英文 → 中文，点击“刻银”：高光扫过一次，意义、魔法、代价依次出现；点击银条或聚焦后按空格可翻面。打开系统“减少动态效果”后会直接切换。此预览只读本地成功缓存，未命中也不会检索或调用模型。

## 里程碑 7 验收

刻银后可认可、质疑并补充理解，成色随票数更新。质疑至少 3 次且多于认可时出现裂纹。
点击顶部“银库”查看已有银条，点击卡片进入详情。file 模式由后端保存投票，browser 模式写入 localStorage。

离线预览同样支持银库和投票，使用独立的 server/data/preview/ 目录。用 PREVIEW_STORE 切换 file/browser，用 PREVIEW_DELAY_MS 延长缓存请求以观察官方加载动画。
原始素材清单、截图和验证记录见 [里程碑 7 验证](verification/m7/verification.md)。

## DeepSeek 接入与模型对比

按当前官方文档，使用 LLM_PROVIDER=openai_compatible、LLM_BASE_URL=https://api.deepseek.com、LLM_MODEL=deepseek-flash。
Key 只在本地 .env 的 LLM_API_KEY 中填写。兼容请求固定使用 JSON 输出模式和 temperature=0.7，DeepSeek 关闭思考模式以使温度生效。
配置 FALLBACK_PROVIDER=zhida 后，普通生成至多一次主模型请求和一次直答降级。生成记录的 provider/model 表示实际最终使用的模型，attempts 保留各次来源，并通过 result.id 对应银条，SilverBar 结构沿用原定义。

FORGE_DAILY_LIMIT 默认 300，按北京时间自然日计数。一根新银条的主模型和降级合计占一次，失败也占用已预留次数，缓存命中不计。
file 模式通过缓存保留当天计数，按当前单进程部署使用；browser 模式计数随后端进程保存。demo-cache.json 中已保存的语言对直接读取，不重新生成。
历史演示文件没有 provider 字段时报告 unknown，不凭空补写来源。

运行 `npm run compare -- 缘分 zh en`，会读取最近的成功直答缓存，使用同一批引用与当前提示词调用兼容模型一次，输出 verification/compare/缘分.md。
对比模式没有直答降级。DeepSeek 成功或失败结果均保存在被 Git 忽略的 forge-cache，重复运行相同样本与配置不重复调用。
旧记录没有 context 时使用其原 excerpt。报告区分历史直答耗时和新模型耗时，语义引用支撑需要人工核对。
本轮四词核对与三词候选清单见 verification/compare/ 和 verification/easter-candidates.md。

## 已确认的演示选择与后续顺序（2026-11-18）

演示缓存使用 compare 中的 DeepSeek 缘分、捱、居場所，SilverBar.provider 记录实际模型名 deepseek-flash。serendipity 原样放入 vault-cache.json，只作银库条目。服务启动时将两份种子加入银库，投票仍经 Store 保存；browser 模式的投票仍只在本地。历史版本保留在生成缓存，不覆盖其原始记录。

已完成两根新银条、里程碑 8 演示保障、里程碑 9 CloudBase 现场模式和问问刘看山；traduttore 按确认采用 B 版进入演示缓存。OAuth 留到 11/20 之后。每步完成分别提交 Git。

## 里程碑 8：演示保障

本地 `.env` 设置 `DEMO_MODE=true` 后重启服务。刻银仅返回演示文件、已收录银库或 Store 中已有的同词同语言对结果（允许旧缓存）；未命中会明确报错，不发起检索或模型调用。页面显示“演示模式：已读取缓存银条”。`DEMO_MODE=false` 时恢复正常生成，已收录银条继续复用。独立的“单独检索引用”仍是主动检索功能，离线演示不要使用该入口。

正常模式下超时、30001 或上游失败时，如 Store 有同词同语言对旧结果则返回，并通过 cacheReason 显示实际降级原因。没有旧结果时如实报错，不拿其他词替代。

导入已经生成并选定的结果（无模型调用）：

```sh
npm run demo:cache -- 词 源语言 目标语言 --from 结果.json
```

省略 `--from` 时只从已收录银库或当前 Store 找结果；找不到则停止。导入时校验完整 SilverBar、语言对、100 字 excerpt 和真实引用 ID；同语言对替换演示版本，并从普通银库种子中移除重复项。原始候选 JSON 不变。traduttore 已按用户确认选用 B 版进入演示缓存；气 → qi 作为普通银条保留在银库。

离线验收：`node --import tsx --test server/test/demo-mode.test.mjs`；随后 `npm run build`、`npm start`，在本机页面输入已准备的词，应在一秒内取得结果。测试使用禁止外网的替身验证缓存路径，并模拟超时与 30001；不会消耗接口额度。

## CloudBase 与现场模式

部署步骤、后端变量和回滚方式见 [docs/deploy.md](docs/deploy.md)。云托管固定单实例。现场刻银每设备每分钟 6 根、FORGE_DAILY_LIMIT 默认 300；追问每设备每分钟 3 次、ASK_DAILY_LIMIT 默认 80，独立计数。缓存不占额度。

线上体验：[失译之银](https://silver-349758-11-1533880294.sh.run.tcloudbase.com)。首次进入有腾讯云测试域名提示，等待约 3 秒并点击“确定访问”。

## 问问刘看山

刻银结果与银库详情共用 AskZhihu：三个预设问题或自填 1–200 字问题，逐字显示回答，标注“由知乎直答回答”。同条同问题缓存回放，不再消耗额度；部分回答报错时明确提示，不能误认为完整答案。SSE 只返回正文，不返回模型推理内容。不会自动发布任何内容。

验收可打开“缘分”并点击“这个词在什么场合用？”，看到“已读取缓存回答”。本问题已完成一次真实直答验收，后续始终复用云缓存。完整报告见 [verification/ask-zhihu.md](verification/ask-zhihu.md)。
