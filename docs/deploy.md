# 部署说明

使用 Node.js 22，或按根目录 Dockerfile 构建。先完成 npm ci、测试和 npm run build。不要把 .env、运行数据或 SQLite 放进镜像或仓库。

## 默认配置

- STORE=file；模型密钥只在服务端配置。
- ZHIHU_RETRIEVAL_ENABLED、ZHIHU_ASK_ENABLED、ZHIHU_OAUTH_ENABLED 默认 false；保留历史引用，但不依赖知乎服务。
- DICTIONARY_EVIDENCE 默认 false；启用前按 [词典说明](dictionaries.md) 构建五库与 version.json，以只读目录挂载，并配置 DICT_DIR。
- FORGE_MAX_CONCURRENT 默认 4，根据实例资源调整。队列及额度锁为单进程实现，不直接扩成多个实例。
- DEMO_MODE=true 只使用已有缓存；生成新词时设为 false。公网建议开启 LIVE_MODE 并设置每日额度。
- 只有一跳可信反向代理时才设置 TRUST_PROXY_HOPS=1；公网直连不能信任任意转发头。

## 数据与容器

file Store 的 bars、search-cache、forge-cache、auth 四个目录分别持久化到 /app/server/data/ 下对应目录；不要覆盖整个 /app/server/data，以免遮住镜像里的种子数据。

词库挂到独立目录（例如 /app/dictionaries），只读。使用非 root 用户、只读根文件系统、临时 /tmp、资源限制和最小权限，通过反向代理提供 HTTPS，不直接公开容器端口。

发布前备份镜像、env 与运行数据，保留旧容器。环境变量变更要重建容器。代理配置先验证再 reload，不需为应用更新重启代理。

## 检查与回滚

- 首页、/api/health、银库、详情、缓存刻银和分享导出正常。
- /api/config 的 store 与三个可选开关符合预期。
- 词典必须实际可查询，不能只看开关值；缺库会自动退回普通生成路径。
- 原有银条 ID、票数不变；浏览器无未捕获异常；其他站点不受影响。
- stdout 的 model_usage 是用量遥测，token 缺失为 null；它不是账单，也没有费用拦截。
- 主流程故障时恢复旧镜像/容器和原 env。不要自动回灌旧数据快照，以免覆盖新增银条或投票；先保留现场并另行决定数据恢复。

公开版历史银条归档为空，不影响应用启动与当前银库读取。此处仅提供通用步骤，不包含部署账号或私有运行记录。