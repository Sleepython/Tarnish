# 部署说明

当前采用 Docker + Caddy、STORE=file、单 Node 进程和单 Silver 容器。本文使用通用示例，不包含个人服务器登录信息、其他站点域名或真实备份位置。

## 发布内容与环境变量

从已检查的 Git 提交构建，使用 git archive 或干净检出传递源码。不要上传本地 .env、node_modules、未跟踪文件或运行目录。Dockerfile 已将内置演示、银库和历史版本归档打包进镜像。

在目标服务器单独准备生产环境文件，权限设为 600。变量清单以 [.env.example](../.env.example) 为准：

| 变量 | 用途 |
| --- | --- |
| STORE | 当前部署使用 file |
| PORT | 应用监听端口，示例使用 8787；须与代理一致 |
| DEMO_MODE | true 仅使用已准备的银条和问答缓存；false 允许新请求调用上游 |
| LIVE_MODE | 公开现场体验开启业务设备频率保护 |
| TRUST_PROXY_HOPS | 本地直连为 0；只能经一跳可信代理访问时为 1 |
| LLM_PROVIDER、LLM_BASE_URL、LLM_MODEL | 主生成服务类型、地址与模型名 |
| LLM_AUTH_HEADER、LLM_API_KEY | 主模型鉴权方式与密钥 |
| ROUND1_TEMPERATURE | 第一轮分析温度 |
| ROUND2_TEMPERATURE、ROUND2_TOP_P | 第二轮魔法采样参数 |
| FALLBACK_LLM_BASE_URL、FALLBACK_LLM_MODEL | 当前轮备用兼容服务与模型 |
| FALLBACK_LLM_AUTH_HEADER、FALLBACK_LLM_API_KEY | 备用模型鉴权方式与密钥 |
| FALLBACK_PROVIDER | 最终备用服务，当前支持 zhida；留空可关闭最终直答备用 |
| RETRIEVER | zhihu 或 local |
| ZHIHU_ACCESS_SECRET | 知乎检索、直答降级与追问使用的后端凭据 |
| ZHIHU_KB_ID | 可选的补充知识库标识 |
| FORGE_DAILY_LIMIT、ASK_DAILY_LIMIT | 每日新刻银与追问的上限，默认 300 与 80 |
| KANSHAN_PROPS | 是否显示刘看山旁的独立道具图层 |

