# 知乎 OAuth 登录（默认关闭）

OAuth 功能已合入本版本；公开副本默认关闭。以下为配置与协议说明。

## 配置与本地启动

在项目根 `.env` 中自行填写以下配置，不把文件提交或截图：

| 变量 | 说明 |
|---|---|
| ZHIHU_OAUTH_ENABLED | true 开启；空或 false 关闭 |
| ZHIHU_OAUTH_APP_ID | 赛事分配的 App ID |
| ZHIHU_OAUTH_APP_KEY | 赛事分配的 App Key，仅后端交换 Token 使用 |
| ZHIHU_OAUTH_REDIRECT_URI | 与赛事登记值逐字符一致；本地 `http://127.0.0.1:8787/api/auth/callback`（端口与 PORT 一致） |
| SESSION_SECRET | 自行生成至少 32 字符的随机签名密钥，不复用模型/知乎密钥 |

配置缺失只记录缺少的变量名并关闭功能；错误回调配置、过短的 SESSION_SECRET 同样关闭。支持 HTTPS 或 HTTP 的 127.0.0.1 回环地址，禁止公共 HTTP。不传 scope。只做基础资料登录，不需要 Access Secret。

推荐本地单端口联调，避免 Vite 5173 与后端端口切换：

```powershell
# 在仓库根目录运行
npm run build
npm start
```

若 PORT=8787，打开 **http://127.0.0.1:8787**；赛事页面登记 **http://127.0.0.1:8787/api/auth/callback**。端口不同就同时调整这三处。不要用 localhost：它与 127.0.0.1 的 Cookie 不通用。

本次未读取实际 `.env` 的 OAuth 值，因此不声称已填好，也不替用户开启开关。推荐构建后的单端口启动；不要通过 5173 发起登录、却在另一个端口验收页面。

## 协议与数据最小化

- GET `/api/auth/login`：生成 state 与 10 分钟一次性登录 Cookie，服务端记录后跳转 `https://openapi.zhihu.com/authorize`。
- GET `/api/auth/callback`：接收 authorization_code（兼容 code），消费一次性记录；POST `https://openapi.zhihu.com/access_token`，随后仅 GET 一次 `https://openapi.zhihu.com/user`，使用 `Authorization: Bearer <OAuth token>`。两次调用各超时 10 秒，不自动重试、不跟随上游重定向。
- 基础资料协议来自本地官方 zhihu skill 0.7.5 的 `references/hackathon-user-profile-api.md`，不是外层初始化器随包的旧快照。`/user` 不使用 Access Secret / X-OAuth-Token。
- 同时检查 HTTP 状态、业务 code 与 hash_id。code=20000 或 0 可成功；404 等错误即使 HTTP 200 也失败。空 hash_id 不建立会话。
- JSON 数字在解析为 JavaScript Number 之前转为字符串；uid 仅接受合法 int64 范围的整数文本，按字符串保存。以 hash_id 为主键，不使用 uid、昵称或设备编号代替知乎身份。
- 只保留 hashId、uid（如返回）、nickname、可用的 HTTPS zhimg.com 头像；不保存 email、phone、介绍或原始响应。头像不可信/不可用则省略。
- OAuth Token 仅存在请求局部变量中，调用 /user 后释放引用，不保存到 Store、应用会话、前端或日志。JavaScript GC 不承诺立即擦除进程内存。
- GET `/api/me` 只返回应用用户资料与应用会话过期时间，未登录返回 user=null。POST `/api/auth/logout` 删除当前会话和待授权记录，清 Cookie。
- 开关 off 不注册上述新接口（保持原先不存在的 404 行为），/api/config.loginEnabled=false，前端不请求 /me、不显示登录入口或提示。

## 会话与投票

会话是独立 7 天有效期，不随操作延长。浏览器只有随机 ID 和 HMAC-SHA256 签名；Cookie 为 HttpOnly、SameSite=Lax、Path=/。HTTPS 配置启用 Secure，本地 HTTP 127.0.0.1 不设置 Secure；不以 NODE_ENV 判断，生产启动方式下的本地 HTTP 也能联调。

Store 内仅以随机 ID 的 SHA-256 派生键定位记录，不存 Cookie 原始值；登录成功会更换会话 ID。file 模式使用 `server/data/auth/`，临时文件原子替换、一次性记录用原子 rename 领取；同一个回调并发提交只允许一次交换。文件按 0600、目录按 0700 创建（Windows 实际权限仍由 ACL 决定）。过期记录读取时清除，file 写入时定期清扫过期 JSON。

