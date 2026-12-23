#!/bin/sh
# 构建 luci-app-dhcp-ipwatch 的 OpenWrt 25.12+ (apk-tools 3.x) 安装包
set -e

PKG=luci-app-dhcp-ipwatch
VER=1.2.3-r1
ARCH=noarch
ROOT_DIR=$(cd "$(dirname "$0")" && pwd)
OUT="$ROOT_DIR/out"
APK=${APK:-apk3}

rm -rf "$OUT"
mkdir -p "$OUT"

# 版本号写进包里，页面上显示、diag 里也能看到，永远和安装包一致
mkdir -p "$ROOT_DIR/root/usr/share/dhcp-ipwatch"
printf '%s\n' "$VER" > "$ROOT_DIR/root/usr/share/dhcp-ipwatch/version"

find "$ROOT_DIR/root" -type f \( -path "*/sbin/*" -o -path "*/init.d/*" \) -exec chmod 755 {} \;
find "$ROOT_DIR/root" -type f ! \( -path "*/sbin/*" -o -path "*/init.d/*" \) -exec chmod 644 {} \;

"$APK" mkpkg \
	--info "name:$PKG" \
	--info "version:$VER" \
	--info "arch:$ARCH" \
	--info "description:LuCI app: record the last time each device got a DHCP address" \
	--info "license:MIT" \
	--info "origin:$PKG" \
	--info "maintainer:Liu Shengxin" \
	--info "url:https://github.com/" \
	--info "depends:luci-base" \
	--info "depends:rpcd-mod-ucode" \
	--info "depends:ucode-mod-fs" \
	--files "$ROOT_DIR/root" \
	--output "$OUT/$PKG-$VER.apk"

ls -l "$OUT"