主模型与采样配置见 [README](../README.md#现场生成配置)。不要把真实凭据写入文档、镜像或日志。

以下变量不用于当前 file 部署：TCB_ENV_ID、TCB_SECRET_ID、TCB_SECRET_KEY、CLOUDBASE_APIKEY；它们仅供 CloudBase Store。OAuth 预留的 ZHIHU_OAUTH_APP_ID、ZHIHU_OAUTH_APP_KEY、ZHIHU_OAUTH_REDIRECT_URI、SESSION_SECRET 当前不启用。MIMO_API_KEY 仅供历史实验脚本，生产主模型读取 LLM_API_KEY。NODE_ENV 已由镜像设置。

Docker 的 --env-file 不会像 dotenv 一样去掉值外的引号。生产文件采用 NAME=value，不要给值额外套引号。转换或核对凭据时不打印内容。**修改环境文件后需要重建容器，单纯 docker restart 不会重新读取 env-file。**

## 构建与数据挂载

以下为 Linux 服务器示例，在源码目录执行；review 是示例镜像标签，实际发布使用已检查的提交标识。

```sh
docker build -t silver:review .
mkdir -p data/bars data/search-cache data/forge-cache
```

镜像以 node 用户运行。启动前按镜像中的 UID/GID 设置三个运行子目录的读写权限，不能通过将容器改为 root 来解决权限问题。可用 `docker run --rm --network none --entrypoint id silver:review` 查询身份；环境文件应单独保持 600。

Caddy 与 Silver 需要加入同一个专用 Docker 网络。使用已经规划好的网络；以下以 silver-web 为示例。配置 Docker 内部反向代理时，Silver 不映射宿主机端口。

```sh
docker run -d --name silver --restart unless-stopped --network silver-web \
  --env-file "$PWD/.env" \
  --memory=768m --memory-swap=768m --cpus=1 --pids-limit=128 \
  --read-only --cap-drop=ALL --security-opt=no-new-privileges:true \
  --tmpfs /tmp:rw,noexec,nosuid,size=32m \
  --log-driver=json-file --log-opt max-size=10m --log-opt max-file=3 \
  -v "$PWD/data/bars:/app/server/data/bars" \
  -v "$PWD/data/search-cache:/app/server/data/search-cache" \
  -v "$PWD/data/forge-cache:/app/server/data/forge-cache" \
  silver:review
```

只挂载这三个运行子目录，**不要挂载整个 /app/server/data**，否则会覆盖镜像内的银库与演示数据。问答缓存也位于 forge-cache；新部署没有随仓库附带的线上问答缓存。部署不自动预热，不运行批量生成或预热脚本。

更新已有实例时，先保存受保护的配置和一致的数据备份，保留上一镜像。准备好新镜像后停旧 Silver 容器，再启动新容器，避免两个进程同时写同一目录。不要套用首次启动命令覆盖其他服务。

## Caddy 反向代理

先确认域名解析、端口和既有 Caddy 部署方式，再添加独立的站点块。下例域名必须替换为项目实际域名：

```caddyfile
silver.example.com {
    reverse_proxy silver:8787 {
        header_up X-Forwarded-For {remote_host}
    }
}
```

此示例要求 Caddy 直接接收客户端请求，且应用只能经 Caddy 一跳访问；对应 TRUST_PROXY_HOPS=1。有额外 CDN、代理链或直接入口时，应重新评估可信代理配置，不能原样沿用。

如果 Caddy 已服务其他网站，保留原配置，只增改项目的站点块。先备份、validate，再 reload，不重启整个代理服务。单文件绑定挂载的 Caddyfile 更新时应保留 inode；失败时用备份内容恢复原文件再 validate/reload。根据实际 Caddy 容器名执行命令，不在项目中写死个人部署的容器名或文件位置。

访问日志应限制大小、数量和访问权限，不记录请求/响应头、完整 URI、问题正文或密钥。应用返回 SSE 心跳和 no-cache/no-transform，代理配置不要额外缓冲流式响应。

## 安全与运行限制

- 每日新刻银默认 300 次、新追问 80 次，按北京时间日期计算；缓存命中不占业务次数，失败仍占预留次数。
- 现场模式每设备每分钟最多刻银 6 次、追问 3 次；设备编号不是登录身份，清理浏览器数据可改变编号。
- IP 保护不依赖 LIVE_MODE：每分钟 API 请求最多 300 次，其中写请求 60 次、投票 30 次；写请求并发每 IP 12、全局 24。健康接口豁免。共享会场出口会共享 IP 限额。
- IP 窗口在内存中，重启会重置；file 模式业务计数通过缓存持久化。单机文件存储与计数锁不能扩展为多实例。
- 生产、演示或现场模式下独立 /api/search 关闭；服务端投票要求设备编号并去重。
- 保留镜像非 root 用户、只读根、能力撤销、禁止提权和资源/日志限制。主机管理员仍能读取环境凭据，应限制服务器与 Docker 管理权限。
- HTML 与非哈希资源使用 no-store；带内容哈希的静态产物长期缓存。浏览器显式声明 dark color-scheme，QQ/微信实际显示仍需真机检查。

## 验收与回滚

发布前运行本地测试与构建；用新镜像验证首页、健康接口和内置银库，不以测试名义自动调用生成或追问。

发布后检查：

1. 首页可打开，/api/health 返回 200。
2. /api/config 的 store 与 liveMode 符合预期；DEMO_MODE 应在受控配置中另行核对，该接口不返回此开关。
3. 银库与运行数据保留，旧 ID 仍可读取归档；若迁移问答缓存，离线核对记录与对应银条 ID。
4. 代理上已有服务与发布前基线一致。

需要真实业务验收时，应单独安排少量请求并记录消耗；健康检查、缓存命中和模拟上游测试不能证明外部接口实时可用。

回滚时停止新容器，恢复上一镜像及其配置，仍只运行一个 Silver 容器。保留发布后新增数据，不直接用旧备份覆盖当前目录；本项目本次文档整理不涉及数据迁移。代理配置如有修改则恢复备份并 reload。配置备份与运行数据不上传代码仓库。

## 其他存储与历史验收

CloudBase 适配实现与相关脚本仍在仓库，但不是当前默认部署方案。恢复 STORE=cloudbase 前需确认资源与凭据可用，并重新验收真实读写；不能以本地测试替代云端验收。历史平台研究和实验不作为当前平台政策承诺。

最近的发布记录见 [银条翻转底色修复验收](../verification/deploy-65cfbc9.md)；此前的 [结果区顺序调整验收](../verification/deploy-b074b91.md)、[Tarnish 页面更新验收](../verification/deploy-cd25655.md)、[银库发布验收](../verification/deploy-1e26987.md) 和 [现场模式安全验证](../verification/security-live.md) 保留作为历史记录。这些结论注明了验证日期，不表示每次读到文档时线上状态都已重新检查。
