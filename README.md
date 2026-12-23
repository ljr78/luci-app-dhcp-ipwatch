# luci-app-dhcp-ipwatch

给 OpenWrt 25.12+（apk 包管理器）用的 LuCI 插件：**记录局域网里每台设备最后一次拿到 / 续到 DHCP 地址的时间**，用来盯「静态 IP 绑定」里那些长期不来的设备，好回收它们的绑定和 IP。
每台设备只保留一条记录、一个时间，不存历史流水。

## 安装 / 升级

安装包：`luci-app-dhcp-ipwatch-1.2.3-r1.apk`（noarch，x86 / ARM 路由器通用），见 [Releases](../../releases)。

```sh
apk add --allow-untrusted ./luci-app-dhcp-ipwatch-1.2.3-r1.apk   # 升级直接覆盖安装
/etc/init.d/rpcd restart        # 让 LuCI 加载后端
/etc/init.d/dhcp-ipwatch enable
/etc/init.d/dhcp-ipwatch restart
```

本地打的 apk 没有签名，必须带 `--allow-untrusted`，否则报 `UNTRUSTED signature`。
卸载：`apk del luci-app-dhcp-ipwatch`（`/etc/dhcp-ipwatch/hosts.db` 不会自动删除）。

## 页面

LuCI「状态」→「DHCP 下发记录」。列表列：设备名 + MAC（带「静态绑定」标记）、当前 IP、最后下发时间（含"距现在多久"）、当前租约到期、状态（在线 / 从未出现 / N 天未出现）。

顶部四个筛选：**全部 / 在线 / 30 天没来 / 绑定未使用**，直接对着干你的事——把「30 天没来」和「绑定未使用」里列出来的设备挑出来删绑定即可。另有按名称/MAC/IP 的过滤框、刷新、清空记录。

## 记录口径

- 时间 = 这台设备**最后一次拿到或续到 DHCP 地址**的时刻。设备在线时 dnsmasq 会持续续租，续租也算活跃，所以这个时间约等于"最后一次看到它"。
- 刷新时间的四种情况：设备第一次出现、IP 变了、从租约表消失后又出现、租约被续（到期时间变长）。
- **重启不清零**：开机后先从 `/etc/dhcp-ipwatch/hosts.db` 读回记录并原样显示；开机首轮只做基线，不会把"上电时已在线的老设备"时间抬到开机时刻。重启之后新入网的设备再往后追加。
- 页面上「当前租约到期」和「在线」状态来自实时租约文件，不落盘。

## 落盘策略（省闪存）

- 时间在内存里随扫描实时更新（默认 3 秒一轮，每轮直接重算，不依赖 `stat` 判断文件变化）。
- 只在三种时刻立即写 flash：**新设备入网**、**换 IP**、**正常关机**；此外最多每 `save_interval`（默认 **14400 秒 = 4 小时**）写一次。
- 所以 5 分钟租约也不会把闪存写坏；代价是**掉电**最多丢掉最近 4 小时的更新（正常重启/关机不丢），对"判断哪台设备长期不来"完全够用。想要更细就把 `save_interval` 调小。

## 配置

`/etc/config/dhcp_ipwatch`

```
config dhcp_ipwatch 'main'
	option enabled '1'
	option lease_file '/tmp/dhcp.leases'   # dnsmasq 租约文件
	option poll_interval '3'               # 扫描间隔（秒）
	option save_interval '14400'           # 落盘节流（秒），默认 4 小时
```

改完 `uci commit dhcp_ipwatch && /etc/init.d/dhcp-ipwatch restart`。

## 数据与静态绑定清单

- 权威记录：`/etc/dhcp-ipwatch/hosts.db`，首行 `#saved_at <时间戳>`，其后每行
  `MAC  IP  主机名  最后时间`（Tab 分隔，时间不变化不写盘）。
- 静态绑定清单：daemon 从 `uci show dhcp` 里解析 `host` 段（MAC / IP / 名称），配置改动后（比对 `uci show dhcp` 输出）立即重解析，落在 `/tmp/dhcp-ipwatch/bindings`。**有绑定但从未上线的设备也会列出来**（状态"从未出现"），这正是判断"这个绑定还要不要"的依据。
- **删绑定 = 清记录**：绑定清单里没有了的 MAC，其历史记录会在下一轮扫描时自动删除并立即落盘；你删掉某台设备的静态绑定，页面上的那条记录也随之消失，不用手动清。
- 防误删保护：只有在绑定清单**成功解析**过（`/tmp/dhcp-ipwatch/bindings.ok` 存在）时才按清单清理；uci 读失败、或配置里明明有 host 段却解析不出条目时，保留全部记录不动。

