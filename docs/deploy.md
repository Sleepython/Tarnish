# CloudBase 云托管

使用国内上海环境 `immediate-tiger-d2fjiga1ecfdc2aa`，容器服务 `silver`。一个 Docker 镜像由 Express 同时提供页面与 `/api/*`，端口 8787（读取 `PORT`），启动命令 `npm start`。当前默认模型为 DeepSeek `deepseek-flash`，降级为知乎直答 `zhida-fast-1p5`。

## 环境变量

仅在后端 `.env` 或云托管控制台设置，不能放入前端、镜像或源码。具体示例见 `.env.example`。

| 变量 | 正式部署值 / 默认值 |
| --- | --- |
| STORE | cloudbase |
| TCB_ENV_ID | 完整环境 ID，不能使用别名 |
| CLOUDBASE_APIKEY | 专为 silver-server 创建的服务端 API Key；仅后端使用 |
| TCB_SECRET_ID / TCB_SECRET_KEY | 不用 API Key 时可选的服务端凭据对 |
| LLM_PROVIDER / LLM_MODEL | openai_compatible / deepseek-flash |
| LLM_BASE_URL | https://api.deepseek.com |
| LLM_API_KEY / ZHIHU_ACCESS_SECRET | 本地已配置的模型与知乎密钥 |
| FALLBACK_PROVIDER | zhida |
| LIVE_MODE | true |
| DEMO_MODE | false；临时改 true 时仅返回准备好的缓存 |
| FORGE_DAILY_LIMIT | 300（北京时间自然日） |
| ASK_DAILY_LIMIT | 80（追问独立计数，为刻银的直答降级留出额度） |
| PORT | 8787 |

刻银采用滑动 60 秒窗口，每设备最多 6 根；追问每设备每 60 秒最多 3 次。缓存命中不计次数。失败请求仍占用已预留次数。日计数与设备窗口保存在 Store 缓存，重启仍生效。未登录时浏览器保存随机 UUID；后端只保存其哈希，同设备对同根银条只能投一票。清理浏览器数据或换浏览器会视作新设备；OAuth 留待后续实现。

**实例最小值和最大值都必须为 1。** 每个容器只运行一个 Node 进程，不使用 cluster 或 PM2 多进程。当前日计数和设备限流的锁仅在单进程内有效；不能直接横向扩容。发布期间避免同时向两个版本分流。

## 数据库

使用 `@cloudbase/node-sdk`，业务只调用 Store。集合为 `bars`、`votes`、`cache`、`sessions`（登录预留）。投票采用事务、唯一投票 ID 与原子自增。缓存保存 expiresAt，过期即不复用；暂不自动清理历史过期记录。

该环境为新 PostgreSQL 环境，已按官方接口启用免费的 pgdoc Document 插件；SDK 仍使用文档数据库接口。普通 doc.get 返回数组，事务内 doc.get 返回对象；缺失文档可能返回 DOCUMENT_NOT_FOUND，适配层已实测处理。并发投票必须 create 唯一记录，不能用 set/upsert。

CloudRun 不依赖本地 CLI 的登录态访问数据库。`silver-server` 专用 API Key 保存在后端环境变量；负责人为项目账号持有人，可在 CloudBase 环境 API Key 管理处轮换或撤销。轮换时先创建新 Key、更新服务环境变量并验证数据库读写，再撤销旧 Key。

## 发布

1. 登录国内站：`tcb login --intl false --flow device`。通过 `tcb env list` 核对完整环境 ID。
2. 首次部署先开通云托管 Trial 资源并等状态 normal；本项目已开通。新版接口要求 `EnvType=baas`。不要调用旧版小租户接口。
3. `npm ci`、`npm run build`，运行 `node --import tsx --test server/test/*.test.mjs`。
4. 云数据库验证：`node --import tsx server/scripts/verify-cloudbase.mjs`。只创建本次随机 ID 的临时记录，验证后清理，不调用模型。
5. `node server/scripts/deploy-cloudbase.mjs --prepare-only` 检查上传包；确认后去掉 `--prepare-only` 部署。脚本只复制代码、精选官方网页素材、语料和公开缓存；不上传 `.env`、原始素材、Git、node_modules 或验收日志。
6. 脚本使用 `tcb cloudrun deploy --source <白名单目录> --port 8787 --min-num 1 --max-num 1 --open-access-types PUBLIC --force --yes --wait`，由腾讯云构建 Docker 镜像，本机不必安装 Docker。环境变量从本地读取后与线上变量合并，仅交给平台后端配置，日志会遮蔽密钥。跨平台运行时可用 `CLOUDBASE_CLI_PATH` 指定全局 CLI 的 `bin/tcb` 路径。
7. 检查默认 HTTPS 域名 `/api/health`、`/api/config` 和 `/api/bars`；用两台设备查看同一条投票并刷新另一台；重启服务后再次验证。正式验收不调用模型，使用缓存和专用临时测试条。

构建失败查 `tcb cloudrun logs build -e <环境> -s silver`；运行失败按发布记录的 RunId 查 `tcb cloudrun logs process -e <环境> --run-id <RunId>`。`cloudrun detail --json` 包含线上环境变量，切勿原样输出或截图。

## 回滚

保留上一个可用镜像版本。发布前先查 `tcb cloudrun record list` 和 `tcb cloudrun version --help`；灰度发布可按官方 `tcb cloudrun traffic rollback` 回滚。普通源码发布失败时重新部署上一提交的源代码或已验证镜像，仍固定单实例并保留线上密钥。数据库数据与容器分离，不删除集合，不覆盖已有票数。若仅模型临时失效，可将 `DEMO_MODE=true` 后重新发布，缓存演示继续可用。

官方依据：[云托管 CLI](https://docs.cloudbase.net/cli-v1/cloudrun/deploy)、[Document 插件](https://docs.cloudbase.net/database/postgresql/pg-doc)、[免费启用文档能力 API](https://cloud.tencent.com/document/api/876/140402)。

默认测试域名首次在浏览器访问会显示腾讯云“页面访问提示”，约 3 秒后可点击“确定访问”进入；这不是应用报错，也不是浏览器证书错误。现场扫码前需预留这一步。

## 问问刘看山

`POST /api/ask` 接收 `{ barId, question }`，问题 1–200 字。SSE 事件为 `meta`（fromCache）、`delta`（text）、`done` 或 `error`（error）；服务端每 10 秒发送注释心跳。不依赖反向代理缓冲，返回 `X-Accel-Buffering: no` 和 `Cache-Control: no-cache, no-transform`。

直答固定 zhida-fast-1p5，只发送 model/messages/stream=true。中途报错、30001、超时或未正常结束都不重试，不把半篇内容缓存为成功。失败问题短时冷却 60 秒。同条同问题并发只共用一次请求，成功回答缓存 365 天；改版银条换 ID 后自然隔离旧问答。重复请求仍按 SSE 分片回放。浏览器离开页面时取消本地接收，已经开始的后端调用最多持续 90 秒并写入缓存，避免已消耗的回答丢失。

ASK_DAILY_LIMIT 默认 80，与 FORGE_DAILY_LIMIT=300 完全独立；滑动一分钟每设备 3 次。缓存命中先于限额检查，不占次数；DEMO_MODE=true 时未缓存的问题也不会调用直答。
