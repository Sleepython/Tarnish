# 部署

## VPS 现场模式与安全加固（2026-11-20）

当前发布目标是 `https://silver.icarusea.qzz.io`，通过 `ssh dmit` 管理。下面的 CloudBase 章节保留为历史部署说明，不代表当前线上状态。

2026-11-20 后续银库发布：已上线 `1e26987`（镜像 `silver:1e26987`），包含原著版囫囵吞枣与气。容器 healthy，首页和健康检查 200；现场模式、环境变量、Caddy、安全限制及数据挂载保持不变。21 个运行文件哈希一致，四根演示的 12 条预设问答缓存均有效。内置 19 根；线上另有原先生成的 `traduttore en→zh`，列表共 20 根，未清理。备份目录 `/opt/silver-backup-1e26987/`，旧容器 `silver-rollback-1e26987` 停止且禁止自动重启，回滚时保留当前数据目录。未调用任何上游业务接口。详见 [部署验收](../verification/deploy-1e26987.md)。

VPS 使用 `STORE=file`、`DEMO_MODE=false`、`LIVE_MODE=true`。既有银库和问答缓存优先返回；新词可以生成。每天最多 300 次新刻银、80 次新追问；每设备每分钟分别 6 次和 3 次。限额按北京时间日期计算，失败请求也占预留额度。必须保持单个 Node 进程/单个 Silver 容器。现场模式不是登录验证，设备编号可以重置，不能当作实名或强身份凭据。