## 从源码打包

需要 apk-tools **3.x**（`apk mkpkg`），Ubuntu/Debian 上可以这样取：

```sh
curl -sLO https://dl-cdn.alpinelinux.org/alpine/edge/main/x86_64/apk-tools-static-3.0.13-r0.apk
tar -xzf apk-tools-static-3.0.13-r0.apk sbin/apk.static
sudo cp sbin/apk.static /usr/local/bin/apk3

./build.sh          # 产出 out/luci-app-dhcp-ipwatch-<版本>.apk
```

## 排查

页面没数据时先跑一条命令自检，输出里有租约行数、绑定条数、db 行数、进程状态：

```
/usr/sbin/dhcp-ipwatch diag
/etc/init.d/dhcp-ipwatch status
logread | grep dhcp-ipwatch
```

## 更新记录

- **1.2.3-r1** 页面右上角显示版本号（取自包内 `/usr/share/dhcp-ipwatch/version`，与实际安装包一致）。
- **1.2.2-r1** 修复 OpenWrt 上完全不落盘：早期版本用 `stat -c` 判断租约文件是否变化，而 OpenWrt 默认 busybox **没有 stat**，指纹恒为空字符串导致每轮直接早退；同时 `sort -k` 在默认 busybox 也不可用。改为不依赖 `stat` / `cksum` / `sort`，并新增 `dhcp-ipwatch diag` 自检命令。
- **1.2.1-r1** 修复 `RPC call to dhcp_ipwatch/list failed with error -32000: Object not found`：rpcd 的 ucode 后端要求返回值是「顶层键 = ubus 对象名，其下 = 方法表」，原先写成了「方法名 → 定义」，整段脚本被 rpcd 跳过。
- **1.2.0-r1** 绑定清单里删掉的 MAC，其记录自动清除并立即落盘（带解析成功标记防误删）。
- **1.1.2-r1** 增加「无绑定」标记。
- **1.1.1-r1** 落盘节流独立成 `save_interval`（默认 4 小时），新设备 / 换 IP / 正常关机立即落盘。
- **1.1.0-r1** 改口径：续租也算活跃；首轮基线不清零。
- **1.0.1-r1** 初版。

## 已知限制

- 只跟 IPv4 DHCP 租约（dnsmasq）。换 odhcpd 需要把 `lease_file` 指到同格式租约文件。
- 只用 busybox 默认就有的工具（awk / cmp / cp / mv / grep / date），**不依赖 stat、cksum、sort**——OpenWrt 默认 busybox 里这三个缺两个，早期版本正因为用了 `stat -c` 判断租约文件变化而一直空转（拿不到指纹就每轮早退）。
- 时间精度取决于 `poll_interval`（默认 3 秒级），掉电最多丢最近一个 `save_interval` 的更新。
- 依赖路由器 NTP 已同步，时间不对时记录也不对。
- 静态绑定的设备若长期不上线，dnsmasq 不会有它的租约，记录里的时间就停在它最后一次来的那一刻——这正是想要的效果，不是故障。

## 源码结构

```
root/etc/config/dhcp_ipwatch                          UCI 配置
root/usr/share/dhcp-ipwatch/version                   版本号（打包时由 build.sh 写入，页面右上角显示）
root/etc/init.d/dhcp-ipwatch                          procd 服务
root/usr/sbin/dhcp-ipwatch                            采集守护进程 + CLI（run/list/bindings/clear/status/diag/scan）
root/usr/share/rpcd/ucode/dhcp_ipwatch.uc             rpcd 后端（list / clear）
root/usr/share/rpcd/acl.d/luci-app-dhcp-ipwatch.json  ubus ACL
root/usr/share/luci/menu.d/luci-app-dhcp-ipwatch.json 菜单项
root/www/luci-static/resources/view/dhcp_ipwatch/overview.js  页面视图
build.sh                                              apk 打包脚本（apk-tools 3.x 的 apk mkpkg）
LICENSE                                               MIT
```

## 许可

MIT，见 [LICENSE](LICENSE)。