cloudbase 模式使用私有 `sessions` collection，事务消费一次性记录，过期读取清除；未来上线需配置服务端权限和闲置过期记录清理。本次只有本地 Mock，不声称云端事务已联调。

`STORE=browser` 没有跨设备账号投票的服务端数据源，本次明确降级关闭 OAuth 并输出不含配置值的提示，不用内存会话假装提供持久化身份。当前 VPS 使用 file，不受此限制。

登录票以 `user:` + hash_id 的摘要保存投票去重键，不返回到银条 API；同账号不同会话/浏览器仍是一人一条一票。未登录继续按已有设备规则投票，不强迫登录。历史匿名票和后续账号票是两种身份，不做未经授权的自动合并。投票与退出检查浏览器 Origin / Sec-Fetch-Site，要求 JSON；不开放 CORS。

退出、7 天到期后恢复匿名，不自动授权。Token 已丢弃，平台 Token 到期或平台撤销不会被后台轮询发现，应用会话仍遵循自己的 7 天有效期；这是本次明确选择的登录快照方案，不声称实时保持平台授权状态。轮换 SESSION_SECRET 会使旧 Cookie 无法验证。

## 无 state 的替代校验与残余风险

发起登录仍携带随机 state。回调有 state 必须严格匹配；**无论有无 state，都要求签名的一次性登录 Cookie 及服务端未消费、未过期记录**。校验或网络调用失败也消费记录，不能复用；取消授权统一显示通用提示。Cookie 绑定到发起登录的浏览器，存在 10 分钟窗口。

**这不是完整的标准 state 防护。** 平台不回传 state，也没有已确认的 PKCE：一次性 Cookie 证明浏览器曾发起登录，但没有把收到的 authorization_code 密码学绑定到这次请求。在受害者已有有效待登录 Cookie 时，攻击者仍可能诱导其访问带攻击者授权码的回调，造成登录 CSRF/账号替换。SameSite=Lax 允许顶层 GET 导航，不能消除这一风险；签名 Cookie、严格回调地址和一次性消费也不能证明授权码归属。

实现按用户确认的替代方案交付；不标为标准 state 校验等价或生产安全已验收。后续仍应争取平台回传 state 或提供可验证的 PKCE/请求关联机制。另未提供平台注销/撤销 API，本应用退出不等于撤销知乎授权。

## 用户本人真实验收

1. 配置并登记同一 127.0.0.1 地址，在 Chrome 打开首页。匿名仍能完整体验；登录联调本身不用调用生成、搜索或直答。
2. 本人点击“用知乎登录”，本人确认知乎授权；回首页确认头像与昵称属于自己。不要复制、截图或发送回调码、Cookie、Token。
3. 确认 Cookie 能写入并随 /api/me 发送，HttpOnly 与 SameSite=Lax 正常。若知乎拒绝本地回调，记录脱敏错误现象，停止本地尝试；另行确认部署后 HTTPS 联调，不擅自部署。
4. 在本地测试银条验证同账号重复票（含新浏览器重新授权）受限，未登录设备票仍可用；重启应用会话仍在。
5. 退出后刷新仍匿名；过期后恢复匿名，不自动打开授权页。7 天到期可自然检查；自动化已用注入时钟模拟，不必改系统时钟、生产参数或现有缓存。
6. 关闭开关后原有页面、接口与投票行为保持。换成公网 HTTPS 后须重新检查 Secure Cookie 和反向代理日志脱敏。

## 后续部署准备（本次不执行）

VPS 仍按既有 Docker + Caddy 方案。若部署本功能，除上述环境变量外，必须为容器 `/app/server/data/auth` 增加独立持久化目录挂载；只重启不重建不会丢容器文件，但重建未挂载的目录会丢会话。不要挂载整个 server/data 覆盖银库与演示种子。

CloudBase 需预建仅后端可访问的 sessions 集合并确认事务行为。代理访问日志不得记录回调 query、Cookie 或 Authorization。登录故障回滚可先关闭 ZHIHU_OAUTH_ENABLED；不删除银条、票或其他缓存。

自动化验收使用 Mock。2026-12-05 用户本人已完成 127.0.0.1 真实授权，并确认头像、昵称正确；退出、过期等真人验收与自动化结果仍分别记录。详见 verification/oauth/report.md。