新增 `TRUST_PROXY_HOPS`：本地直连默认 0；此 VPS 配置为 1，且只允许经 Caddy 一跳访问。Silver 不映射宿主机端口。Caddy 为此站明确覆盖 `X-Forwarded-For`，应用不信任用户自报的左端 IP；不要把该设置用于有不同长度代理链或可直接访问容器的部署。[Express 官方说明](https://expressjs.com/en/guide/behind-proxies/)

API 网络保护不依赖 LIVE_MODE：同 IP 每分钟最多 300 次 API 请求，其中写请求最多 60 次、投票最多 30 次；写请求并发最多每 IP 12 个、全局 24 个。超限 HTTP 429、Retry-After 60 秒；健康检查豁免。计数在内存中有界保存，重启会重置 IP 窗口；原有每日额度和设备限额仍持久化。共享校园/会场出口的用户会共享 IP 限额，大规模活动需要据实际流量调整，不能简单关闭保护。

独立 `/api/search` 仅用于本地开发，在生产、演示或现场模式一律 403。服务端投票在所有模式都要求设备编号并去重；说明最多 500 字，每条银条最多 200 条新说明，已存历史说明不清理。达到数量上限时仍可以不填说明投票。

### VPS 发布与回滚

只上传 `git archive HEAD` 的文件，排除 `.env`、未跟踪文件和 node_modules。生产 `.env` 权限保持 600；保留 LLM_API_KEY、FALLBACK_LLM_API_KEY、ZHIHU_ACCESS_SECRET 等正在使用的后端凭据。file 模式移除 TCB_ENV_ID、TCB_SECRET_ID、TCB_SECRET_KEY、CLOUDBASE_APIKEY 及仅供对比脚本的 MIMO_API_KEY，不修改主/备用模型和采样参数。

重建前备份 `.env`、Caddyfile 和运行时 data，保留旧镜像/旧容器用于回滚。新镜像先在隔离网络验证健康接口、首页和缓存文件，不调用业务生成。旧容器停机后启动新容器，避免同时写同一数据目录：

**Docker env-file 与 dotenv 格式不同：** Docker 不移除值外的引号。此次发现旧容器将 LLM_PROVIDER、模型地址、模型名、鉴权头及主/备用密钥的引号也读进了值，演示缓存掩盖了该问题。生产文件已按 dotenv 解析后的值规范为无外层引号的 `NAME=value`；不要直接把带引号的开发 `.env` 再覆盖上去。转换在服务器内存中进行，不打印内容，拒绝含换行或 NUL 的值，输出权限 600。发布时对照 dotenv 解析后的原文件验证真实模型/采样/密钥值一致，而不是对照旧容器的错误引号值。

```sh
docker run -d --name silver --restart unless-stopped --network web-proxy \
  --env-file /opt/silver/.env \
  --memory=768m --memory-swap=768m --cpus=1 --pids-limit=128 \
  --read-only --cap-drop=ALL --security-opt=no-new-privileges:true \
  --tmpfs /tmp:rw,noexec,nosuid,size=32m \
  --log-driver=json-file --log-opt max-size=10m --log-opt max-file=3 \
  -v /opt/silver/data/bars:/app/server/data/bars \
  -v /opt/silver/data/search-cache:/app/server/data/search-cache \
  -v /opt/silver/data/forge-cache:/app/server/data/forge-cache \
  silver:<commit>
```

问答缓存位于 forge-cache，不能覆盖；内置演示、银库和存档留在镜像里，禁止挂载整个 server/data。容器仍以 node 用户运行。更改 `.env` 后必须重建容器，`docker restart` 不重新读取 env-file。[Docker 资源限制说明](https://docs.docker.com/engine/containers/resource_constraints/)

Caddyfile 位于 `/opt/obsidian-webdav/Caddyfile`，是单文件绑定挂载。仅修改 Silver 站点块，保留 inode 和其他站点原文，先备份、validate 再 reload，禁止 restart Caddy：

```caddyfile
silver.icarusea.qzz.io {
    header Strict-Transport-Security "max-age=2592000"
    log {
        output file /data/silver-access.log {
            mode 0600
            roll_size 10MiB
            roll_keep 3
            roll_keep_for 168h
        }
        format filter {
            wrap json
            fields {
                request>headers delete
                request>uri delete
                resp_headers delete
            }
        }
    }
    reverse_proxy silver:8787 {
        header_up X-Forwarded-For {remote_host}
    }
}
```

访问日志只记录请求统计、来源 IP、状态与耗时，删去 URI 和请求/响应头，不记问题内容或密钥；默认单文件达到 100 MiB 才滚动，这里降为 10 MiB、最多 3 份、保留 7 天。[Caddy 日志说明](https://caddyserver.com/docs/caddyfile/directives/log)

验证 `/api/health`、首页、`/api/config` 的 liveMode，以及原有 dav/money/static 站点的基线状态。安全回归使用本地临时 Store 和模拟上游，不对线上投票、生成或追问。回滚时停新 Silver 容器、恢复旧容器名并启动旧容器；数据目录原地保留，不用旧备份覆盖新产生的数据。Caddy 如需回滚，使用 `cat 备份 > 原文件` 保持 inode，然后 validate/reload。旧容器保留启动时环境；恢复 `.env` 仅为下一次重建保持一致。

### 依赖与浏览器边界

CloudBase SDK 4.2.1 仍锁定 Axios 0.27.2，根 package.json 对该依赖定向覆盖到已修复的 0.35.0，不升级 SDK 的其他接口；file 模式无云数据库请求。已检查 SDK 可加载、完整回归与构建；云端资源到期，未进行真实 CloudBase 读写，恢复 CloudBase 部署时需额外验收。Axios 0.x 的新版包含更严格的参数校验。[官方发布说明](https://github.com/axios/axios/releases/tag/v0.35.0)

Express 隐藏版本响应头，增加 nosniff、禁止被嵌入、Referrer-Policy、Permissions-Policy；生产启用仅允许本站脚本/连接/字体的 CSP。保留内联样式以兼容现有 React 样式，不允许内联脚本。HTML 仍 no-store，哈希静态资源长缓存。

2026-11-20 已部署代码提交 `999c7f9`，容器 healthy。19 根银库、12 份问答缓存及全部 14 个运行文件的切换前后哈希一致；DEMO_MODE=false、LIVE_MODE=true、日限额 300/80 已确认。dav 返回原有的 401，money/static 返回 200。备份与只读验收结果位于服务器 `/opt/silver-backup-999c7f9/`，旧的演示容器 `silver-rollback-999c7f9` 已停止且取消自动重启，留作回滚；该备份包含敏感配置，禁止公开或提交 Git。未进行真实生成/检索/追问测试，以上结论不等于实测上游业务接口可用。

## CloudBase 云托管（历史说明）

## silver-009 待发布状态（2026-11-19）

本次仅完成本地准备，**没有部署、上传源码或修改控制台配置**。ui-polish 已合并到 main；prompt-opus v2、模型、采样、SSE 和 fallback 保持原样。

内置银库为 15 根普通银条及 4 根原有演示银条，共 19 根。13 个被替换的旧版本保存在 vault-archive.json，旧 ID 可读取、不列入银库、不迁移问答缓存。Dockerfile 已补齐该存档文件，源码白名单同时带上 demo-cache.json、vault-cache.json 和 vault-archive.json。此数量是本地发行数据数量，不是当前云数据库记录总数。

五根手选银条各执行一次 MiMo 分析，使用已缓存摘录，再附上用户指定魔法、代价与固定 answer 结尾；没有第二轮、搜索或直答调用。四根演示银条与既有问答缓存不改动，不运行预热脚本。

**云端阻塞：** Store 的真实单条读取返回 EXCEED_REQUEST_LIMIT，具体原因是 `Resource has expired. Please renewal fee`；用户已确认资源用光。已停止重试，未产生云端写入。代码和本地测试可验证，但不能声称 STORE 的云端读写目前可用；待资源恢复再先做只读验证。实例最小值和最大值仍固定为 1。

390px 本地生产构建检查：首页、19 张银库卡片、长译词详情的正反面、魔法/代价、展开回答及引用均可换行，无横向溢出；没有额外布局修复。截图和验收记录见 verification/silver-009/。QQ、微信真机内核未在本次实测。

下表是 CloudBase 控制台完整核对清单，只列变量名和用途；值从已验证的本地后端配置安全填写，不在报告中复制。

| 变量名 | 说明 |
| --- | --- |
| STORE | 生产存储实现选择 |
| TCB_ENV_ID | CloudBase 完整环境标识 |
| CLOUDBASE_APIKEY | 服务端访问云数据库的专用凭据 |
| TCB_SECRET_ID、TCB_SECRET_KEY | 与专用 API Key 二选一的服务端凭据对；现有部署脚本仍要求专用 API Key |
| LLM_PROVIDER | 主模型接口类型 |
| LLM_BASE_URL、LLM_MODEL | 主模型接口地址与模型标识 |
| LLM_API_KEY、LLM_AUTH_HEADER | 主模型密钥与鉴权头类型 |
| ROUND1_TEMPERATURE | 第一轮分析采样温度 |
| ROUND2_TEMPERATURE、ROUND2_TOP_P | 第二轮魔法采样参数 |
| FALLBACK_LLM_BASE_URL、FALLBACK_LLM_MODEL | 当前轮备用兼容模型地址与标识 |
| FALLBACK_LLM_API_KEY、FALLBACK_LLM_AUTH_HEADER | 备用兼容模型密钥与鉴权头类型 |
| FALLBACK_PROVIDER | 兼容模型仍失败后的最终备用服务 |
| RETRIEVER | 检索实现选择 |
| ZHIHU_ACCESS_SECRET | 知乎检索、直答降级及追问使用的服务端密钥 |
| ZHIHU_KB_ID | 可选；补充检索知识库标识 |
| LIVE_MODE、DEMO_MODE | 现场限流与仅缓存演示模式开关 |
| FORGE_DAILY_LIMIT、ASK_DAILY_LIMIT | 刻银和追问各自的每日限额 |
| KANSHAN_PROPS | 官方素材旁的独立道具显示开关 |
| PORT | 容器监听端口，须与云托管端口一致 |

NODE_ENV 已由 Dockerfile 设置。OAuth 的四个预留变量暂不需要；MIMO_API_KEY 为历史脚本变量，运行时使用 LLM_API_KEY；LLM_JSON_MODE 仅残留在缓存键中，不控制当前 JSON 输出模式，无需设置。CLOUDBASE_CLI_PATH 仅供本地部署工具定位，不是云端运行变量。

后续须等用户明确允许部署，恢复资源并验证后，再使用已检查的源码包发布。应用回滚使用上一已部署镜像，保留云端票数、问答缓存和凭据，不删除数据库记录。

使用国内上海环境 `immediate-tiger-d2fjiga1ecfdc2aa`，容器服务 `silver`。一个 Docker 镜像由 Express 同时提供页面与 `/api/*`，端口 8787（读取 `PORT`），启动命令 `npm start`。本地待发布配置已切到 MiMo pro；失败的当前轮先回退 DeepSeek flash，仍失败时沿用直答回退。此次未部署，线上配置保持原状。

## 环境变量

仅在后端 `.env` 或云托管控制台设置，不能放入前端、镜像或源码。具体示例见 `.env.example`。

| 变量 | 正式部署值 / 默认值 |
| --- | --- |
| STORE | cloudbase |
| TCB_ENV_ID | 完整环境 ID，不能使用别名 |
| CLOUDBASE_APIKEY | 专为 silver-server 创建的服务端 API Key；仅后端使用 |
| TCB_SECRET_ID / TCB_SECRET_KEY | 不用 API Key 时可选的服务端凭据对 |
| LLM_PROVIDER / LLM_MODEL / LLM_BASE_URL | 主生成模型配置；从本地已验证的后端配置同步 |
| ROUND1_TEMPERATURE / ROUND2_TEMPERATURE / ROUND2_TOP_P | 两轮采样参数；重试和备用沿用当前轮参数，直答不发送这些字段 |
| LLM_AUTH_HEADER | 主模型鉴权方式；兼容旧配置的默认行为 |
| LLM_API_KEY | 主生成模型密钥；仅后端保存 |
| FALLBACK_LLM_MODEL / FALLBACK_LLM_BASE_URL | 当前轮备用模型配置 |
| FALLBACK_LLM_AUTH_HEADER | 当前轮备用模型鉴权方式 |
| FALLBACK_LLM_API_KEY | 当前轮备用模型密钥，与主模型密钥分开保存 |
| ZHIHU_ACCESS_SECRET | 原有知乎密钥，保持不变 |
| FALLBACK_PROVIDER | zhida |
| LIVE_MODE | true |
| DEMO_MODE | false；临时改 true 时仅返回准备好的缓存 |
| FORGE_DAILY_LIMIT | 300（北京时间自然日） |
| ASK_DAILY_LIMIT | 80（追问独立计数，为刻银的直答降级留出额度） |
| PORT | 8787 |

刻银采用滑动 60 秒窗口，每设备最多 6 根；追问每设备每 60 秒最多 3 次。缓存命中不计次数。失败请求仍占用已预留次数。日计数与设备窗口保存在 Store 缓存，重启仍生效。未登录时浏览器保存随机 UUID；后端只保存其哈希，同设备对同根银条只能投一票。清理浏览器数据或换浏览器会视作新设备；OAuth 留待后续实现。

**实例最小值和最大值都必须为 1。** 每个容器只运行一个 Node 进程，不使用 cluster 或 PM2 多进程。当前日计数和设备限流的锁仅在单进程内有效；不能直接横向扩容。发布期间避免同时向两个版本分流。

## 下次发布前的模型变量变更清单

- 替换：`LLM_PROVIDER`、`LLM_BASE_URL`、`LLM_MODEL`、`LLM_API_KEY`。
- 新增：`ROUND1_TEMPERATURE`、`ROUND2_TEMPERATURE`、`ROUND2_TOP_P`、`LLM_AUTH_HEADER`、`FALLBACK_LLM_BASE_URL`、`FALLBACK_LLM_MODEL`、`FALLBACK_LLM_API_KEY`、`FALLBACK_LLM_AUTH_HEADER`。
- 保留：`FALLBACK_PROVIDER`、`ZHIHU_ACCESS_SECRET`。问问刘看山的模型与缓存不变。

以上只列变量名；实际值通过后端安全配置同步到 CloudBase 控制台，不能写入报告或前端。此次仅更新本地文件，不执行部署脚本或控制台变更。下次部署仍保持单实例。

兼容接口每次调用超时为 30 秒。分析轮和魔法轮分别优先使用主模型；某轮超时、接口错误或校验失败时，仅该轮尝试备用兼容模型，保留已经通过的分析。备用也失败时，按原有逻辑使用直答重做两轮；30001 立即停止。生成记录的 rounds 逐次保存实际 provider/model，银条 provider 汇总最终分析及魔法所用模型。

`POST /api/forge` 在请求接受 SSE 时发送 `stage`（search / analysis / magic）和 `result` 或 `error`，含心跳；原 JSON 调用保持兼容。刘看山文字由实际阶段事件更新，没有新增动画。命中缓存直接返回结果，不伪造生成进度。

## 数据库

使用 `@cloudbase/node-sdk`，业务只调用 Store。集合为 `bars`、`votes`、`cache`、`sessions`（登录预留）。投票采用事务、唯一投票 ID 与原子自增。缓存保存 expiresAt，过期即不复用；暂不自动清理历史过期记录。

该环境为新 PostgreSQL 环境，已按官方接口启用免费的 pgdoc Document 插件；SDK 仍使用文档数据库接口。普通 doc.get 返回数组，事务内 doc.get 返回对象；缺失文档可能返回 DOCUMENT_NOT_FOUND，适配层已实测处理。并发投票必须 create 唯一记录，不能用 set/upsert。

CloudRun 不依赖本地 CLI 的登录态访问数据库。`silver-server` 专用 API Key 保存在后端环境变量；负责人为项目账号持有人，可在 CloudBase 环境 API Key 管理处轮换或撤销。轮换时先创建新 Key、更新服务环境变量并验证数据库读写，再撤销旧 Key。

## 发布

1. 登录国内站：`tcb login --intl false --flow device`。通过 `tcb env list` 核对完整环境 ID。
2. 先确认环境资源可用。2026-11-19 只读实测返回资源到期错误，用户确认资源用光；恢复资源前不能发布验收。新版接口要求 `EnvType=baas`。不要调用旧版小租户接口。
3. `npm ci`、`npm run build`，运行 `node --import tsx --test server/test/*.test.mjs`。
4. 资源恢复后先执行只读验证：`node --import tsx server/scripts/silver-009-cloud-read.mjs --single`。完整读写验证脚本 `node --import tsx server/scripts/verify-cloudbase.mjs` 会创建并清理随机 ID 临时数据，须在授权发布验收时执行；本次准备没有执行。
5. `node server/scripts/deploy-cloudbase.mjs --prepare-only` 检查上传包；确认后去掉 `--prepare-only` 部署。脚本只复制代码、精选官方网页素材、语料和公开缓存；不上传 `.env`、原始素材、Git、node_modules 或验收日志。
6. 脚本使用 `tcb cloudrun deploy --source <白名单目录> --port 8787 --min-num 1 --max-num 1 --open-access-types PUBLIC --force --yes --wait`，由腾讯云构建 Docker 镜像，本机不必安装 Docker。环境变量从本地读取后与线上变量合并，仅交给平台后端配置，日志会遮蔽密钥。跨平台运行时可用 `CLOUDBASE_CLI_PATH` 指定全局 CLI 的 `bin/tcb` 路径。
7. 检查默认 HTTPS 域名 `/api/health`、`/api/config` 和 `/api/bars`；用两台设备查看同一条投票并刷新另一台；重启服务后再次验证。正式验收不调用模型，使用缓存和专用临时测试条。

构建失败查 `tcb cloudrun logs build -e <环境> -s silver`；运行失败按发布记录的 RunId 查 `tcb cloudrun logs process -e <环境> --run-id <RunId>`。`cloudrun detail --json` 包含线上环境变量，切勿原样输出或截图。

## 回滚

保留上一个可用镜像版本。发布前先查 `tcb cloudrun record list` 和 `tcb cloudrun version --help`；灰度发布可按官方 `tcb cloudrun traffic rollback` 回滚。普通源码发布失败时重新部署上一提交的源代码或已验证镜像，仍固定单实例并保留线上密钥。数据库数据与容器分离，不删除集合，不覆盖已有票数。若仅模型临时失效，可将 `DEMO_MODE=true` 后重新发布，缓存演示继续可用。

官方依据：[云托管 CLI](https://docs.cloudbase.net/cli-v1/cloudrun/deploy)、[Document 插件](https://docs.cloudbase.net/database/postgresql/pg-doc)、[免费启用文档能力 API](https://cloud.tencent.com/document/api/876/140402)。

默认测试域名首次在浏览器访问会显示腾讯云“页面访问提示”，约 3 秒后可点击“确定访问”进入；这不是应用报错，也不是浏览器证书错误。现场扫码前需预留这一步。

## 问问刘看山

`KANSHAN_PROPS=true`（默认）显示魔法帽/魔法棒及问答区的大书；这些是独立 SVG 图层，官方 `idle.webp` 不变。将云托管运行时环境变量改为 `KANSHAN_PROPS=false` 并重启服务，刷新页面即可恢复官方原图，无需重新构建前端。`/api/config` 仅公开布尔值且不缓存；读取配置失败时也只显示原图。发布脚本优先本地显式配置，否则保留线上值，最后才使用默认 true，避免重新部署意外恢复已关闭的道具。减少动态效果模式下星光静止。

`POST /api/ask` 接收 `{ barId, question }`，问题 1–200 字。SSE 事件为 `meta`（fromCache）、`delta`（text）、`done` 或 `error`（error）；服务端每 10 秒发送注释心跳。不依赖反向代理缓冲，返回 `X-Accel-Buffering: no` 和 `Cache-Control: no-cache, no-transform`。

直答固定 zhida-fast-1p5，只发送 model/messages/stream=true。中途报错、30001、超时或未正常结束都不重试，不把半篇内容缓存为成功。失败问题短时冷却 60 秒。同条同问题并发只共用一次请求，成功回答缓存 365 天；改版银条换 ID 后自然隔离旧问答。重复请求仍按 SSE 分片回放。浏览器离开页面时取消本地接收，已经开始的后端调用最多持续 90 秒并写入缓存，避免已消耗的回答丢失。

ASK_DAILY_LIMIT 默认 80，与 FORGE_DAILY_LIMIT=300 完全独立；滑动一分钟每设备 3 次。缓存命中先于限额检查，不占次数；DEMO_MODE=true 时未缓存的问题也不会调用直答。

追问只拼接词义背景：`「{front}」（{源语言}）常被译成「{back}」（{目标语言}）。{用户问题}`，不加入产品名称或刻制情境。已有问答缓存保留，历史回答内容不会因提示词更新而自动改写。前端使用 marked 的词法分析器，再用 React 白名单节点显示加粗、列表与换行；不把模型文本作为 HTML 注入。HTML 标签丢弃，链接仅显示文字、图片仅显示替代文字。实时流和缓存回放共用此渲染路径。

## 默认域名“确定访问”提示页（2026-11-18 核查）

**不只影响云托管默认域名，静态托管默认域名也受影响。** 官方规则列出了 `*.run.tcloudbase.com`、`*.tcloudbaseapp.com`、`*.app.tcloudbase.com`：浏览器直接导航（`Sec-Fetch-Mode: navigate`）触发中间页；确认后同域名在 Cookie 有效期内免重复确认，有效期由平台动态调整。其他类型请求可能带 `Content-Disposition: attachment`，因此 curl/API 成功不能证明浏览器入口没有提示。来源：[默认域名访问限制及中间页](https://docs.cloudbase.net/service/alias)。

本项目环境的无 Cookie 只读 HTTP 实测如下（完整记录：`verification/default-domains.json`；未上传静态文件或修改配置）：

| 入口 | navigate 请求 | 非导航请求 |
| --- | --- | --- |
| 当前 silver 云托管默认域名 | HTTP 404，标题“风险提醒”，有确认页 | HTTP 200，应用页面，attachment |
| 同环境静态托管默认域名 | HTTP 404，标题“风险提醒”，有确认页 | HTTP 404，普通未找到页面，attachment |

静态入口的普通 404 是未部署首页，不是静态前端的完整验收；但它在导航时出现同一提示页，印证了官方限制。因此“静态托管默认域名放前端 + 云托管放后端”不能解决首次打开的确认页。

当前国内上海环境下，没有查到经官方文档支持、同时满足“浏览器网页入口无提示”和“域名无需备案”的 CloudBase 访问方案。官方明确要求用已完成 ICP 备案的自定义域名移除中间页。此结论不推断其他地区、第三方托管或小程序的行为。来源：[默认域名访问限制及中间页](https://docs.cloudbase.net/service/alias)。

可选方案：

1. 临时演示继续使用当前默认域名，保留首次确认步骤。官方将其定位为开发测试入口，不适合大规模公开分发。
2. 正式网页入口绑定已备案的自定义域名，配置 HTTPS 证书与 CNAME，把路径路由到现有 silver 服务；可评估使用项目方已有备案域名的子域名，仍须具备域名使用权并满足平台接入要求。这是“使用已备案域名”，不是免备案。配置依据：[自定义域名](https://docs.cloudbase.net/service/custom-domain)、[云托管绑定域名](https://docs.cloudbase.net/run/deploy/networking/custom-domains)。

本次只更新应用代码，保留当前域名、服务和单实例部署方式；上述入口方案待用户选择后再执行。

## 演示选版、语言迁移与问答预热（2026-11-18）

演示采用缘分 B、捱 A、居場所 A；traduttore 保留此前选定版本。只有缘分因选用新候选而换 ID。居場所、traduttore 的原语言分别改为 ja / it，ID、投票与缓存内容不因语言迁移重建。历史 other 请求仍兼容；文件、CloudBase 与浏览器旧记录读取时统一映射语言并清理回答，不批量覆写历史记录。云端按新旧语言查询以命中原有缓存。

answer 的确定性后处理删除 confidence / cite / JSON 等元信息句、规范占位作者名；新生成和旧缓存均生效，不调用模型重写。原始验收样本保留，便于追溯。清理不等于对原有词源、引用或魔法内容做事实订正。

原语言自动识别完全在浏览器运行；任一语言下拉框手动改动或互换后停止自动覆盖，清空输入恢复。日文字符规则是启发式，繁体汉字也可能误判；traduttore 等拉丁词默认英语，需要手动选意大利语。生产构建不显示“单独检索引用”，后端现场模式仍保留 403 保护。

预热脚本：`node --import tsx server/scripts/warm-demo-ask.mjs`，仅对四根最终版的三个预设问题调用直答，每项只尝试一次，间隔至少 65 秒。使用现有 AskService 和 Store 写入云缓存，后续页面按正常接口回放。此脚本仅在明确授权预热时执行，不随部署自动执行；失败或 30001 立即停止，绝不自动重试。结果和逐条切题检查保存在 `verification/demo-ask-warm.json` 与验收报告。回滚应用版本不会删除这些缓存；无需迁移数据库结构。

2026-11-18 定向修订：`node --import tsx server/scripts/warm-demo-ask.mjs --repair` 仅处理捱的近义问题、居場所的例句问题，各一次，共两次。向模型附加指定约束，但保留原预设问题和缓存键，因此页面仍命中同一缓存。成功后覆盖、失败保留旧记录；旧缓存备份留在忽略目录，原始预热验收记录不改写。结果见 `verification/demo-ask-repair.json`；线上验收脚本合并修订记录进行对照。该批次已执行，不要为部署重复调用。

## v4 规则与冻结发布（2026-11-18）

v4 magic 规则已获用户确认。answer 校验改为 200–800 非空白字符；200–299 与超过建议的 500 字只警告，超过 800 仍失败，prompt 的建议字数不变。两条追问修订已在云缓存中，本次发布不要再次预热。

发布后复查四根演示银条、12 个预设问题全部命中缓存，以及手机竖屏布局；保持 min-num=max-num=1。未新增环境变量、数据库迁移或外部依赖。回滚采用上一可用版本（本次发布前为 silver-006），不删除云缓存或票数。完成验收后进入冻结，后续仅修 bug，除非用户明确授权功能、prompt 或演示缓存改动；银库重跑需单独确认清单。

## QQ 深色模式与静态缓存修复

HTML head 显式声明 color-scheme: dark，与根 CSS 保持一致。表单选项、滚动条、各成色区间均指定深色/银色，避免浏览器默认绿色。Vite 构建的 JS、CSS 和导入图片保留内容哈希文件名；Express 对 /assets/ 哈希产物设一年 immutable，对 index.html 及其他非哈希文件设 no-store。部署不更改数据库、模型或缓存数据。QQ/微信真机验收由用户完成，桌面浏览器检查不能代替内置内核实测。
